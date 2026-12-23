import fsp from 'fs/promises';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { fileURLToPath } from 'url';
import { Folder } from '../models/Folder.js';
import { Video } from '../models/Video.js';
import { config } from '../config.js';
import { invalidate } from '../cache.js';
import { VIDEO_EXT, absPath, queueProcess, removeThumbs, removeTracks } from './media.js';
import { forgetTracks } from './audio.js';
import { forgetSubs } from './subs.js';

// Keeps the library in step with the files in MEDIA_ROOT.
//   watcher   every 20 s: a file copied there (WinSCP, rsync) appears on the site once its copy is finished.
//             It only ever ADDS. Nothing is removed without the "Scan now" button.
//   scan      the button in Admin: the same at once, and entries whose file is gone are removed.
//   optimizer new files that a browser cannot play go through deploy/optimize.sh, one at a time. They are on the
//             site from the start and keep their title, share link and thumbnail.
const run = promisify(execFile);
const SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../deploy/optimize.sh');
const EVERY = 20 * 1000;
const SETTLED = 30 * 1000;   // a copy is finished when size and date stay the same for this long
const EXT = config.autoOptimize ? { ...VIDEO_EXT, '.avi': 'video/x-msvideo' } : VIDEO_EXT;   // avi only makes sense when it gets converted

const extOf = (rel) => path.extname(rel).toLowerCase();
const stemOf = (rel) => rel.slice(0, rel.length - path.extname(rel).length);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The watcher, the scan and the optimizer's database update never run at the same time.
let turn = Promise.resolve();
function oneAtATime(fn) { const p = turn.then(fn); turn = p.catch(() => {}); return p; }

async function readDisk() {
  const files = [], dirs = []; let copying = 0;
  async function walk(rel) {
    for (const e of await fsp.readdir(absPath(rel), { withFileTypes: true })) {
      if (e.name.startsWith('.')) continue;   // .thumbs, .tmp and unfinished conversions
      const child = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) { dirs.push(child); await walk(child); }
      else if (e.isFile() && EXT[extOf(e.name)]) files.push(child);
      else if (/\.(filepart|part)$/i.test(e.name)) copying++;   // WinSCP's name for a file that is still arriving
    }
  }
  await walk('');
  return { files, dirs, copying };
}

// folder entries for every level of a directory path
async function folderFor(dir) {
  let parent = null, rel = '', made = 0;
  for (const name of dir ? dir.split('/') : []) {
    rel = rel ? `${rel}/${name}` : name;
    let f = await Folder.findOne({ path: rel });
    if (!f) {
      try { f = await Folder.create({ name, dirName: name, parent: parent?._id || null, path: rel }); made++; }
      catch (e) { if (e.code !== 11000) throw e; f = await Folder.findOne({ path: rel }); }   // created in Admin this very moment
    }
    parent = f;
  }
  return { folder: parent, made };
}

async function dropTracks(id) { await removeTracks(id); forgetTracks(id); forgetSubs(id); }

const wantsOptimize = (rel) => config.autoOptimize && extOf(rel) !== '.webm';
function prepare(id) { queueProcess(id).then(() => queueOptimize(id)); }

async function addVideo(rel, stats) {
  const dir = path.posix.dirname(rel);
  const { folder, made } = await folderFor(dir === '.' ? '' : dir);
  const st = await fsp.stat(absPath(rel));
  const v = await Video.create({
    title: path.posix.basename(stemOf(rel)), folder: folder?._id || null, relPath: rel, filename: path.posix.basename(rel),
    size: st.size, mimeType: EXT[extOf(rel)], ...(wantsOptimize(rel) ? { optimize: 'pending' } : {}),
  });
  stats.newFolders += made; stats.newVideos++;
  prepare(v._id);
}

// "Film.mkv" is gone and "Film.mp4" is there: the same video after a conversion, so it keeps its entry.
async function relink(v, rel) {
  const st = await fsp.stat(absPath(rel));
  await Video.updateOne({ _id: v._id }, { $set: { relPath: rel, filename: path.posix.basename(rel), size: st.size, mimeType: EXT[extOf(rel)] }, $unset: { optimize: 1 } });
  await dropTracks(v._id);
}
function byStem(videos) { return new Map(videos.map((v) => [stemOf(v.relPath), v])); }

