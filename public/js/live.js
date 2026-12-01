// Живое обновление.
//  Обычный режим: WebSocket — мгновенные события, «в сети», «печатает», прочтение.
//  Режим призрака: WebSocket НЕ открывается вообще (иначе вы «в сети»),
//  прочтение и «печатает» не отправляются, всё обновляется опросом раз в N секунд (по умолчанию 30 = 0.5 мин).
import { CONFIG } from './config.js?v=26';
import { api, auth, logout, ensureFreshToken } from './api.js?v=26';
import { settings } from './settings.js?v=33';
import { state, upsert, removeMsg, setTyping } from './state.js?v=26';
import { bus } from './utils.js?v=26';
import { archiveDeleted, archiveDeletedById, archiveClearedChat, archiveMissingFromSync, rememberMessage, ignoredIds } from './spy.js?v=33';
import { readChat, writeChat, clearChat, clearAll } from './chatcache.js?v=33';

let ws = null, pollTimer = null, retryTimer = null, retry = 0, running = false, lastTick = 0;
const spySyncedAt = new Map();
const spyPending = new Map();
let cacheTimer = null;
const accountId = () => auth.data?.user?.id || 'unknown';
const cacheInterval = () => Math.max(10, Number(settings.spySyncSec) || 30) * 1000;

export const isGhost = () => settings.ghost;
export const mode = () => (settings.ghost ? 'ghost' : 'live');

export async function loadChats() {
  const r = await api('GET', '/chats');
  state.chats = r.chats;
  bus.emit('chats');
  // Готовый список из /chats: если сервер отдал сообщения чата, сразу в кэш.
  for (const c of r.chats) {
    const msgs = Array.isArray(c.messages) ? c.messages : Array.isArray(c.lastMessages) ? c.lastMessages : null;
    if (!msgs?.length) continue;
    const ignored = settings.spy ? await ignoredIds(c.id) : new Set();
    writeChat(accountId(), c.id, msgs.filter(m => !m.deletedAt && !ignored.has(m.id))).catch(() => {});
  }
  if (settings.spy) syncSpyTails();
}

export async function loadCachedChat(chatId) {
  const ignored = settings.spy ? await ignoredIds(chatId) : new Set();
  const messages = (await readChat(accountId(), chatId)).filter(m => !m.deletedAt && !ignored.has(m.id));
  messages.forEach(m => upsert(chatId, m));
  return messages;
}

async function cacheChat(chatId) {
  const arr = state.msgs.get(chatId) || [];
  if (arr.length) await writeChat(accountId(), chatId, arr);
}

export function warmChatCache() {
  clearInterval(cacheTimer);
  const tick = async () => {
    for (const c of state.chats) {
      if (state.current === c.id) continue; // открытый чат обновляется сам
      try { await syncChat(c.id, { cacheOnly: true }); } catch {}
    }
  };
  cacheTimer = setInterval(() => { tick().catch(() => {}); }, cacheInterval());
}

export function forgetChatCache(chatId = null) {
  if (!auth.data) return;
  (chatId ? clearChat(accountId(), chatId) : clearAll(accountId())).catch(() => {});
}

function syncSpyTails() {
  const now = Date.now();
  const due = state.chats.filter(c => now - (spySyncedAt.get(c.id) || 0) > 60_000);
  due.forEach(c => spySyncedAt.set(c.id, now));
  Promise.allSettled(due.map(c => syncChat(c.id))).then(results => {
    results.forEach((result, i) => {
      if (result.status === 'rejected') {
        spySyncedAt.delete(due[i].id);
        console.warn('spy tail sync', due[i].id, result.reason);
      }
    });
  }).catch(e => console.warn('spy tails', e));
}

