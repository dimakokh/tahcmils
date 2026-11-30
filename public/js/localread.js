// Локальное прочтение: отмечаем просмотренные сообщения без отправки read на сервер.
import { settings } from './settings.js?v=23';

const KEY = 'tm_localread';
let data;
try { data = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { data = {}; }

function store() {
  try { localStorage.setItem(KEY, JSON.stringify(data)); } catch {}
}

export const localSeen = chatId => data[chatId] || 0;

export function markLocal(chatId, seq) {
  if (!settings.localRead || !chatId || !seq || localSeen(chatId) >= seq) return;
  data[chatId] = seq;
  store();
}

export const isLocalRead = (chatId, seq) => !!settings.localRead && !!seq && seq <= localSeen(chatId);

// Счётчик непрочитанных в списке чатов учитывает локально просмотренные сообщения.
export function localUnread(chatId, messages, meId, serverUnread, latestSeq = 0) {
  let n = serverUnread || 0;
  if (!settings.localRead || !n) return n;
  const seen = localSeen(chatId);
  // Если открыт актуальный хвост чата, локальный просмотр покрывает серверный unread целиком.
  if (seen && latestSeq && seen >= latestSeq) return 0;
  if (seen && messages) for (const m of messages) if (m.seq <= seen && m.senderId !== meId) n--;
  return Math.max(0, n);
}