let working = null;   // path (without extension) the optimizer is replacing right now

// ---------- the "Scan now" button ----------
export const scanLibrary = ({ force = false } = {}) => oneAtATime(async () => {
  const stats = { newFolders: 0, newVideos: 0, removed: 0, missing: 0, total: 0, blocked: false };
  const disk = await readDisk();
  const known = await Video.find().select('relPath hasThumb size').lean();
  const have = new Set(known.map((v) => v.relPath)), onDisk = new Set(disk.files);
  const gone = byStem(known.filter((v) => !onDisk.has(v.relPath) && stemOf(v.relPath) !== working));

  for (const d of disk.dirs) stats.newFolders += (await folderFor(d)).made;
  for (const rel of disk.files) {
    if (have.has(rel) || stemOf(rel) === working) continue;
    const old = gone.get(stemOf(rel));
    if (old) { await relink(old, rel); gone.delete(stemOf(rel)); } else await addVideo(rel, stats);
  }
  for (const v of known) if (!v.hasThumb && onDisk.has(v.relPath)) queueProcess(v._id);   // retry missing thumbnails

  // Most of the library gone at once means a disk that is not mounted far more often than a real clean-up.
  stats.total = known.length; stats.missing = gone.size;
  if (gone.size && !force && (!disk.files.length || gone.size * 2 > known.length)) stats.blocked = true;
  else {
    for (const v of gone.values()) { await removeThumbs(v._id); await Video.deleteOne({ _id: v._id }); stats.removed++; }
    const dirs = new Set(disk.dirs), lost = (await Folder.find().select('path').lean()).filter((f) => !dirs.has(f.path));
    const all = await Folder.countDocuments();
    if (lost.length && !force && lost.length * 2 > all && !disk.files.length) stats.blocked = true;
    else await Folder.deleteMany({ _id: { $in: lost.map((f) => f._id) } });
  }

  if (config.autoOptimize) {   // another try for conversions that failed (disk was full, for example)
    for (const v of await Video.find({ optimize: 'failed' }).select('_id')) { await Video.updateOne({ _id: v._id }, { $set: { optimize: 'pending' } }); queueOptimize(v._id); }
  }
  invalidate();
  return stats;
});

// ---------- the watcher ----------
const seen = new Map();   // path -> { sig, since, done, bad }
let first = true, waiting = 0, added = 0;

// A file that ffprobe cannot open is usually still being copied (the index of an mp4 comes last).
async function readable(rel) {
  try {
    const { stdout } = await run('ffprobe', ['-v', 'error', '-select_streams', 'V:0', '-show_entries', 'stream=codec_name', '-of', 'csv=p=0', absPath(rel)], { timeout: 60000 });
    return !!stdout.trim();
  } catch (e) { return e.code === 'ENOENT'; }   // ffprobe not installed: cannot tell, so accept
}

const watchOnce = () => oneAtATime(async () => {
  const stats = { newFolders: 0, newVideos: 0 };
  let changed = 0, busy = 0;
  const disk = await readDisk();
  const known = new Map((await Video.find().select('relPath size').lean()).map((v) => [v.relPath, v]));
  const onDisk = new Set(disk.files);
  const gone = byStem([...known.values()].filter((v) => !onDisk.has(v.relPath)));
  for (const rel of seen.keys()) if (!onDisk.has(rel)) seen.delete(rel);

  for (const rel of disk.files) {
    if (stemOf(rel) === working) continue;
    let st;
    try { st = await fsp.stat(absPath(rel)); } catch { continue; }
    const sig = `${st.size}:${st.mtimeMs}`, v = known.get(rel), was = seen.get(rel);
    if (v && (first || !was)) { seen.set(rel, { sig, since: 0, done: true }); if (v.size !== st.size) await Video.updateOne({ _id: v._id }, { $set: { size: st.size } }); continue; }
    if (!was || was.sig !== sig) { seen.set(rel, { sig, since: Date.now() }); busy++; continue; }
    if (was.done || was.bad) continue;
    if (Date.now() - was.since < SETTLED) { busy++; continue; }
    if (!(await readable(rel))) { was.bad = true; console.warn('not a readable video yet, waiting for it to change:', rel); continue; }

    try {
      const old = gone.get(stemOf(rel));
      if (v) {   // an existing file was replaced, or a broken-off copy was resumed
        if (v.size !== st.size) {
          await dropTracks(v._id);
          await Video.updateOne({ _id: v._id }, { $set: { size: st.size, ...(wantsOptimize(rel) ? { optimize: 'pending' } : {}) } });
          prepare(v._id); changed++;
        }
      } else if (old) { await relink(old, rel); gone.delete(stemOf(rel)); changed++; } else await addVideo(rel, stats);
      was.done = true;
    } catch (e) { if (e.code !== 11000) throw e; }   // added in Admin meanwhile
  }
  first = false; waiting = busy + disk.copying;
  if (stats.newVideos || changed) { added += stats.newVideos + changed; invalidate(); }
  if (stats.newVideos) console.log(`Imported ${stats.newVideos} new video(s)`);
});

