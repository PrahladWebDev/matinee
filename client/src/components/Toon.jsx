// Hand-drawn cartoon parts, all inline SVG. Outlines use the theme's --ink colour.
const line = { stroke: 'var(--ink)', strokeWidth: 5, strokeLinecap: 'round', strokeLinejoin: 'round' };
const limb = { ...line, strokeWidth: 9, fill: 'none' };

/** One popped kernel: a few overlapping puffs that share a single outline. */
function Puff({ x, y, s = 1, c = '#fff4cf' }) {
  const puffs = [[-11, 3, 13], [10, 5, 12], [1, -9, 13]];
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      {puffs.map(([a, b, r], i) => <circle key={'o' + i} cx={a} cy={b} r={r + 4.5} fill="var(--ink)" />)}
      {puffs.map(([a, b, r], i) => <circle key={'f' + i} cx={a} cy={b} r={r} fill={c} />)}
      <path d="M-5 1q5 5 11 1" fill="none" stroke="#dfa632" strokeWidth="3.5" strokeLinecap="round" />
    </g>
  );
}

function Eyes({ mood, y = 0, x = 0 }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      {mood === 'sad' && <path d="M-27 -21l13 -6M27 -21l-13 -6" {...line} />}
      {[-15, 15].map((dx) => (
        <g key={dx} className="toon-eye">
          <ellipse cx={dx} cy="0" rx="8.5" ry="12.5" fill="var(--ink)" />
          <circle cx={dx + 2.5} cy="-5" r="3.6" fill="#fff" />
        </g>
      ))}
    </g>
  );
}

/** Pip, the popcorn bucket. mood: happy | peek (hands over the eyes) | sad */
export function Pip({ mood = 'happy', className = '' }) {
  return (
    <svg className={`toon pip ${mood} ${className}`} viewBox="0 0 220 270" aria-hidden="true" focusable="false">
      <path d="M86 222v28M136 222v28" {...limb} />
      <ellipse cx="78" cy="254" rx="21" ry="11" fill="#2fb7ad" {...line} />
      <ellipse cx="146" cy="254" rx="21" ry="11" fill="#2fb7ad" {...line} />
      {mood === 'happy' && <><path d="M168 150c28 6 34 28 20 44" {...limb} /><circle cx="184" cy="198" r="13" fill="#fff" {...line} /></>}
      {mood === 'sad' && <><path d="M52 152c-22 10-28 32-22 48M168 152c22 10 28 32 22 48" {...limb} /><circle cx="31" cy="206" r="13" fill="#fff" {...line} /><circle cx="189" cy="206" r="13" fill="#fff" {...line} /></>}

      <Puff x={62} y={66} /><Puff x={110} y={48} s={1.15} c="#ffe59a" /><Puff x={156} y={66} />
      <Puff x={86} y={34} s={0.9} /><Puff x={136} y={32} s={0.9} />
      <Puff x={48} y={88} s={0.85} c="#ffe59a" /><Puff x={88} y={80} /><Puff x={130} y={82} c="#ffe59a" /><Puff x={170} y={88} s={0.85} />

      {mood === 'happy' && <g className="toon-wave"><path d="M54 156C16 158 -4 130 0 96" {...limb} /><circle cx="0" cy="88" r="14" fill="#fff" {...line} /></g>}
      <path d="M44 102h132l-16 122q-50 11-100 0z" fill="#fff" />
      <path d="M44 102h19l11 126q-7-1-14-4zM82 102h18l4 129q-7 0-15-1zM120 102h18l-6 128q-8 1-15 1zM157 102h19l-16 122q-7 2-14 3z" fill="#ef3b45" />
      <path d="M44 102h132l-16 122q-50 11-100 0z" fill="none" {...line} />
      <rect x="37" y="94" width="146" height="18" rx="9" fill="#ffd23f" {...line} />
      <ellipse cx="110" cy="166" rx="45" ry="36" fill="#fff" {...line} />
      <circle cx="78" cy="177" r="7" fill="#ffb3b0" /><circle cx="142" cy="177" r="7" fill="#ffb3b0" />
      <Eyes mood={mood} x={110} y={160} />
      {mood === 'sad'
        ? <path d="M99 189q11-11 22 0" fill="none" {...line} />
        : mood === 'peek'
          ? <ellipse cx="110" cy="188" rx="6" ry="6" fill="#a81530" {...line} strokeWidth="4" />
          : <path d="M95 178q15 20 30 0z" fill="#a81530" {...line} strokeWidth="4.5" />}
      {mood === 'peek' && (
        <g className="toon-hands">
          <path d="M52 150C26 172 48 200 82 168M168 150c26 22 4 50-30 18" {...limb} />
          {[-1, 1].map((d) => (
            <g key={d} transform={`translate(${110 + d * 18} 158) scale(${d} 1)`}>
              <path d="M-14 -2q-2-16 8-15 4-6 10-2 8-3 10 5 7 2 5 12-1 17-17 17-15 0-16-17z" fill="#fff" {...line} strokeWidth="4.5" />
              <path d="M-3 -14v9M7 -15v9" stroke="var(--ink)" strokeWidth="3.5" strokeLinecap="round" />
            </g>
          ))}
        </g>
      )}
    </svg>
  );
}

