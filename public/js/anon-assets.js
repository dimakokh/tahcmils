// Генерация аватара и баннера MilsAnon прямо в браузере (Canvas → PNG).
// Никаких серверных зависимостей: файл создаётся локально и загружается
// в SlimChat через multipart/form-data, поэтому аву видно со всех клиентов.
import { api } from './api.js?v=83';

const AVATAR_SIZE = 256;
const BANNER_W = 800;
const BANNER_H = 200;

// Быстрый детерминированный хэш (cyrb53). Одинаковый вход — одинаковый хэш.
function hash53(str) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  // Фиксированная длина: иначе slice() может вернуть пустую строку,
  // parseInt('') даёт NaN, и цвет превращается в #NaNNaNNaN.
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36).padStart(14, '0');
}

function effectiveTheme(theme) {
  if (theme === 'dark' || theme === 'light') return theme;
  try { return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'; }
  catch { return 'light'; }
}

function hexToHue(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return 240;
  const n = parseInt(m[1], 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (!d) return 0;
  let h;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  h *= 60;
  return h < 0 ? h + 360 : h;
}

function hslToHex(h, s, l) {
  if (![h, s, l].every(Number.isFinite)) { h = 240; s = 65; l = 50; }
  h = ((h % 360) + 360) % 360;
  s = Math.min(100, Math.max(0, s));
  l = Math.min(100, Math.max(0, l));
  const c = (1 - Math.abs(2 * l / 100 - 1)) * (s / 100);
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l / 100 - c / 2;
  let r = 0, g = 0, b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const hex = n => Math.round((n + m) * 255).toString(16).padStart(2, '0');
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}

// Цвет зависит от ника + темы + акцента и полностью детерминирован.
export function anonPalette(username, theme, accent) {
  const seed = hash53(`${username || 'MilsAnon'}|${effectiveTheme(theme)}|${accent || '#5b6cff'}`);
  const pick = (from, length, mod) => {
    const v = parseInt(seed.slice(from, from + length), 36);
    return (Number.isFinite(v) ? v : 0) % mod;
  };
  const base = hexToHue(accent) + (effectiveTheme(theme) === 'dark' ? 24 : 0);
  const hue = (base + pick(0, 6, 64) - 32 + 360) % 360;
  const sat = 58 + pick(6, 4, 18); // 58-76
  const light = effectiveTheme(theme) === 'dark'
    ? 38 + pick(10, 4, 10)  // 38-48
    : 44 + pick(10, 4, 10); // 44-54
  const bg = hslToHex(hue, sat, light);
  const ink = contrastInk(bg);
  return { hue, sat, light, bg, ink, hash: seed };
}

function contrastInk(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return '#ffffff';
  const n = parseInt(m[1], 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return (r * 299 + g * 587 + b * 114) / 1000 >= 150 ? '#111318' : '#ffffff';
}

// Ожидаемый хэш ассетов: ник + тема + акцент.
export function anonAssetHash(username, theme, accent) {
  return hash53(`asset|${username || 'MilsAnon'}|${effectiveTheme(theme)}|${accent || '#5b6cff'}`);
}

function drawGhost(ctx, cx, cy, size, fill) {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.arc(cx, cy - size * 0.08, size * 0.34, Math.PI, 0);
  ctx.lineTo(cx + size * 0.34, cy + size * 0.32);
  const waves = 4;
  for (let i = 1; i <= waves; i++) {
    const x = cx + size * 0.34 - (i / waves) * size * 0.68;
    const y = cy + size * 0.32 + (i % 2 === 0 ? size * 0.07 : -size * 0.07);
    ctx.lineTo(x, y);
  }
  ctx.lineTo(cx - size * 0.34, cy + size * 0.32);
  ctx.closePath();
  ctx.fill();
  // глаза
  ctx.fillStyle = fill === '#ffffff' ? '#111318' : '#ffffff';
  ctx.beginPath();
  ctx.arc(cx - size * 0.12, cy - size * 0.16, size * 0.055, 0, Math.PI * 2);
  ctx.arc(cx + size * 0.12, cy - size * 0.16, size * 0.055, 0, Math.PI * 2);
  ctx.fill();
}

function canvasBlob(canvas) {
  return new Promise((resolve, reject) => {
    try { canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('PNG не создан')), 'image/png'); }
    catch (e) { reject(e); }
  });
}

export async function makeAvatarBlob(username, theme, accent) {
  const p = anonPalette(username, theme, accent);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = AVATAR_SIZE;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = p.bg;
  ctx.fillRect(0, 0, AVATAR_SIZE, AVATAR_SIZE);
  // лёгкий объём
  const g = ctx.createRadialGradient(AVATAR_SIZE * 0.3, AVATAR_SIZE * 0.2, 0, AVATAR_SIZE * 0.5, AVATAR_SIZE * 0.5, AVATAR_SIZE * 0.8);
  g.addColorStop(0, 'rgba(255,255,255,0.18)');
  g.addColorStop(1, 'rgba(0,0,0,0.12)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, AVATAR_SIZE, AVATAR_SIZE);
  drawGhost(ctx, AVATAR_SIZE / 2, AVATAR_SIZE / 2, AVATAR_SIZE * 0.68, p.ink);
  return canvasBlob(canvas);
}

export async function makeBannerBlob(username, theme, accent) {
  const p = anonPalette(username, theme, accent);
  const canvas = document.createElement('canvas');
  canvas.width = BANNER_W;
  canvas.height = BANNER_H;
  const ctx = canvas.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, BANNER_W, BANNER_H);
  g.addColorStop(0, p.bg);
  g.addColorStop(1, hslToHex(p.hue, p.sat, Math.max(18, p.light - 16)));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, BANNER_W, BANNER_H);
  // мягкие блики
  const glow = ctx.createRadialGradient(BANNER_W * 0.22, BANNER_H * 0.15, 0, BANNER_W * 0.22, BANNER_H * 0.15, BANNER_H);
  glow.addColorStop(0, 'rgba(255,255,255,0.25)');
  glow.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, BANNER_W, BANNER_H);
  // призрак слева
  drawGhost(ctx, BANNER_H * 0.55, BANNER_H / 2, BANNER_H * 0.62, p.ink);
  // название
  ctx.fillStyle = p.ink;
  ctx.font = '800 52px system-ui, -apple-system, Segoe UI, Roboto, Arial, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(0,0,0,0.22)';
  ctx.shadowBlur = 8;
  ctx.fillText('TahcMils', BANNER_H * 0.95, BANNER_H / 2);
  return canvasBlob(canvas);
}