// ---------- the optimizer ----------
let line = Promise.resolve();
const queued = new Set();
function queueOptimize(id) {
  const key = String(id);
  if (!config.autoOptimize || queued.has(key)) return;
  queued.add(key);
  line = line.then(() => optimize(key)).catch((e) => { console.warn('optimize job failed:', e.message); return false; })
    .then((again) => { queued.delete(key); if (again) setTimeout(() => queueOptimize(key), 60 * 1000).unref(); });
}
// true = try again in a minute
async function optimize(id) {
  const v = await Video.findById(id).select('relPath optimize').lean();
  if (v?.optimize !== 'pending') return false;
  const rel = v.relPath, file = absPath(rel);
  let a, b;
  try { a = await fsp.stat(file); if (Date.now() - a.mtimeMs < 60000) await sleep(5000); b = await fsp.stat(file); } catch { return false; }
  if (a.size !== b.size) return true;   // still being copied

  working = stemOf(rel);
  try {
    let out = '', code = 0;
    try { out = (await run('bash', [SCRIPT, file], { maxBuffer: 1 << 24 })).stdout; } catch (e) { out = e.stdout || ''; code = typeof e.code === 'number' ? e.code : 1; if (!out) console.warn('optimize.sh:', e.message); }
    if (code === 3) return true;   // somebody runs the script by hand on this file
    const result = /^RESULT (.+)$/m.exec(out)?.[1];
    await oneAtATime(async () => {
      if (result) {
        const now = path.relative(config.mediaRoot, result).split(path.sep).join('/');
        await Video.deleteOne({ relPath: now, _id: { $ne: id } });
        const st = await fsp.stat(result);
        await Video.updateOne({ _id: id, relPath: rel }, { $set: { relPath: now, filename: path.posix.basename(now), size: st.size, mimeType: EXT[extOf(now)] }, $unset: { optimize: 1 } });
        await dropTracks(id);
        seen.delete(rel); seen.set(now, { sig: `${st.size}:${st.mtimeMs}`, since: 0, done: true });
        added++; console.log('Optimized', now);
      } else {
        await Video.updateOne({ _id: id }, code ? { $set: { optimize: 'failed' } } : { $unset: { optimize: 1 } });
        if (code) console.warn('Not optimized:', rel, out.trim().split('\n').at(-1));
      }
      invalidate();
    });
  } finally { working = null; }
  return false;
}

export async function importStatus() {
  const [pending, failed] = await Promise.all([Video.countDocuments({ optimize: 'pending' }), Video.countDocuments({ optimize: 'failed' })]);
  return { auto: config.autoImport, optimize: config.autoOptimize, copying: waiting, pending, failed, added };
}

export async function startImporter() {
  if (config.autoOptimize) for (const v of await Video.find({ optimize: 'pending' }).select('_id').lean()) queueOptimize(v._id);   // continue after a restart
  if (!config.autoImport) return;
  let last = '';
  for (;;) {
    try { await watchOnce(); last = ''; } catch (e) { if (e.message !== last) console.warn('watching the media folder failed:', e.message); last = e.message; }
    await sleep(EVERY);
  }
}
