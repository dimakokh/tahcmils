const DEFAULT_API = 'https://tahcmils.wisp.uno/api';
const LEGACY_API = 'https://milschat.dimakokh999.workers.dev/api';

export const CONFIG = {
  get API() {
    const saved = (localStorage.getItem('tm_api') || '').trim().replace(/\/+$/, '');
    return !saved || saved === LEGACY_API ? DEFAULT_API : saved;
  },
  set API(v) {
    const value = String(v || '').trim();
    if (!value) localStorage.removeItem('tm_api');
    else localStorage.setItem('tm_api', value);
  },
  WS: 'wss://slimchat.me/ws',
  CLIENT: 'TahcMils/1.0',
  PLATFORM: 'web',
  GHOST_DEFAULT_POLL_SEC: 30
};
