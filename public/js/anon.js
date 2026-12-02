import { CONFIG } from './config.js?v=49';

export const ANON_NAME = 'MilsAnon';
export const ANON_WARNING = 'Не рекомендуем менять ник, пожалуйста — это послужит продвижением проекта. Можете, но не делайте основой: потерял доступ к почте — аккаунт входу не подлежит. Тогда ну всё, мы её вроде не вернём уже.';

const norm = v => String(v || '').trim().toLowerCase();

export function isMilsAnon(user) {
  return [user?.displayName, user?.username].some(v => {
    const value = norm(v);
    return value === 'milsanon' || value.startsWith('milsanon_');
  });
}

export function anonUsername() {
  const bytes = new Uint8Array(5);
  try { crypto.getRandomValues(bytes); }
  catch { for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256); }
  return 'MilsAnon_' + Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

export async function anonFetch(path, body) {
  const local = /^(localhost|127\.0\.0\.1|\[::1\])$/i.test(location.hostname);
  const route = path.endsWith('/') ? path : path + '/';
  const fallback = 'https://tahcmils.wisp.uno/api/anon' + route;
  const apiTarget = CONFIG.API + '/anon' + route;
  const sameOrigin = '/api/anon' + route;
  const candidates = local ? [sameOrigin, apiTarget, fallback] : [apiTarget, fallback, sameOrigin];
  const targets = [];
  for (const target of candidates) {
    if (!target) continue;
    let url;
    try { url = new URL(target, location.origin); } catch { continue; }
    if (!local && url.origin === location.origin) continue;
    const href = url.href;
    if (!targets.includes(href)) targets.push(href);
  }
  let lastError = new Error('Прокси 22.do не найден. Нужен обновлённый server.js с /api/anon/mailbox и /api/anon/code.');
  for (const target of targets) {
    let r;
    try {
      r = await fetch(target, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body || {})
      });
    } catch (e) {
      lastError = new Error('Не удалось подключиться к прокси 22.do: ' + (e.message || e));
      continue;
    }
    let data = null;
    try { data = await r.json(); } catch {}
    if (r.status === 404 || r.status === 405 || r.status === 501 || (!data && r.ok)) {
      lastError = new Error('Прокси 22.do недоступен (' + r.status + ') на ' + target + '. Нужен обновлённый server.js.');
      continue;
    }
    if (!r.ok || data?.error) {
      throw new Error(data?.error || data?.message || ('Прокси 22.do ответил ' + r.status));
    }
    return data;
  }
  throw lastError;
}