/** Snap, the clapperboard. */
export function Snap({ className = '' }) {
  return (
    <svg className={`toon snap ${className}`} viewBox="0 0 230 270" aria-hidden="true" focusable="false">
      <path d="M88 216v32M146 216v32" {...limb} />
      <ellipse cx="80" cy="254" rx="21" ry="11" fill="#ef3b45" {...line} />
      <ellipse cx="156" cy="254" rx="21" ry="11" fill="#ef3b45" {...line} />
      <path d="M46 166c-24 4-30 26-16 40M188 162c22-2 32-22 26-44" {...limb} />
      <circle cx="32" cy="210" r="13" fill="#fff" {...line} /><circle cx="213" cy="110" r="13" fill="#fff" {...line} />
      <rect x="42" y="112" width="150" height="108" rx="14" fill="#2fb7ad" {...line} />
      <g>
        <rect x="42" y="88" width="150" height="26" rx="6" fill="#fff" {...line} />
        <path d="M64 90h20l-14 22H50zM106 90h20l-14 22H92zM148 90h20l-14 22h-20z" fill="var(--ink)" />
      </g>
      <g className="toon-clap">
        <rect x="42" y="60" width="150" height="26" rx="6" fill="#ffd23f" {...line} />
        <path d="M50 62h20l14 22H64zM92 62h20l14 22h-20zM134 62h20l14 22h-20z" fill="var(--ink)" />
      </g>
      <circle cx="54" cy="87" r="6" fill="#fff" {...line} strokeWidth="4" />
      <circle cx="82" cy="180" r="8" fill="#1d8f87" /><circle cx="152" cy="180" r="8" fill="#1d8f87" />
      <g transform="translate(117 158)">
        {[-17, 17].map((dx) => <circle key={dx} cx={dx} cy="0" r="16" fill="#fff" {...line} strokeWidth="4.5" />)}
        {[-14, 14].map((dx) => <circle key={'p' + dx} cx={dx} cy="1" r="7" fill="var(--ink)" />)}
      </g>
      <path d="M102 187q15 15 30 0" fill="none" {...line} />
    </svg>
  );
}

/** Striped, scalloped theatre awning. Repeats across whatever width it is given. */
export function Awning({ className = '', id = 'aw' }) {
  return (
    <svg className={`awning ${className}`} width="100%" height="22" aria-hidden="true" focusable="false">
      <defs>
        <pattern id={id} width="56" height="22" patternUnits="userSpaceOnUse">
          <path d="M0 0v7a14 12 0 0 0 28 0V0z" fill="var(--accent)" stroke="var(--ink)" strokeWidth="3" />
          <path d="M28 0v7a14 12 0 0 0 28 0V0z" fill="#fff" stroke="var(--ink)" strokeWidth="3" />
        </pattern>
      </defs>
      <rect width="100%" height="22" fill={`url(#${id})`} />
    </svg>
  );
}

/** Lumpy hill line along the bottom of a coloured panel. */
export function Hills() {
  return (
    <svg className="hills" viewBox="0 0 1200 60" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <path d="M-10 70V36C80 4 160 6 260 34S440 52 540 26S720 4 820 34S1010 52 1090 24S1180 14 1210 22V70z" fill="var(--bg)" stroke="var(--ink)" strokeWidth="4" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
