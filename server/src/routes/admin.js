import { Router } from 'express';
import fsp from 'fs/promises';
import path from 'path';
import crypto from 'crypto';
import multer from 'multer';
import { Folder } from '../models/Folder.js';
import { Video } from '../models/Video.js';
import { config } from '../config.js';
import { invalidate } from '../cache.js';
import { requireAuth } from '../middleware/auth.js';
import { ah } from '../utils/ah.js';
import rateLimit from 'express-rate-limit';
import { pinIsSet, removePin, setPin, verifyPin, clearUnlock } from '../utils/pin.js';
import { VIDEO_EXT, absPath, esc, exists, moveSubFiles, queueProcess, removeThumbs, safeName } from '../utils/media.js';
import { importStatus, scanLibrary } from '../utils/importer.js';
import { isPrivatePath, privatePaths } from '../utils/privacy.js';
import { privGate } from '../middleware/priv.js';

const r = Router();
r.use(requireAuth, privGate);

const posix = path.posix;
const bad = (res, code, error) => res.status(code).json({ error });

// ---------- private folders ----------
// While the PIN has not been entered (req.privOk is false), nothing inside a private folder can be listed, changed,
// deleted or shared from here either. Adding files to one stays possible: that shows nothing.
const locked = async (req, rel) => !req.privOk && isPrivatePath(await privatePaths(), rel);
// ...also true for a normal folder that has a private one somewhere inside
const lockedInside = async (req, rel) => !req.privOk && (await privatePaths()).some((p) => p === rel || p.startsWith(rel + '/') || rel.startsWith(p + '/'));
const lockedOut = (res) => res.status(403).json({ error: 'This is in a private folder. Enter the PIN first.', locked: true });
const pinLimit = rateLimit({ windowMs: 15 * 60 * 1000, max: 10, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many tries. Try again in 15 minutes.' } });
const pinLimitIfSent = (req, res, next) => (req.body?.pin ? pinLimit(req, res, next) : next());

// locked: the private folder itself stays in the list (with its lock), what is inside does not
async function visibleFolders(req) {
  const all = await Folder.find().sort('path').lean();
  if (req.privOk) return all;
  const paths = await privatePaths();
  return all.filter((f) => !paths.some((p) => f.path.startsWith(p + '/')))
    .map((f) => (isPrivatePath(paths, f.path) ? { _id: f._id, name: f.name, parent: f.parent, path: f.path, isPrivate: true } : f));
}

async function ensureFolder(name, parent, isPrivate = false) {
  const dirName = safeName(name);
  const rel = parent ? `${parent.path}/${dirName}` : dirName;
  let f = await Folder.findOne({ path: rel });
  if (!f) {
    await fsp.mkdir(absPath(rel), { recursive: true });
    f = await Folder.create({ name: String(name).trim() || dirName, dirName, parent: parent?._id || null, path: rel, isPrivate: !!isPrivate });
  }
  return f;
}

// ---------- folders ----------
r.get('/folders', ah(async (req, res) => {
  res.json(await visibleFolders(req));
}));

// everything for the admin tree in one go: all folders + every video's basic info
r.get('/library', ah(async (req, res) => {
  const [folders, videos, paths] = await Promise.all([
    visibleFolders(req),
    Video.find().select('title folder duration size relPath').lean(),
    privatePaths(),
  ]);
  res.json({ folders, videos: videos.filter((v) => req.privOk || !isPrivatePath(paths, v.relPath)).map(({ relPath, ...v }) => v) });
}));

r.post('/folders', ah(async (req, res) => {
  const { name, parent, isPrivate } = req.body || {};
  if (!name?.trim()) return bad(res, 400, 'Folder name is required');
  let p = null;
  if (parent) { p = await Folder.findById(parent); if (!p) return bad(res, 404, 'Parent folder not found'); }
  const f = await ensureFolder(name, p, isPrivate);
  invalidate();
  res.status(201).json(f);
}));

// "Show/Season 1" -> creates every missing level, returns the last folder
r.post('/folders/ensure', ah(async (req, res) => {
  const { path: p, parent } = req.body || {};
  let cur = null;
  if (parent) { cur = await Folder.findById(parent); if (!cur) return bad(res, 404, 'Parent folder not found'); }
  for (const part of String(p || '').split('/').filter(Boolean)) cur = await ensureFolder(part, cur);
  if (!cur) return bad(res, 400, 'Empty path');
  invalidate();
  res.json(cur);
}));

r.patch('/folders/:id', pinLimitIfSent, ah(async (req, res) => {
  const f = await Folder.findById(req.params.id);
  if (!f) return bad(res, 404, 'Folder not found');
  // locked: only the right PIN (sent along to make the folder public) gets through
  if (await locked(req, f.path) && !(req.body?.pin && await verifyPin(req.body.pin))) {
    return req.body?.pin ? bad(res, 403, 'Current PIN is wrong') : lockedOut(res);
  }
  if (req.body?.name?.trim()) f.name = req.body.name.trim();
  if (typeof req.body?.isPrivate === 'boolean') {
    const nextPrivate = req.body.isPrivate;

    // Making a private folder public requires the current private-folder PIN.
    // Making a public folder private does not require the PIN.
    if (f.isPrivate && !nextPrivate && await pinIsSet()) {
      if (!(await verifyPin(req.body?.pin))) return bad(res, 403, 'Current PIN is wrong');
    }

    f.isPrivate = nextPrivate;
  }
  await f.save();
  invalidate();
  res.json(f);
}));

r.delete('/folders/:id', ah(async (req, res) => {
  const f = await Folder.findById(req.params.id);
  if (!f) return bad(res, 404, 'Folder not found');
  if (await lockedInside(req, f.path)) return lockedOut(res);
  const rx = { $regex: '^' + esc(f.path) + '/' };
  const vids = await Video.find({ relPath: rx }).select('_id');
  await Promise.all(vids.map((v) => removeThumbs(v._id)));
  await Video.deleteMany({ relPath: rx });
  await Folder.deleteMany({ $or: [{ _id: f._id }, { path: rx }] });
  await fsp.rm(absPath(f.path), { recursive: true, force: true });
  invalidate();
  res.json({ ok: true, removedVideos: vids.length });
}));

// ---------- videos ----------
const upload = multer({
  storage: multer.diskStorage({
    destination: (q, f, cb) => cb(null, path.join(config.mediaRoot, '.tmp')),
    filename: (q, f, cb) => cb(null, crypto.randomUUID() + path.extname(f.originalname).toLowerCase()),
  }),
  fileFilter: (q, f, cb) =>
    VIDEO_EXT[path.extname(f.originalname).toLowerCase()] ? cb(null, true) : cb(new Error('Unsupported file type (use mp4, m4v, webm, mkv, mov)')),
});

r.post('/videos', upload.single('file'), async (req, res, next) => {
  if (!req.file) return bad(res, 400, 'No file received');
  try {
    const { folderId } = req.body;
    let folder = null;
    if (folderId && folderId !== 'root') {
      folder = await Folder.findById(folderId);
      if (!folder) throw Object.assign(new Error('Folder not found'), { status: 404 });
    }
    const ext = path.extname(req.file.filename).toLowerCase();
    const title = (req.body.title || '').trim() || 'Untitled';
    const dir = folder ? folder.path : '';
    const base = safeName(title);
    let rel = posix.join(dir, base + ext);
    for (let n = 1; await exists(absPath(rel)); n++) rel = posix.join(dir, `${base} (${n})${ext}`);
    await fsp.rename(req.file.path, absPath(rel));
    const video = await Video.create({
      title, folder: folder?._id || null, relPath: rel, filename: posix.basename(rel),
      size: req.file.size, mimeType: VIDEO_EXT[ext],
    });
    queueProcess(video._id);
    invalidate();
    res.status(201).json(video);
  } catch (e) {
    await fsp.rm(req.file.path, { force: true });
    next(e);
  }
});

r.patch('/videos/:id', ah(async (req, res) => {
  const v = await Video.findById(req.params.id);
  if (!v) return bad(res, 404, 'Video not found');
  if (await locked(req, v.relPath)) return lockedOut(res);
  const { title, folderId } = req.body || {};
  let movedFrom = null;
  if (title?.trim()) v.title = title.trim();
  if (folderId !== undefined) {
    const target = folderId && folderId !== 'root' ? await Folder.findById(folderId) : null;
    if (folderId && folderId !== 'root' && !target) return bad(res, 404, 'Folder not found');
    if (String(target?._id || null) !== String(v.folder || null)) {
      const dir = target ? target.path : '';
      const ext = path.extname(v.filename);
      const stem = path.basename(v.filename, ext);
      let rel = posix.join(dir, v.filename);
      for (let n = 1; await exists(absPath(rel)); n++) rel = posix.join(dir, `${stem} (${n})${ext}`);
      await fsp.mkdir(path.dirname(absPath(rel)), { recursive: true });
      await fsp.rename(absPath(v.relPath), absPath(rel));
      movedFrom = v.relPath;
      v.relPath = rel; v.filename = posix.basename(rel); v.folder = target?._id || null;
    }
  }
  await v.save();
  if (movedFrom) await moveSubFiles(movedFrom, v.relPath);
  invalidate();
  res.json(v);
}));

r.delete('/videos/:id', ah(async (req, res) => {
  const v = await Video.findById(req.params.id);
  if (!v) return bad(res, 404, 'Video not found');
  if (await locked(req, v.relPath)) return lockedOut(res);
  await fsp.rm(absPath(v.relPath), { force: true });
  await removeThumbs(v._id);
  await v.deleteOne();
  invalidate();
  res.json({ ok: true });
}));

// ---------- PIN for private folders ----------
r.get('/private-pin', ah(async (req, res) => {
  res.json({ pinSet: await pinIsSet() });
}));

// set or change the PIN (changing needs the current one). Every browser is locked again afterwards.
r.put('/private-pin', pinLimit, ah(async (req, res) => {
  const { pin, current } = req.body || {};
  if (!/^[0-9A-Za-z]{4,32}$/.test(String(pin || ''))) return bad(res, 400, 'PIN must be 4 to 32 letters or digits');
  if (await pinIsSet() && !(await verifyPin(current))) return bad(res, 403, 'Current PIN is wrong');
  await setPin(pin);
  clearUnlock(res);
  res.json({ pinSet: true });
}));

r.post('/private-pin/remove', pinLimit, ah(async (req, res) => {
  if (await pinIsSet() && !(await verifyPin(req.body?.current))) return bad(res, 403, 'Current PIN is wrong');
  await removePin();
  clearUnlock(res);
  res.json({ pinSet: await pinIsSet() });   // stays true if PRIVATE_PIN is still set in .env
}));

// ---------- sharing ----------
const shareJson = (v) => ({
  shared: !!v.shareToken,
  token: v.shareToken || null,
  expiresAt: v.shareExpires || null,
  views: v.shareViews || 0,
  sharedAt: v.sharedAt || null,
});

r.get('/videos/:id/share', ah(async (req, res) => {
  const v = await Video.findById(req.params.id).select('relPath shareToken shareExpires shareViews sharedAt');
  if (!v) return bad(res, 404, 'Video not found');
  if (await locked(req, v.relPath)) return lockedOut(res);
  res.json(shareJson(v));
}));

// create a link (or change expiry / make a new link). expires: never | 1d | 7d | 30d
r.post('/videos/:id/share', ah(async (req, res) => {
  const v = await Video.findById(req.params.id);
  if (!v) return bad(res, 404, 'Video not found');
  if (await locked(req, v.relPath)) return lockedOut(res);
  const { expires, regenerate } = req.body || {};
  if (!v.shareToken || regenerate) {
    v.shareToken = crypto.randomBytes(24).toString('base64url');   // 192-bit, unguessable
    v.sharedAt = new Date();
    v.shareViews = 0;
  }
  if (expires !== undefined) {
    const days = { '1d': 1, '7d': 7, '30d': 30 }[expires];
    v.shareExpires = days ? new Date(Date.now() + days * 86400000) : undefined;
  }
  await v.save();
  res.json(shareJson(v));
}));

r.delete('/videos/:id/share', ah(async (req, res) => {
  const v = await Video.findById(req.params.id);
  if (!v) return bad(res, 404, 'Video not found');
  v.shareToken = undefined; v.shareExpires = undefined; v.sharedAt = undefined; v.shareViews = 0;
  await v.save();
  res.json({ shared: false });
}));

r.get('/shares', ah(async (req, res) => {
  const paths = await privatePaths();
  const list = await Video.find({ shareToken: { $exists: true } }).sort('-sharedAt').select('title relPath shareToken shareExpires shareViews sharedAt').lean();
  res.json(list.filter((v) => req.privOk || !isPrivatePath(paths, v.relPath)).map(({ relPath, ...v }) => v));
}));

// ---------- folder sharing (a folder link covers the folder and every sub-folder inside it) ----------
r.get('/folders/:id/share', ah(async (req, res) => {
  const f = await Folder.findById(req.params.id).select('path shareToken shareExpires shareViews sharedAt');
  if (!f) return bad(res, 404, 'Folder not found');
  if (await lockedInside(req, f.path)) return lockedOut(res);
  res.json(shareJson(f));
}));

r.post('/folders/:id/share', ah(async (req, res) => {
  const f = await Folder.findById(req.params.id);
  if (!f) return bad(res, 404, 'Folder not found');
  if (await lockedInside(req, f.path)) return lockedOut(res);   // the link would open the private folders inside too
  const { expires, regenerate } = req.body || {};
  if (!f.shareToken || regenerate) {
    f.shareToken = crypto.randomBytes(24).toString('base64url');
    f.sharedAt = new Date();
    f.shareViews = 0;
  }
  if (expires !== undefined) {
    const days = { '1d': 1, '7d': 7, '30d': 30 }[expires];
    f.shareExpires = days ? new Date(Date.now() + days * 86400000) : undefined;
  }
  await f.save();
  res.json(shareJson(f));
}));

r.delete('/folders/:id/share', ah(async (req, res) => {
  const f = await Folder.findById(req.params.id);
  if (!f) return bad(res, 404, 'Folder not found');
  f.shareToken = undefined; f.shareExpires = undefined; f.sharedAt = undefined; f.shareViews = 0;
  await f.save();
  res.json({ shared: false });
}));

r.get('/folder-shares', ah(async (req, res) => {
  const list = await Folder.find({ shareToken: { $exists: true } }).sort('-sharedAt').select('name path shareToken shareExpires shareViews sharedAt').lean();
  const hidden = await Promise.all(list.map((f) => lockedInside(req, f.path)));
  res.json(list.filter((f, i) => !hidden[i]));
}));

// ---------- scan: import files you copied to MEDIA_ROOT by scp/rsync ----------
// New files are also picked up automatically (utils/importer.js). The scan does it at once, and is the only thing
// that removes entries whose file is gone. { force: true } confirms removing more than half of the library.
r.post('/scan', ah(async (req, res) => {
  res.json(await scanLibrary({ force: req.body?.force === true }));
}));

r.get('/import-status', ah(async (req, res) => { res.json(await importStatus()); }));

export default r;
