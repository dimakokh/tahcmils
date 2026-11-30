// Локальный архив удалённых сообщений. Записи остаются только в этом браузере.
import { auth } from './api.js?v=26';
import { CONFIG } from './config.js?v=26';
import { settings } from './settings.js?v=26';
import { bus } from './utils.js?v=26';
import { state, chatTitle } from './state.js?v=26';

const DB = 'tahcmils-spy';
const STORE = 'deleted';
const MAX_MEDIA_BYTES = 20 * 1024 * 1024;
const MAX_ARCHIVE_MEDIA_BYTES = 150 * 1024 * 1024;
const MAX_CACHED_RECORDS = 1000;
let dbPromise;

function db() {
  if (!dbPromise) dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      const d = req.result;
      if (!d.objectStoreNames.contains(STORE)) {
        const store = d.createObjectStore(STORE, { keyPath: 'key' });
        store.createIndex('account', 'account');
        store.createIndex('chatId', 'chatId');
        store.createIndex('deletedAt', 'deletedAt');
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Не удалось открыть локальный архив'));
  });
  return dbPromise;
}

const accountId = () => auth.data?.user?.id || 'unknown';
const keyFor = (chatId, messageId) => `${accountId()}:${chatId}:${messageId}`;

function request(tx, req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || tx.error || new Error('Ошибка локального архива'));
  });
}

async function mutateRow(key, update) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    let next = null;
    const get = store.get(key);
    get.onsuccess = () => {
      try {
        next = update(get.result || null);
        if (next) store.put(next);
      } catch (e) { tx.abort(); reject(e); }
    };
    tx.oncomplete = () => resolve(next);
    tx.onerror = () => reject(tx.error || new Error('Ошибка локального архива'));
    tx.onabort = () => reject(tx.error || new Error('Транзакция локального архива отменена'));
  });
}

async function preserveMedia(attachments) {
  let reservedBytes = 0;
  const saved = [];
  for (const attachment of attachments || []) {
    const copy = { ...attachment };
    if (attachment?.spyBlob || !attachment?.storageKey || !['image', 'video', 'circle'].includes(attachment.kind)) {
      saved.push(copy);
      continue;
    }
    try {
      const headers = {};
      if (auth.data?.accessToken) headers.Authorization = 'Bearer ' + auth.data.accessToken;
      const response = await fetch(CONFIG.API + attachment.storageKey, { headers });
      if (!response.ok) throw new Error(`media ${response.status}`);
      const blob = await response.blob();
      if (blob.size > MAX_MEDIA_BYTES) {
        saved.push({ ...copy, spyMediaError: 'Файл больше 20 МБ — не помещён в архив' });
        continue;
      }
      if (!await hasMediaBudget(blob.size + reservedBytes)) {
        saved.push({ ...copy, spyMediaError: 'Локальный архив достиг лимита 150 МБ' });
        continue;
      }
      reservedBytes += blob.size;
      saved.push({ ...copy, spyBlob: blob, spyMediaSavedAt: new Date().toISOString() });
    } catch (e) {
      saved.push({ ...copy, spyMediaError: e.message || 'Не удалось сохранить файл' });
    }
  }
  return saved;
}

async function hasMediaBudget(incomingBytes) {
  const d = await db();
  const tx = d.transaction(STORE, 'readonly');
  const rows = await request(tx, tx.objectStore(STORE).index('account').getAll(accountId()));
  const total = rows.reduce((sum, row) => sum + (row.message?.attachments || []).reduce((n, a) => n + (a.spyBlob?.size || 0), 0), 0);
  return total + incomingBytes <= MAX_ARCHIVE_MEDIA_BYTES;
}

