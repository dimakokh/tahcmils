import { safeUrl } from './sanitize.js?v=61';

const DEFAULT_API = 'https://tahcmils.wispbyte.app/api';
const LEGACY_API = 'https://milschat.dimakokh999.workers.dev/api';

const apiValue = v => {
  const saved = safeUrl(String(v ?? '').trim()).replace(/\/+$/, '');
  const relative = saved.startsWith('/') && !saved.startsWith('//');
  return saved && (relative || /^https?:\/\//i.test(saved)) ? saved : '';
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
  WS: 'wss://slimchat.me/ws',
  CLIENT: 'TahcMils/1.0',
  PLATFORM: 'web',
  GHOST_DEFAULT_POLL_SEC: 30
};