// Последние сообщения чата (подхватывает и новые, и правки, и надгробия)
export async function syncChat(chatId, { cacheOnly = false } = {}) {
  const r = await api('GET', `/chats/${chatId}/messages?limit=50`);
  const ignored = settings.spy ? await ignoredIds(chatId) : new Set();
  if (settings.spy) {
    for (const m of r.messages) {
      if (ignored.has(m.id)) continue;
      if (m.deletedAt) await archiveDeleted(chatId, m, { deletedAt: m.deletedAt, source: 'sync' }).catch(e => console.warn('spy archive', e));
      else await rememberMessage(chatId, m, 'sync', { saveMedia: true }).catch(e => console.warn('spy cache', e));
    }
    await archiveMissingFromSync(chatId, r.messages).catch(e => console.warn('spy sync diff', e));
  }
  // Надгробия и игнорируемые сообщения не пишем ни в кэш переписки, ни в ленту.
  const cacheable = r.messages.filter(m => !m.deletedAt && !ignored.has(m.id));
  if (cacheOnly) {
    // Не затираем кэш открытого чата и не дёргаем его рендер.
    if (state.current !== chatId) state.msgs.set(chatId, [...cacheable].sort((a, b) => a.seq - b.seq));
    await writeChat(accountId(), chatId, cacheable);
    return;
  }
  for (const m of r.messages) {
    if (ignored.has(m.id)) removeMsg(chatId, m.id);
    else upsert(chatId, m);
  }
  await writeChat(accountId(), chatId, cacheable);
  bus.emit('messages', chatId);
}

export async function markRead(chatId, seq) {
  if (isGhost() || !seq) return;                   // призрак: прочтение не отправляем
  try { await api('POST', `/chats/${chatId}/read`, { seq }); } catch {}
}

export function sendTyping(chatId, kind = 'text') {
  if (isGhost() || ws?.readyState !== 1) return;   // призрак: «печатает» не отправляем
  ws.send(JSON.stringify({ type: 'typing', chatId, kind }));
}

// ---------- опрос (призрак) ----------
async function tick() {
  lastTick = Date.now();
  bus.emit('poll', lastTick);
  try {
    await loadChats();
    if (state.current) await syncChat(state.current);
  } catch (e) { console.warn('poll', e); }
}

function startPoll() {
  clearInterval(pollTimer);
  const ms = Math.max(5, settings.pollSec) * 1000;
  tick();
  pollTimer = setInterval(tick, ms);
}

// ---------- WebSocket (обычный режим) ----------
async function connect() {
  if (!running || isGhost()) return;
  const url = `${CONFIG.WS}?token=${encodeURIComponent(auth.data.accessToken)}`;
  ws = new WebSocket(url);
  ws.onopen = async () => {
    retry = 0;
    // Обычный режим означает постоянный online-presence, даже если вкладка в фоне.
    sendPresence(true);
    // после (пере)подключения события могли потеряться — синхронизируемся
    try { await loadChats(); if (state.current) await syncChat(state.current); } catch {}
  };
  ws.onmessage = ev => { try { onEvent(JSON.parse(ev.data)); } catch (e) { console.error(e); } };
  ws.onclose = async ev => {
    ws = null;
    if (ev.code === 4001) return logout(false);
    if (!running || isGhost()) return;
    // Получаем свежий access token перед reconnect: сервер мог закрыть сокет
    // после истечения срока его действия.
    if (!await ensureFreshToken()) {
      retryTimer = setTimeout(connect, Math.min(30000, 1000 * 2 ** retry++));
      return;
    }
    retryTimer = setTimeout(connect, Math.min(30000, 1000 * 2 ** retry++));
  };
  ws.onerror = () => { /* onclose выполняет reconnect; suppress unhandled socket noise */ };
}

function sendPresence(active = true) {
  if (!ws || ws.readyState !== WebSocket.OPEN || isGhost()) return;
  try { ws.send(JSON.stringify({ type: 'presence', active: !!active })); }
  catch (e) { console.warn('presence update failed', e); }
}

let chatsDebounce = null;
const reloadChatsSoon = () => { clearTimeout(chatsDebounce); chatsDebounce = setTimeout(() => loadChats().catch(() => {}), 400); };

