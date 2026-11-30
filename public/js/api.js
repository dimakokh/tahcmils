import { CONFIG } from './config.js?v=23';
import { bus } from './utils.js?v=23';

const KEY = 'tm_auth';
export const auth = {
  data: JSON.parse(localStorage.getItem(KEY) || 'null'),
  set(d) {
    this.data = d;
    d ? localStorage.setItem(KEY, JSON.stringify(d)) : localStorage.removeItem(KEY);
  }
};

let refreshing = null;
function refresh() {
  if (!refreshing) {
    refreshing = (async () => {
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
    if (auth.data) headers.Authorization = 'Bearer ' + auth.data.accessToken;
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
  const rt = auth.data?.refreshToken;
  if (callServer && rt) {
    try { await fetch(CONFIG.API + '/auth/logout', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Slim-Client': CONFIG.CLIENT }, body: JSON.stringify({ refreshToken: rt }) }); } catch {}
  }
  auth.set(null);
  blobs.clear();
  bus.emit('logout');
}

// Файлы /uploads/... требуют Bearer, поэтому качаем как blob и кэшируем
const blobs = new Map();
export function mediaUrl(p) {
  if (!p) return Promise.resolve(null);
  if (!blobs.has(p)) {
    blobs.set(p, fetch(CONFIG.API + p, { headers: { Authorization: 'Bearer ' + auth.data.accessToken } })
      .then(r => r.ok ? r.blob() : Promise.reject(new Error('media ' + r.status)))
      .then(b => URL.createObjectURL(b))
      .catch(e => { blobs.delete(p); throw e; }));
  }
  return blobs.get(p);
}
