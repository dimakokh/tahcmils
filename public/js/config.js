import { safeUrl } from './sanitize.js?v=87';

const DEFAULT_APIS = [
  'https://tahcmils.wispbyte.app/api',
  'https://tahcmils.wispbyte.org/api',
  'https://tahcmils.freesrv.com/api'
];
const DEFAULT_API = DEFAULT_APIS[0];
const LEGACY_API = 'https://milschat.dimakokh999.workers.dev/api';
const OLD_HOST = 'tahcmils.wisp.uno';
const NEW_HOST = 'tahcmils.freesrv.com';
const MIRRORS_KEY = 'tm_api_mirrors';
const FALLBACK_KEY = 'tm_api_fallback';

// Старый нестабильный домен заменяем на новый, даже если он уже сохранён
// в localStorage у пользователя.
function migrateApi(value) {
  const v = String(value ?? '').trim();
  if (!v) return v;
  try {
    const u = new URL(v, 'https://local.invalid');
    if (u.hostname.toLowerCase() === OLD_HOST) {
      u.protocol = 'https:';
      u.hostname = NEW_HOST;
      return u.toString().replace(/\/+$/, '');
    }
  } catch {}
  return v.replace(/tahcmils\.wisp\.uno/gi, NEW_HOST);
}

const apiValue = v => {
  const saved = safeUrl(migrateApi(v)).replace(/\/+$/, '');
  const relative = saved.startsWith('/') && !saved.startsWith('//');
  return saved && (relative || /^https?:\/\//i.test(saved)) ? saved : '';
};

const listValue = raw => {
  if (!Array.isArray(raw)) return null;
  return raw.map(apiValue).filter(Boolean);
};

export const CONFIG = {
  get API() {
    const saved = apiValue(localStorage.getItem('tm_api') || '');
    return !saved || saved === LEGACY_API ? DEFAULT_API : saved;
  },
  set API(v) {
    const value = apiValue(v);
    if (!value) localStorage.removeItem('tm_api');
    else localStorage.setItem('tm_api', value);
  },
  get API_MIRRORS() {
    let saved = null;
    try { saved = listValue(JSON.parse(localStorage.getItem(MIRRORS_KEY) || 'null')); } catch {}
    if (saved) return saved;
    return DEFAULT_APIS.filter(u => u !== this.API);
  },
  set API_MIRRORS(v) {
    const value = listValue(v) || [];
    if (!value.length) localStorage.removeItem(MIRRORS_KEY);
    else localStorage.setItem(MIRRORS_KEY, JSON.stringify(value));
  },
  get API_FALLBACK() {
    return localStorage.getItem(FALLBACK_KEY) !== '0';
  },
  set API_FALLBACK(v) {
    localStorage.setItem(FALLBACK_KEY, v ? '1' : '0');
  },
  get API_LIST() {
    const list = [this.API];
    if (this.API_FALLBACK) list.push(...this.API_MIRRORS);
    return [...new Set(list.filter(Boolean))];
  },
  get DEFAULT_APIS() { return DEFAULT_APIS.slice(); },
  WS: 'wss://slimchat.me/ws',
  CLIENT: 'TahcMils/1.0',
  PLATFORM: 'web',
  GHOST_DEFAULT_POLL_SEC: 30
};
