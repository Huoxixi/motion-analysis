import './interface-sheets.js';

const key = 'studio-appearance-v1';
const defaults = {mode: 'system', tint: 55};

function normalize(value) {
  const mode = ['light', 'dark'].includes(value?.mode) ? value.mode : 'system';
  const tint = Number.isFinite(value?.tint) ? Math.max(0, Math.min(100, Math.round(value.tint))) : defaults.tint;
  return {mode, tint};
}

function read() {
  try { return normalize(JSON.parse(localStorage.getItem(key))); }
  catch { return {...defaults}; }
}

let appearance = read();
function apply() {
  document.documentElement.dataset.appearance = appearance.mode;
  document.documentElement.style.setProperty('--material-opacity', String(.52 + .0046 * appearance.tint));
  document.querySelectorAll('meta[name="theme-color"]').forEach(meta => {
    if (document.documentElement.matches('[data-motion-auth]:not([data-auth-management])')) {
      meta.content = '#090d18';
      return;
    }
    const dark = appearance.mode === 'dark' || (appearance.mode === 'system' && meta.media.includes('dark'));
    meta.content = dark ? '#101116' : '#f2f2f7';
  });
  document.dispatchEvent(new CustomEvent('studio-appearance', {detail: {...appearance}}));
}
export function getAppearance() { return {...appearance}; }
export function setAppearance(change, persist = true) {
  appearance = normalize({...appearance, ...change});
  apply();
  if (persist) {
    try { localStorage.setItem(key, JSON.stringify(appearance)); } catch { /* Private sessions still use the current choice. */ }
  }
}
window.addEventListener('storage', event => {
  if (event.key === null || event.key === key) {
    appearance = read();
    apply();
  }
});
apply();
