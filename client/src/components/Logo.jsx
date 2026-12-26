const TILT = [-6, 4, -3, 5, -4, 3, -5];

/** Brand logo: popcorn-bucket mark + bouncy lettering. Drawn in code, so it follows the theme. */
export default function Logo({ variant = 'nav' }) {
  return (
    <span className={`toon-logo${variant === 'full' ? ' full' : ''}`} role="img" aria-label="Matinee">
      <svg className="logo-mk" viewBox="0 0 64 64" aria-hidden="true">
        <g stroke="var(--ink)" strokeWidth="4" strokeLinejoin="round">
          <circle cx="20" cy="19" r="9" fill="#fff4cf" /><circle cx="44" cy="19" r="9" fill="#fff4cf" /><circle cx="32" cy="13" r="10" fill="#ffe59a" />
          <path d="M10 24h44l-6 36H16z" fill="#fff" />
        </g>
        <path d="M12 26h9l3 32h-6zM43 26h9l-6 32h-6z" fill="#ef3b45" />
        <path d="M10 24h44l-6 36H16z" fill="none" stroke="var(--ink)" strokeWidth="4" strokeLinejoin="round" />
        <path d="M26 33v18l15-9z" fill="var(--ink)" stroke="var(--ink)" strokeWidth="3" strokeLinejoin="round" />
      </svg>
      <span className="logo-word" aria-hidden="true">
        {[...'Matinee'].map((c, i) => <b key={i} style={{ transform: `rotate(${TILT[i]}deg) translateY(${i % 2 ? 1 : -1}px)` }}>{c}</b>)}
      </span>
    </span>
  );
}
