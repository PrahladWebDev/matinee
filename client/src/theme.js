// Theme registry + persistence. The <html data-theme="…"> attribute drives every colour in styles.css.
export const THEMES = [
  { id: 'matinee', name: 'Matinee', bg: '#c4eafc', accent: '#e02f3c', meta: '#ffffff' },
  { id: 'cinema', name: 'Cinema', bg: '#4a1838', accent: '#ffc93c', meta: '#6a2450' },
  { id: 'light', name: 'Light', bg: '#e9f6e4', accent: '#0e7d74', meta: '#ffffff' },
  { id: 'nord', name: 'Nord', bg: '#34507a', accent: '#8fe3f5', meta: '#456694' },
  { id: 'cream', name: 'Cream', bg: '#ffe49a', accent: '#d8481c', meta: '#fffaf0' },
  { id: 'vampire', name: 'Vampire', bg: '#35225f', accent: '#ff7ac8', meta: '#4a3180' },
  { id: 'forest', name: 'Forest', bg: '#17492f', accent: '#ffd447', meta: '#216140' },
  { id: 'ocean', name: 'Ocean', bg: '#0d3f6e', accent: '#ff8a5c', meta: '#155489' },
  { id: 'mocha', name: 'Mocha', bg: '#4b2c1e', accent: '#ffb45e', meta: '#673e2a' },
];

const KEY = 'matinee-theme';
const DEFAULT = 'matinee';
const listeners = new Set();

export function getTheme() {
  try {
    const t = localStorage.getItem(KEY);
    if (THEMES.some((x) => x.id === t)) return t;
  } catch { /* storage blocked */ }
  return DEFAULT;
}

export function applyTheme(id) {
  const t = THEMES.find((x) => x.id === id) || THEMES[0];
  document.documentElement.setAttribute('data-theme', t.id);
  let m = document.querySelector('meta[name="theme-color"]');
  if (!m) { m = document.createElement('meta'); m.name = 'theme-color'; document.head.appendChild(m); }
  m.content = t.meta;
  return t.id;
}

export function setTheme(id) {
  const applied = applyTheme(id);
  try { localStorage.setItem(KEY, applied); } catch { /* ignore */ }
  listeners.forEach((fn) => fn(applied));
}

export function subscribeTheme(fn) { listeners.add(fn); return () => listeners.delete(fn); }
