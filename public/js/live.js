// Живое обновление.
//  Обычный режим: WebSocket — мгновенные события, «в сети», «печатает», прочтение.
//  Режим призрака: WebSocket НЕ открывается вообще (иначе вы «в сети»),
//  прочтение и «печатает» не отправляются, всё обновляется опросом раз в N секунд (по умолчанию 30 = 0.5 мин).
import { CONFIG } from './config.js?v=19';
import { api, auth, logout, ensureFreshToken } from './api.js?v=19';
import { settings } from './settings.js?v=19';
import { state, upsert, removeMsg, setTyping } from './state.js?v=19';
import { bus } from './utils.js?v=19';

let ws = null, pollTimer = null, retryTimer = null, retry = 0, running = false, lastTick = 0;

export const isGhost = () => settings.ghost;
export const mode = () => (settings.ghost ? 'ghost' : 'live');

export async function loadChats() {
  const r = await api('GET', '/chats');
  state.chats = r.chats;
  bus.emit('chats');
}

// Последние сообщения чата (подхватывает и новые, и правки, и надгробия)
export async function syncChat(chatId) {
  const r = await api('GET', `/chats/${chatId}/messages?limit=50`);
  r.messages.forEach(m => upsert(chatId, m));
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
  let opened = false;
  ws.onopen = async () => {
    opened = true; retry = 0;
    ws.send(JSON.stringify({ type: 'presence', active: !document.hidden }));
    // после (пере)подключения события могли потеряться — синхронизируемся
    try { await loadChats(); if (state.current) await syncChat(state.current); } catch {}
  };
  ws.onmessage = ev => { try { onEvent(JSON.parse(ev.data)); } catch (e) { console.error(e); } };
  ws.onclose = async ev => {
    ws = null;
    if (ev.code === 4001) return logout(false);
    if (!running || isGhost()) return;
    if (!opened) await ensureFreshToken();         // вероятно токен истёк
    retryTimer = setTimeout(connect, Math.min(30000, 1000 * 2 ** retry++));
  };
}

let chatsDebounce = null;
const reloadChatsSoon = () => { clearTimeout(chatsDebounce); chatsDebounce = setTimeout(() => loadChats().catch(() => {}), 400); };

function onEvent({ type, payload: p }) {
  switch (type) {
    case 'message':
      upsert(p.chatId, p); setTyping(p.chatId, p.senderId, false);
      bus.emit('messages', p.chatId); reloadChatsSoon(); break;
    case 'message-edited':
      upsert(p.chatId, p, { partial: true }); bus.emit('messages', p.chatId); break;
    case 'message-deleted':
      removeMsg(p.chatId, p.messageId); bus.emit('messages', p.chatId); reloadChatsSoon(); break;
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
    case 'chat-cleared': state.msgs.delete(p.chatId); bus.emit('messages', p.chatId); reloadChatsSoon(); break;
    case 'chat-deleted': state.msgs.delete(p.chatId); reloadChatsSoon(); break;
    case 'poll-changed': {
      const m = (state.msgs.get(p.chatId) || []).find(x => x.id === p.messageId);
      if (m) { p.poll.myVotes = m.poll?.myVotes ?? null; m.poll = p.poll; bus.emit('messages', p.chatId); } break;
    }
  }
}

document.addEventListener('visibilitychange', () => {
  if (ws?.readyState === 1 && !isGhost()) ws.send(JSON.stringify({ type: 'presence', active: !document.hidden }));
});

// ---------- управление ----------
export function stop() {
  running = false;
  clearInterval(pollTimer); clearTimeout(retryTimer);
  if (ws) { ws.onclose = null; ws.close(); ws = null; }
}

export function start() {
  stop();
  if (!auth.data) return;
  running = true;
  if (isGhost()) startPoll();
  else { loadChats().catch(() => {}); connect(); }
}

let refreshing = null;
// Ручное обновление из таймера опроса: не запускаем параллельные тики.
export function refreshNow() {
  if (!refreshing) refreshing = tick().finally(() => { refreshing = null; });
  return refreshing;
}

export const nextPollIn = () => Math.max(0, Math.round((lastTick + Math.max(5, settings.pollSec) * 1000 - Date.now()) / 1000));

bus.on('settings', () => { if (auth.data) start(); });   // переключили призрака/интервал — перезапуск
