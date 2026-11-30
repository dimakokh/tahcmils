import { CONFIG } from './config.js';
import { bus } from './utils.js';

const KEY = 'tm_settings';
const def = { ghost: false, pollSec: CONFIG.GHOST_DEFAULT_POLL_SEC, theme: 'auto', accent: '#5b6cff' };
export const settings = { ...def, ...JSON.parse(localStorage.getItem(KEY) || '{}') };

export function applyTheme() {
  const r = document.documentElement;
  settings.theme === 'auto' ? r.removeAttribute('data-theme') : (r.dataset.theme = settings.theme);
  r.style.setProperty('--accent', settings.accent);
}

export function saveSettings(patch) {
  Object.assign(settings, patch);
  localStorage.setItem(KEY, JSON.stringify(settings));
  applyTheme();
  bus.emit('settings', settings);
}
