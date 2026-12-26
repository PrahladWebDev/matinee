import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from './Icon';
import { fmt } from '../progress';
import { cleanTitle } from '../format';
import { toggleList, useMyList } from '../mylist';
import { Hills, Pip } from './Toon';

const canPreview = () =>
  typeof window !== 'undefined' &&
  !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches &&
  !navigator.connection?.saveData;

/** Featured banner: a cartoon TV set showing crossfading posters and a muted preview. The arrow buttons switch videos. */
export default function Hero({ items, onRandom }) {
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  const [showVid, setShowVid] = useState(false);
  const [vidOn, setVidOn] = useState(false);
  const [muted, setMuted] = useState(true);
  const vref = useRef(null);
  const list = useMyList();
  const cur = items[i];
  const start = cur.duration > 60 ? Math.floor(cur.duration * 0.2) : 3;

  useEffect(() => {
    if (items.length < 2 || paused) return;
    const t = setInterval(() => setI((x) => (x + 1) % items.length), 12000);
    return () => clearInterval(t);
  }, [items.length, paused, i]);

  // after a short pause, fade a muted preview over the poster
  useEffect(() => {
    setShowVid(false); setVidOn(false);
    if (!canPreview()) return;
    const t = setTimeout(() => setShowVid(true), 2200);
    return () => clearTimeout(t);
  }, [cur._id]);

  useEffect(() => { if (vref.current) vref.current.muted = muted; }, [muted, showVid]);

  const at = (d) => (i + d + items.length) % items.length;
  const step = (d) => setI(at(d));
  const saved = list.some((x) => x._id === cur._id);

  return (
    <section className={`hero2${paused ? ' paused' : ''}`} onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
      <div className="hero2-copy" key={cur._id}>
        <h1 className={/[\u0900-\u097F]/.test(cur.title) ? 'hi' : undefined}>{cleanTitle(cur.title)}</h1>
        {(cur.duration > 0 || cur.folderName) && (
          <p className="hero2-meta">
            {cur.duration > 0 && <span className="ticket">{fmt(cur.duration)}</span>}
            {cur.folderName && (cur.folderId
              ? <Link className="ticket" to={`/folder/${cur.folderId}`}><Icon name="folder" size={16} /> {cur.folderName}</Link>
              : <span className="ticket">{cur.folderName}</span>)}
          </p>
        )}
        <div className="hero2-actions">
          <Link to={`/watch/${cur._id}`} className="btn accent big"><Icon name="play" size={24} /> Play</Link>
          <button className="btn big" onClick={() => toggleList(cur)}><Icon name={saved ? 'check' : 'plus'} size={22} /> My List</button>
          <button className="btn pop big hide-sm" onClick={onRandom}><Icon name="shuffle" size={20} /> Surprise me</button>
        </div>
      </div>

      <div className="tv-wrap">
        <div className="tv">
          <svg className="tv-ant" viewBox="0 0 200 70" aria-hidden="true">
            <path d="M100 70L52 12M100 70l46-52" stroke="var(--ink)" strokeWidth="6" strokeLinecap="round" />
            <circle cx="50" cy="11" r="8" fill="#ef3b45" stroke="var(--ink)" strokeWidth="5" /><circle cx="148" cy="16" r="8" fill="#ffd23f" stroke="var(--ink)" strokeWidth="5" />
          </svg>
          <Link className="tv-screen" to={`/watch/${cur._id}`} aria-label={`Play ${cleanTitle(cur.title)}`} tabIndex={-1}>
            {items.map((it, k) => (
              <img key={it._id} className={k === i ? 'on' : ''} src={`/api/poster/${it._id}`} alt=""
                loading={k === 0 ? 'eager' : 'lazy'}
                onError={(e) => { if (!e.currentTarget.dataset.f) { e.currentTarget.dataset.f = '1'; e.currentTarget.src = `/api/thumb/${it._id}`; } else e.currentTarget.style.visibility = 'hidden'; }} />
            ))}
            {showVid && (
              <video key={cur._id} ref={vref} className={`hero2-vid${vidOn ? ' on' : ''}`}
                src={`/api/stream/${cur._id}#t=${start}`} autoPlay loop muted playsInline preload="auto"
                onLoadedData={(e) => { e.currentTarget.muted = muted; e.currentTarget.play().catch(() => {}); }}
                onPlaying={() => setVidOn(true)}
                onTimeUpdate={(e) => { if (e.currentTarget.currentTime > start + 40) e.currentTarget.currentTime = start; }} />
            )}
          </Link>
          <div className="tv-panel">
            {items.length > 1 && (
              <div className="tv-ch" role="group" aria-label="Change featured video">
                <button className="tv-knob" onClick={() => step(-1)} aria-label="Previous video" title={`Previous: ${cleanTitle(items[at(-1)].title)}`}><Icon name="chevL" size={26} /></button>
                <span>Video {i + 1} of {items.length}</span>
                <button className="tv-knob" onClick={() => step(1)} aria-label="Next video" title={`Next: ${cleanTitle(items[at(1)].title)}`}><Icon name="chevR" size={26} /></button>
              </div>
            )}
            <span className="tv-grille" />
            <button className="tv-knob" disabled={!(showVid && vidOn)} onClick={() => setMuted((m) => !m)} aria-label={muted ? 'Unmute' : 'Mute'} title={muted ? 'Sound on' : 'Sound off'}>
              <Icon name={muted ? 'mute' : 'volume'} size={20} />
            </button>
          </div>
        </div>
        <Pip />
      </div>
      <Hills />
    </section>
  );
}