export async function rememberMessage(chatId, message, source = 'sync', { saveMedia = false } = {}) {
  if (!settings.spy || !chatId || !message?.id || message.deletedAt) return false;
  const d = await db();
  const tx = d.transaction(STORE, 'readonly');
  const existing = await request(tx, tx.objectStore(STORE).get(keyFor(chatId, message.id)));
  if (existing?.deletedAt) return false;
  if (existing?.message) {
    const stored = existing.message;
    let attachments = message.attachments?.length
      ? message.attachments.map((a, i) => ({ ...stored.attachments?.[i], ...a,
        ...(stored.attachments?.[i]?.spyBlob ? { spyBlob: stored.attachments[i].spyBlob, spyMediaSavedAt: stored.attachments[i].spyMediaSavedAt } : {}) }))
      : (stored.attachments || []);
    const merged = { ...stored, ...message, attachments };
    if (merged.body === stored.body && merged.editedAt === stored.editedAt && !saveMedia && attachments === stored.attachments) return false;
    if (saveMedia) attachments = await preserveMissingMedia(attachments);
    const updated = await mutateRow(existing.key, latest => latest && ({ ...latest,
      message: { ...(latest.message || {}), ...merged, attachments },
      chatTitle: chatTitle(state.chats.find(c => c.id === chatId) || { type: 'group', title: chatId }),
      ...(!latest.deletedAt ? { source } : {}),
      mediaSaved: attachments.filter(a => a.spyBlob).length }));
    if (updated?.deletedAt) {
      bus.emit('spy');
    }
    trimRecords().catch(() => {});
    return true;
  }
  const mergedAttachments = (message.attachments || existing?.message?.attachments || []).map((attachment, i) => ({
    ...(existing?.message?.attachments?.[i] || {}), ...attachment,
    ...(existing?.message?.attachments?.[i]?.spyBlob ? {
      spyBlob: existing.message.attachments[i].spyBlob,
      spyMediaSavedAt: existing.message.attachments[i].spyMediaSavedAt
    } : {})
  }));
  const merged = existing?.message ? { ...existing.message, ...message, attachments: mergedAttachments } : message;
  // Сначала сохраняем метаданные, чтобы удаление, пришедшее во время загрузки
  // медиа, не обогнало снимок и не оставило в архиве только ID.
  const attachments = merged.attachments;
  const row = {
    ...(existing || {}), key: keyFor(chatId, message.id), account: accountId(), chatId, messageId: message.id,
    message: { ...merged, attachments }, chatTitle: chatTitle(state.chats.find(c => c.id === chatId) || { type: 'group', title: chatId }), deletedAt: null,
    archivedAt: existing?.archivedAt || new Date().toISOString(), source
  };
  const storedRow = await mutateRow(row.key, latest => ({ ...row, ...(latest?.deletedAt ? { deletedAt: latest.deletedAt, source: latest.source } : {}) }));
  const withMedia = saveMedia ? await preserveMissingMedia(attachments) : attachments;
  if (withMedia.some((a, i) => a.spyBlob !== attachments[i]?.spyBlob || a.spyMediaError)) {
    const saved = await mutateRow(row.key, latest => latest?.message && ({ ...latest,
      message: { ...latest.message, attachments: withMedia },
      mediaSaved: withMedia.filter(a => a.spyBlob).length }));
    if (saved) {
      bus.emit('spy');
    }
  }
  trimRecords().catch(() => {});
  return true;
}

async function preserveMissingMedia(attachments) {
  const missing = attachments.some(a => !a.spyBlob && !a.spyMediaError && a.storageKey && ['image', 'video', 'circle'].includes(a.kind));
  if (!missing) return attachments;
  const saved = await preserveMedia(attachments);
  return saved.map((item, i) => item.spyBlob || item.spyMediaError ? item : { ...item, ...attachments[i] });
}

async function trimRecords() {
  const d = await db();
  const tx = d.transaction(STORE, 'readonly');
  const rows = await request(tx, tx.objectStore(STORE).index('account').getAll(accountId()));
  const cached = rows.filter(row => !row.deletedAt).sort((a, b) => a.archivedAt.localeCompare(b.archivedAt));
  const overflow = cached.length - MAX_CACHED_RECORDS;
  if (overflow <= 0) return;
  const write = await db();
  const writeTx = write.transaction(STORE, 'readwrite');
  await Promise.all(cached.slice(0, overflow).map(row => request(writeTx, writeTx.objectStore(STORE).delete(row.key))));
}

export async function archiveDeleted(chatId, message, { deletedAt = new Date().toISOString(), source = 'event' } = {}) {
  if (!settings.spy || !chatId || !message?.id) return false;
  const d = await db();
  const tx = d.transaction(STORE, 'readonly');
  const store = tx.objectStore(STORE);
  const key = keyFor(chatId, message.id);
  const existing = await request(tx, store.get(key));
  const oldAttachments = existing?.message?.attachments || [];
  const incomingAttachments = message.attachments || [];
  const baseAttachments = incomingAttachments.length ? incomingAttachments : oldAttachments;
  const attachments = baseAttachments.map((item, i) => ({ ...oldAttachments[i], ...item,
    ...(oldAttachments[i]?.spyBlob ? { spyBlob: oldAttachments[i].spyBlob, spyMediaSavedAt: oldAttachments[i].spyMediaSavedAt } : {}) }));
  const snapshot = { ...(existing?.message || {}), ...message, attachments };
  const title = chatTitle(state.chats.find(c => c.id === chatId) || { type: 'group', title: chatId });
  await mutateRow(key, latest => ({
    ...(latest || {}), key, account: accountId(), chatId, messageId: message.id,
    message: { ...(latest?.message || {}), ...snapshot, attachments }, chatTitle: latest?.chatTitle || title,
    deletedAt: latest?.deletedAt || deletedAt,
    archivedAt: latest?.archivedAt || new Date().toISOString(),
    source: latest?.source || source,
    mediaSaved: attachments.filter(a => a.spyBlob).length
  }));
  bus.emit('spy');
  const savedAttachments = await preserveMissingMedia(attachments);
  if (savedAttachments.some((a, i) => a.spyBlob !== attachments[i]?.spyBlob || a.spyMediaError)) {
    const updated = await mutateRow(key, latest => latest?.deletedAt && ({
      ...latest,
      message: { ...(latest.message || {}), ...snapshot, attachments: savedAttachments },
      mediaSaved: savedAttachments.filter(a => a.spyBlob).length
    }));
    if (updated) {
      bus.emit('spy');
    }
  }
  trimRecords().catch(() => {});
  return true;
}

