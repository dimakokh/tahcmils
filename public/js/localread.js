// Локальное прочтение: отмечаем просмотренные сообщения без отправки read на сервер.
import { settings } from './settings.js?v=23';

const KEY = 'tm_localread';
let data;
try { data = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { data = {}; }

function store() {
  try { localStorage.setItem(KEY, JSON.stringify(data)); } catch {}
}

export const localSeen = chatId => Number(data[chatId]) || 0;

export function markLocal(chatId, seq) {
  seq = Number(seq) || 0;
  if (!settings.localRead || !chatId || !seq || localSeen(chatId) >= seq) return;
  data[chatId] = seq;
  store();
}

export const isLocalRead = (chatId, seq) => !!settings.localRead && !!seq && seq <= localSeen(chatId);

// Счётчик непрочитанных в списке чатов учитывает локально просмотренные сообщения.
export function localUnread(chatId, messages, meId, serverUnread, latestSeq = 0) {
  let n = Number(serverUnread) || 0;
  if (!settings.localRead || !n) return n;
  const seen = localSeen(chatId);
  const cachedLatest = Array.isArray(messages)
    ? messages.reduce((max, m) => Math.max(max, Number(m.seq) || 0), 0)
    : 0;
  // API может не вернуть lastSeq/seq последнего сообщения — тогда используем край кэша,
  // который только что был показан и записан в localSeen.
  const latest = Number(latestSeq) || cachedLatest;
  if (seen && latest && seen >= latest) return 0;
  if (seen && Array.isArray(messages)) {
    for (const m of messages) {
      const seq = Number(m.seq) || 0;
      if (seq && seq <= seen && m.senderId !== meId) n--;
    }
  }
  return Math.max(0, n);
}