function storageKey(userId) {
  return 'tm_anon_assets_' + (userId || 'me');
}

export function storedAnonAssets(userId) {
  try { return JSON.parse(localStorage.getItem(storageKey(userId)) || 'null'); }
  catch { return null; }
}

function storeAnonAssets(userId, value) {
  try { localStorage.setItem(storageKey(userId), JSON.stringify(value)); } catch {}
}

function uploadAsset(field, blob, filename) {
  const fd = new FormData();
  fd.append('file', blob, filename);
  return api('POST', '/profile/' + field, fd);
}

const uploadedUser = res => res?.user || res || null;

// Убедиться, что у анона есть MilsAnon-аватар и баннер под текущую тему.
// Если хэш (ник+тема+акцент) совпадает с сохранённым — ничего не делаем.
export async function ensureAnonAssets(user, theme, accent, { force = false } = {}) {
  if (!user?.id) return null;
  const hash = anonAssetHash(user.username, theme, accent);
  const saved = storedAnonAssets(user.id);
  if (!force && saved?.hash === hash) return { unchanged: true, hash };

  const [avatarBlob, bannerBlob] = await Promise.all([
    makeAvatarBlob(user.username, theme, accent),
    makeBannerBlob(user.username, theme, accent)
  ]);

  kkLog('assets', 'uploading', hash);
  // Загружаем по очереди: ответ на второй файл уже содержит оба URL.
  const avatarUser = uploadedUser(await uploadAsset('avatar', avatarBlob, `avatar_${hash}.png`));
  const bannerUser = uploadedUser(await uploadAsset('banner', bannerBlob, `banner_${hash}.png`));

  const merged = { ...(avatarUser || {}), ...(bannerUser || {}) };
  storeAnonAssets(user.id, {
    hash,
    theme: effectiveTheme(theme),
    accent,
    avatarUrl: merged.avatarUrl || null,
    bannerUrl: merged.bannerUrl || null,
    at: Date.now()
  });

  return { hash, user: merged };
}

function kkLog(...parts) {
  try { console.log('%c[anon-assets]', 'color:#0ea5e9;font-weight:600', ...parts); } catch {}
}