function onEvent({ type, payload: p }) {
  switch (type) {
    case 'message':
      if (settings.spy) {
        const key = `${p.chatId}:${p.id}`;
        const pending = rememberMessage(p.chatId, p, 'event', { saveMedia: true }).catch(e => console.warn('spy cache', e));
        spyPending.set(key, pending);
        pending.finally(() => { if (spyPending.get(key) === pending) spyPending.delete(key); });
      }
      upsert(p.chatId, p); setTyping(p.chatId, p.senderId, false);
      cacheChat(p.chatId).catch(() => {});
      bus.emit('messages', p.chatId); reloadChatsSoon(); break;
    case 'message-edited':
      if (settings.spy) rememberMessage(p.chatId, p, 'edit-event', { saveMedia: true }).catch(e => console.warn('spy cache', e));
      upsert(p.chatId, p, { partial: true }); cacheChat(p.chatId).catch(() => {}); bus.emit('messages', p.chatId); break;
    case 'message-deleted':
      if (settings.spy) {
        const key = `${p.chatId}:${p.messageId}`;
        (async () => {
          await spyPending.get(key)?.catch(() => {});
          const cached = settings.spyAutoSnapshot ? (state.msgs.get(p.chatId) || []).find(m => m.id === p.messageId) : null;
          const snapshot = p.message || p.deletedMessage || cached || (p.body || p.attachments ? { ...p, id: p.messageId } : null);
          const options = { deletedAt: p.deletedAt, source: 'event', skipCache: !settings.spyAutoSnapshot };
          if (snapshot) await archiveDeleted(p.chatId, snapshot, options);
          else await archiveDeletedById(p.chatId, p.messageId, null, options);
        })().catch(e => console.warn('spy archive', e));
      }
      removeMsg(p.chatId, p.messageId); cacheChat(p.chatId).catch(() => {}); bus.emit('messages', p.chatId); reloadChatsSoon(); break;
    case 'reaction': {
      const m = (state.msgs.get(p.chatId) || []).find(x => x.id === p.messageId);
      if (m) { m.reactions = p.reactions; bus.emit('messages', p.chatId); } break;
    }
    case 'read': case 'chat-pin-changed': reloadChatsSoon(); break;
    case 'typing': if (p.userId !== auth.data.user.id) setTyping(p.chatId, p.userId); break;
    case 'presence': {
      state.chats.forEach(c => { if (c.peer?.id === p.userId) { c.peer.online = p.online; if (p.lastSeenAt) c.peer.lastSeenAt = p.lastSeenAt; } });
      bus.emit('chats'); break;
    }
    case 'chat-cleared':
      if (settings.spy) archiveClearedChat(p.chatId).catch(e => console.warn('spy clear archive', e));
      state.msgs.delete(p.chatId); forgetChatCache(p.chatId); bus.emit('messages', p.chatId); reloadChatsSoon(); break;
    case 'chat-deleted': state.msgs.delete(p.chatId); forgetChatCache(p.chatId); reloadChatsSoon(); break;
    case 'poll-changed': {
      const m = (state.msgs.get(p.chatId) || []).find(x => x.id === p.messageId);
      if (m) { p.poll.myVotes = m.poll?.myVotes ?? null; m.poll = p.poll; bus.emit('messages', p.chatId); } break;
    }
  }
}

document.addEventListener('visibilitychange', () => {
  // Скрытие вкладки не должно переводить обычный аккаунт в offline/away.
  if (!document.hidden) sendPresence(true);
});

// ---------- управление ----------
export function stop() {
  running = false;
  clearInterval(pollTimer); clearInterval(cacheTimer); clearTimeout(retryTimer);
  if (ws) { ws.onclose = null; ws.close(); ws = null; }
}

export function start() {
  stop();
  if (!auth.data) return;
  running = true;
  if (isGhost()) startPoll();
  else { loadChats().catch(() => {}); connect(); }
  warmChatCache();
  if (settings.spy) syncSpyTails();
}

let refreshing = null;
// Ручное обновление из таймера опроса: не запускаем параллельные тики.
export function refreshNow() {
  if (!refreshing) refreshing = tick().finally(() => { refreshing = null; });
  return refreshing;
}

export const nextPollIn = () => Math.max(0, Math.round((lastTick + Math.max(5, settings.pollSec) * 1000 - Date.now()) / 1000));

bus.on('settings', (next, previous) => {
  if (!auth.data) return;
  if (previous?.spy !== next?.spy) {
    spySyncedAt.clear();
    if (next.spy) syncSpyTails();
  }
  if (previous?.ghost !== next?.ghost || previous?.pollSec !== next?.pollSec) start();
  if (previous?.spySyncSec !== next?.spySyncSec) warmChatCache();
});
