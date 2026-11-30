import { CONFIG } from './config.js?v=15';
import { bus } from './utils.js?v=15';

const KEY = 'tm_settings';
const def = { ghost: false, localRead: true, pollSec: CONFIG.GHOST_DEFAULT_POLL_SEC, theme: 'auto', accent: '#5b6cff', scale: 'large' };
export const settings = { ...def, ...JSON.parse(localStorage.getItem(KEY) || '{}') };

export function applyTheme() {
  const r = document.documentElement;
  settings.theme === 'auto' ? r.removeAttribute('data-theme') : (r.dataset.theme = settings.theme);
  r.dataset.scale = ['compact', 'normal', 'large'].includes(settings.scale) ? settings.scale : 'large';
  r.style.setProperty('--accent', settings.accent);
}

export function saveSettings(patch) {
  Object.assign(settings, patch);
  localStorage.setItem(KEY, JSON.stringify(settings));
  applyTheme();
  bus.emit('settings', settings);
}
