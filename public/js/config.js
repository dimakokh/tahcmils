// API-адрес можно сменить в «Настройки сервера» на экране входа (хранится в localStorage):
//   /api                          — свой прокси (Node/PHP, см. server.js)
//   https://xxx.workers.dev       — Cloudflare Worker из proxy/worker.js (без PHP и без своего сервера)
//   https://slimchat.me           — напрямую; сработает ТОЛЬКО там, где нет CORS-ограничений
//                                   (Electron, Tauri, Capacitor/Android WebView, расширение браузера)
export const CONFIG = {
  get API() { return (localStorage.getItem('tm_api') || 'https://milschat.dimakokh999.workers.dev/api').replace(/\/+$/, ''); },
  set API(v) { v ? localStorage.setItem('tm_api', v.trim()) : localStorage.removeItem('tm_api'); },
  WS: 'wss://slimchat.me/ws',       // WebSocket CORS не касается — всегда напрямую
  CLIENT: 'TahcMils/1.0',
  PLATFORM: 'web',
  GHOST_DEFAULT_POLL_SEC: 30
};