export async function archiveDeletedById(chatId, messageId, message = null, options = {}) {
  if (!settings.spy || !chatId || !messageId) return false;
  if (message?.id) return archiveDeleted(chatId, message, options);
  const key = keyFor(chatId, messageId);
  const title = chatTitle(state.chats.find(c => c.id === chatId) || { type: 'group', title: chatId });
  await mutateRow(key, existing => ({
    ...(existing || {}), key, account: accountId(), chatId, messageId,
    message: existing?.message || null, chatTitle: existing?.chatTitle || title,
    deletedAt: existing?.deletedAt || options.deletedAt || new Date().toISOString(),
    archivedAt: existing?.archivedAt || new Date().toISOString(),
    source: existing?.source || options.source || 'event', mediaSaved: existing?.mediaSaved || 0
  }));
  bus.emit('spy');
  return true;
}

export async function archiveClearedChat(chatId) {
  if (!settings.spy || !chatId) return 0;
  const d = await db();
  const readTx = d.transaction(STORE, 'readonly');
  const rows = await request(readTx, readTx.objectStore(STORE).index('account').getAll(accountId()));
  const targets = rows.filter(row => row.account === accountId() && row.chatId === chatId && !row.deletedAt);
  if (!targets.length) return 0;
  const deletedAt = new Date().toISOString();
  await Promise.all(targets.map(row => mutateRow(row.key, latest => latest && !latest.deletedAt
    ? { ...latest, deletedAt, source: 'chat-cleared' } : latest)));
  bus.emit('spy');
  return targets.length;
}

export async function listArchived(chatId = null) {
  const d = await db();
  const tx = d.transaction(STORE, 'readonly');
  const store = tx.objectStore(STORE);
  const rows = await request(tx, store.index('account').getAll(accountId()));
  return rows.filter(row => row.deletedAt && (!chatId || row.chatId === chatId)).sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
}

export async function archiveMissingFromSync(chatId, messages) {
  if (!settings.spy || !chatId || !Array.isArray(messages)) return 0;
  const seqs = messages.map(m => Number(m.seq) || 0).filter(Boolean);
  if (!seqs.length) return 0;
  const firstSeq = Math.min(...seqs), lastSeq = Math.max(...seqs);
  const present = new Set(messages.map(m => m.id));
  const d = await db();
  const tx = d.transaction(STORE, 'readonly');
  const rows = await request(tx, tx.objectStore(STORE).index('account').getAll(accountId()));
  const missing = rows.filter(row => row.account === accountId() && row.chatId === chatId && !row.deletedAt && row.message &&
    Number(row.message.seq) >= firstSeq && Number(row.message.seq) <= lastSeq && !present.has(row.messageId));
  for (const row of missing) {
    await archiveDeleted(chatId, row.message, { source: 'sync-missing' });
  }
  return missing.length;
}

export async function deleteArchived(key) {
  const d = await db();
  const tx = d.transaction(STORE, 'readwrite');
  await request(tx, tx.objectStore(STORE).delete(key));
  bus.emit('spy');
}

export async function clearArchived(chatId = null) {
  const d = await db();
  const readTx = d.transaction(STORE, 'readonly');
  const rows = await request(readTx, readTx.objectStore(STORE).index('account').getAll(accountId()));
  const targets = rows.filter(row => row.account === accountId() && (!chatId || row.chatId === chatId));
  const writeDb = await db();
  await new Promise((resolve, reject) => {
    const tx = writeDb.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    targets.forEach(row => store.delete(row.key));
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error || new Error('Не удалось очистить архив'));
    tx.onabort = () => reject(tx.error || new Error('Очистка архива отменена'));
  });
  bus.emit('spy');
}

export async function clearSpyCache(chatId = null) {
  const d = await db();
  const readTx = d.transaction(STORE, 'readonly');
  const rows = await request(readTx, readTx.objectStore(STORE).index('account').getAll(accountId()));
  const cached = rows.filter(row => row.account === accountId() && !row.deletedAt && (!chatId || row.chatId === chatId));
  if (!cached.length) return;
  const writeDb = await db();
  await new Promise((resolve, reject) => {
    const tx = writeDb.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    cached.forEach(row => store.delete(row.key));
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error || new Error('Не удалось очистить кэш'));
    tx.onabort = () => reject(tx.error || new Error('Очистка кэша отменена'));
  });
  bus.emit('spy');
}

export function spyMediaUrl(attachment) {
  return attachment?.spyBlob ? URL.createObjectURL(attachment.spyBlob) : Promise.reject(new Error(attachment?.spyMediaError || 'Локальной копии нет'));
}
