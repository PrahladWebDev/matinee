import fsp from 'fs/promises';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { config } from '../config.js';
import { Video } from '../models/Video.js';
import { invalidate } from '../cache.js';

const run = promisify(execFile);

export const VIDEO_EXT = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.mkv': 'video/x-matroska',
  '.mov': 'video/quicktime',
};

export const safeName = (s) =>
  String(s).normalize('NFC').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').replace(/^\.+/, '').trim().slice(0, 150) || 'untitled';

export const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function absPath(rel) {
  const p = path.join(config.mediaRoot, rel);
  if (p !== config.mediaRoot && !p.startsWith(config.mediaRoot + path.sep)) throw new Error('Bad path');
  return p;
}

export const thumbPath = (id) => path.join(config.mediaRoot, '.thumbs', `${id}.jpg`);
export const hdPath = (id) => path.join(config.mediaRoot, '.thumbs', `${id}-hd.jpg`);
export async function removeThumbs(id) {
  await Promise.all([fsp.rm(thumbPath(id), { force: true }), fsp.rm(hdPath(id), { force: true })]);
  await removeTracks(id);
}
export async function removeTracks(id) {
  // extracted audio-language tracks (.audio/<id>-<n>.m4a) and subtitle tracks (.subs/<id>-<n>.vtt)
  for (const d of ['.audio', '.subs']) {
    try {
      const dir = path.join(config.mediaRoot, d);
      for (const f of await fsp.readdir(dir)) if (f.startsWith(`${id}-`)) await fsp.rm(path.join(dir, f), { force: true });
    } catch {}
  }
}

export async function exists(p) {
  try { await fsp.access(p); return true; } catch { return false; }
}

const SUB_EXT = new Set(['.srt', '.vtt', '.ass', '.ssa', '.mks']);
const stemOf = (f) => path.basename(f, path.extname(f));

// Takes the subtitle files of a video along when it moves. They are found by name ("Movie.srt", "Movie.en.srt"),
// next to the video or in a Subs/ or Subtitles/ folder, and always end up next to the video.
export async function moveSubFiles(oldRel, newRel) {
  const from = path.dirname(absPath(oldRel)), to = path.dirname(absPath(newRel));
  const base = stemOf(oldRel), next = stemOf(newRel);
  let siblings = [];
  try { siblings = await fsp.readdir(from); } catch { return 0; }
  // "Ep 1.2.srt" belongs to "Ep 1.2.mp4" when that exists, not to "Ep 1.mp4"
  const longer = siblings.filter((f) => VIDEO_EXT[path.extname(f).toLowerCase()]).map((f) => stemOf(f).toLowerCase())
    .filter((s) => s.startsWith(base.toLowerCase() + '.'));
  let moved = 0;
  const seen = new Set();
  for (const d of ['', 'Subs', 'subs', 'Subtitles', 'subtitles']) {
    let names = [];
    try { names = await fsp.readdir(path.join(from, d)); } catch { continue; }
    for (const f of names) {
      const stem = stemOf(f), low = stem.toLowerCase(), src = path.join(from, d, f);
      if (seen.has(src) || !SUB_EXT.has(path.extname(f).toLowerCase())) continue;
      if (low !== base.toLowerCase() && !low.startsWith(base.toLowerCase() + '.')) continue;
      if (longer.some((s) => low === s || low.startsWith(s + '.'))) continue;
      const dest = path.join(to, next + stem.slice(base.length) + path.extname(f));
      seen.add(src);
      if (await exists(dest)) continue;   // never overwrite another subtitle file
      try { await fsp.rename(src, dest); moved++; } catch (e) { console.warn('subtitle file not moved:', e.message); }
    }
  }
  return moved;
}

// duration + thumbnail via ffprobe/ffmpeg (optional - site works without them)
async function processVideo(id) {
  const v = await Video.findById(id);
  if (!v) return;
  const file = absPath(v.relPath);
  let duration = 0, hasThumb = false;
  try {
    const { stdout } = await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]);
    duration = parseFloat(stdout) || 0;
  } catch {}
  try {
    const at = Math.max(1, Math.min(duration * 0.15, 120));
    await run('ffmpeg', ['-y', '-ss', String(at), '-i', file, '-frames:v', '1', '-vf', 'scale=480:-2', '-q:v', '5', thumbPath(id)], { timeout: 60000 });
    hasThumb = true;
  } catch {}
  v.duration = duration;
  v.hasThumb = hasThumb;
  await v.save();
  invalidate();
}

let chain = Promise.resolve();
export function queueProcess(id) {
  return chain = chain.then(() => processVideo(id)).catch((e) => console.warn('thumbnail job failed:', e.message));
}

// Big 1280px frame for banners / link previews. Made on first request, then served from disk.
// Jobs run one at a time so a page load never spawns several ffmpeg processes.
let posterQueue = Promise.resolve();
const posterJobs = new Map();
export function getPoster(v) {
  const key = String(v._id);
  const out = hdPath(key);
  if (!posterJobs.has(key)) {
    const job = posterQueue.then(async () => {
      if (await exists(out)) return out;
      const at = Math.max(1, Math.min((v.duration || 0) * 0.18, 180));
      await run('ffmpeg', ['-y', '-ss', String(at), '-i', absPath(v.relPath), '-frames:v', '1', '-vf', 'scale=1280:-2', '-q:v', '3', out], { timeout: 60000 });
      return out;
    }).finally(() => posterJobs.delete(key));
    posterQueue = job.catch(() => {});
    posterJobs.set(key, job);
  }
  return posterJobs.get(key);
}
