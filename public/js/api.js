import { CONFIG } from './config.js?v=58';
import { bus } from './utils.js?v=58';
import { AUTH_KEY, normalizeSession, rememberSession, forgetSession, sessions, switchSession } from './accounts.js?v=58';

const KEY = AUTH_KEY;
// Маршруты без входа: не отправляем им токен даже при добавлении второго аккаунта.
const PUBLIC_AUTH = new Set([
  '/auth/login/request-code', '/auth/login/confirm-code', '/auth/login',
  '/auth/email/request-code', '/auth/email/confirm-code', '/auth/register',
  '/auth/password/request-code', '/auth/password/check-code',
  '/auth/password/reset-with-code', '/auth/password/reset-with-code-email'
]);
const isPublicAuth = path => PUBLIC_AUTH.has(path.split('?')[0]) || path.startsWith('/auth/qr/');

function readActive() {
  try { return normalizeSession(JSON.parse(localStorage.getItem(KEY) || 'null')); } catch { return null; }
}

const initial = readActive();
export const auth = {
  data: initial,
  set(d) {
    const s = normalizeSession(d);
    this.data = s;
    if (!s) { localStorage.removeItem(KEY); return; }
    s.api = CONFIG.API;
    localStorage.setItem(KEY, JSON.stringify(s));
    rememberSession(s);
  }
};

// Миграция старого tm_auth: закрепляем sid и сразу добавляем сессию в список.
if (initial) {
  initial.api = initial.api || CONFIG.API;
  try { localStorage.setItem(KEY, JSON.stringify(initial)); } catch {}
  rememberSession(initial);
}

let refreshing = null;
function refresh() {
  if (!refreshing) {
    refreshing = (async () => {
      if (!auth.data?.refreshToken) return false;
      const r = await fetch(CONFIG.API + '/auth/refresh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Slim-Client': CONFIG.CLIENT },
        body: JSON.stringify({ refreshToken: auth.data.refreshToken })
      });
      if (r.ok) {
        const j = await r.json();
        auth.set({ ...auth.data, accessToken: j.accessToken, refreshToken: j.refreshToken });
        return true;
      }
      let j = {}; try { j = await r.json(); } catch {}
      if (j.error === 'INVALID_REFRESH') logout(false);   // только в этом случае разлогиниваем
      return false;
    })().finally(() => { refreshing = null; });
  }
  return refreshing;
}

export async function api(method, path, body) {
  const send = () => {
    const headers = { 'X-Slim-Client': CONFIG.CLIENT };
    if (auth.data && !isPublicAuth(path)) headers.Authorization = 'Bearer ' + auth.data.accessToken;
    let b;
    if (body instanceof FormData) b = body;
    else if (body !== undefined) { headers['Content-Type'] = 'application/json'; b = JSON.stringify(body); }
    return fetch(CONFIG.API + path, { method, headers, body: b });
  };
  let r = await send();
  if (r.status === 401 && auth.data?.refreshToken && !path.startsWith('/auth/')) {
    if (await refresh()) r = await send();
  }
  if (r.status === 204) return null;
  let j = null; try { j = await r.json(); } catch {}
  if (!r.ok) {
    const e = new Error(j?.message || 'Ошибка ' + r.status);
    e.status = r.status; e.code = j?.error; e.retryAfter = j?.retryAfter;
    throw e;
  }
  return j;
}

export async function ensureFreshToken() {
  try { await api('GET', '/auth/me'); } catch {}
}

export async function logout(callServer = true) {
  const data = auth.data;
  const rt = data?.refreshToken, id = data?.sid;
  if (callServer && rt) {
    try { await fetch(CONFIG.API + '/auth/logout', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Slim-Client': CONFIG.CLIENT }, body: JSON.stringify({ refreshToken: rt }) }); } catch {}
  }
  auth.set(null);
  if (id) forgetSession(id);
  blobs.clear();
  // Если остались другие сессии — переключаемся на первую без выхода на экран входа.
  const next = sessions()[0];
  if (next && switchSession(next.sid)) return;
  bus.emit('logout');
}

// Файлы /uploads/... требуют Bearer, поэтому качаем как blob и кэшируем
const blobs = new Map();
export function mediaUrl(p) {
  if (!p) return Promise.resolve(null);
  if (!auth.data) return Promise.reject(new Error('no session'));
  if (!blobs.has(p)) {
    blobs.set(p, fetch(CONFIG.API + p, { headers: { Authorization: 'Bearer ' + auth.data.accessToken } })
      .then(r => r.ok ? r.blob() : Promise.reject(new Error('media ' + r.status)))
      .then(b => URL.createObjectURL(b))
      .catch(e => { blobs.delete(p); throw e; }));
  }
  return blobs.get(p);
}
