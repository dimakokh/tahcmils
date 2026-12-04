import { createCanvas } from 'canvas';
import { createHash } from 'node:crypto';
import { writeFile, readFile, mkdir, access } from 'node:fs/promises';
import { join } from 'node:path';
import { constants } from 'node:fs';
import fetch from 'node-fetch';
import FormData from 'form-data';

const ASSET_DIR = join(process.cwd(), 'generated-assets');
const AVATAR_SIZE = 256;
const BANNER_SIZE = { width: 800, height: 200 };

// HSV to RGB helper
function hsvToRgb(h, s, v) {
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  let r = 0, g = 0, b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return {
    r: Math.round((r + m) * 255),
    g: Math.round((g + m) * 255),
    b: Math.round((b + m) * 255)
  };
}

// Generate deterministic color from username + theme
function getAnonColor(username, theme = 'light', accent = '#5b6cff') {
  const hash = createHash('md5').update(username + '|' + theme + '|' + accent).digest('hex');
  const hue = parseInt(hash.slice(0, 8), 16) % 360;
  const sat = 58 + (parseInt(hash.slice(8, 12), 16) % 18); // 58-76
  const light = 42 + (parseInt(hash.slice(12, 16), 16) % 12); // 42-54
  return hsvToRgb(hue, sat / 100, light / 100);
}

// Get contrast color (white or dark) for ghost icon
function getInkColor(rgb) {
  const yiq = (rgb.r * 299 + rgb.g * 587 + rgb.b * 114) / 1000;
  return yiq >= 150 ? { r: 17, g: 19, b: 24 } : { r: 255, g: 255, b: 255 };
}

// Draw ghost icon on canvas
function drawGhost(ctx, cx, cy, size, color) {
  ctx.fillStyle = `rgb(${color.r}, ${color.g}, ${color.b})`;
  ctx.beginPath();
  // Head
  ctx.arc(cx, cy - size * 0.08, size * 0.35, Math.PI, 0);
  // Body
  ctx.lineTo(cx + size * 0.35, cy + size * 0.35);
  // Bottom wavy
  const waves = 3;
  for (let i = 0; i <= waves; i++) {
    const x = cx + size * 0.35 - (i / waves) * size * 0.7;
    const y = cy + size * 0.35 + (i % 2 === 0 ? size * 0.08 : -size * 0.08);
    ctx.lineTo(x, y);
  }
  ctx.lineTo(cx - size * 0.35, cy + size * 0.35);
  ctx.closePath();
  ctx.fill();
  // Eyes
  ctx.fillStyle = '#111318';
  const eyeY = cy - size * 0.18;
  ctx.beginPath();
  ctx.arc(cx - size * 0.12, eyeY, size * 0.05, 0, Math.PI * 2);
  ctx.arc(cx + size * 0.12, eyeY, size * 0.05, 0, Math.PI * 2);
  ctx.fill();
}

// Generate avatar PNG buffer
export async function generateAvatar(username, theme = 'light', accent = '#5b6cff') {
  const canvas = createCanvas(AVATAR_SIZE, AVATAR_SIZE);
  const ctx = canvas.getContext('2d');
  
  const bgColor = getAnonColor(username, theme, accent);
  const inkColor = getInkColor(bgColor);
  
  // Background
  ctx.fillStyle = `rgb(${bgColor.r}, ${bgColor.g}, ${bgColor.b})`;
  ctx.fillRect(0, 0, AVATAR_SIZE, AVATAR_SIZE);
  
  // Ghost
  drawGhost(ctx, AVATAR_SIZE / 2, AVATAR_SIZE / 2, AVATAR_SIZE * 0.7, inkColor);
  
  return canvas.toBuffer('image/png');
}

// Generate banner PNG buffer
export async function generateBanner(username, theme = 'light', accent = '#5b6cff') {
  const { width, height } = BANNER_SIZE;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');
  
  const bgColor = getAnonColor(username, theme, accent);
  const inkColor = getInkColor(bgColor);
  
  // Gradient background
  const gradient = ctx.createLinearGradient(0, 0, width, height);
  gradient.addColorStop(0, `rgb(${bgColor.r}, ${bgColor.g}, ${bgColor.b})`);
  gradient.addColorStop(1, `rgb(${Math.max(0, bgColor.r - 40)}, ${Math.max(0, bgColor.g - 40)}, ${Math.max(0, bgColor.b - 40)})`);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);
  
  // Subtle pattern overlay
  ctx.fillStyle = 'rgba(255,255,255,0.03)';
  for (let x = 0; x < width; x += 40) {
    for (let y = 0; y < height; y += 40) {
      ctx.fillRect(x, y, 20, 20);
    }
  }
  
  // Ghost mark (left)
  const ghostSize = height * 0.6;
  drawGhost(ctx, height * 0.5, height / 2, ghostSize, { 
    r: Math.min(255, inkColor.r + 40), 
    g: Math.min(255, inkColor.g + 40), 
    b: Math.min(255, inkColor.b + 40) 
  });
  
  // "TahcMils" text (right)
  ctx.fillStyle = `rgb(${inkColor.r}, ${inkColor.g}, ${inkColor.b})`;
  ctx.font = 'bold 48px Arial, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('TahcMils', height * 1.1, height / 2);
  
  return canvas.toBuffer('image/png');
}

// Compute hash of buffer
function bufferHash(buf) {
  return createHash('sha256').update(buf).digest('hex').slice(0, 16);
}

// Save asset to disk cache
async function saveAsset(username, type, buf, hash) {
  await mkdir(ASSET_DIR, { recursive: true });
  const filename = `${username}_${type}_${hash}.png`;
  const filepath = join(ASSET_DIR, filename);
  await writeFile(filepath, buf);
  return filepath;
}

// Load asset from disk cache
async function loadAsset(username, type, hash) {
  const filename = `${username}_${type}_${hash}.png`;
  const filepath = join(ASSET_DIR, filename);
  try {
    await access(filepath, constants.F_OK);
    return await readFile(filepath);
  } catch {
    return null;
  }
}

// Get or generate asset (with cache)
export async function getOrGenerateAsset(username, type, theme, accent) {
  // Generate to get hash
  const buf = type === 'avatar' 
    ? await generateAvatar(username, theme, accent)
    : await generateBanner(username, theme, accent);
  const hash = bufferHash(buf);
  
  // Try load from cache
  const cached = await loadAsset(username, type, hash);
  if (cached) return { buf: cached, hash, filepath: join(ASSET_DIR, `${username}_${type}_${hash}.png`) };
  
  // Save and return
  const filepath = await saveAsset(username, type, buf, hash);
  return { buf, hash, filepath };
}

// Upload asset to SlimChat via multipart/form-data
export async function uploadAsset(accessToken, type, buf, filename) {
  const form = new FormData();
  form.append('file', buf, { filename, contentType: 'image/png' });
  
  const endpoint = type === 'avatar' ? '/profile/avatar' : '/profile/banner';
  const target = (process.env.TARGET || 'https://slimchat.me').replace(/\/+$/, '');
  
  const res = await fetch(`${target}/api${endpoint}`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${accessToken}`,
      ...form.getHeaders()
    },
    body: form
  });
  
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Upload ${type} failed: ${res.status} ${text}`);
  }
  
  return res.json();
}

// Generate and upload both avatar and banner for new MilsAnon
export async function setupAnonAssets(accessToken, username, theme = 'light', accent = '#5b6cff') {
  const [avatarResult, bannerResult] = await Promise.all([
    getOrGenerateAsset(username, 'avatar', theme, accent),
    getOrGenerateAsset(username, 'banner', theme, accent)
  ]);
  
  await Promise.all([
    uploadAsset(accessToken, 'avatar', avatarResult.buf, `avatar_${avatarResult.hash}.png`),
    uploadAsset(accessToken, 'banner', bannerResult.buf, `banner_${bannerResult.hash}.png`)
  ]);
  
  return {
    avatarHash: avatarResult.hash,
    bannerHash: bannerResult.hash
  };
}

// Regenerate assets when theme/accent changes
export async function regenerateAnonAssets(accessToken, username, oldTheme, newTheme, oldAccent, newAccent) {
  if (oldTheme === newTheme && oldAccent === newAccent) return null;
  
  const [avatarResult, bannerResult] = await Promise.all([
    getOrGenerateAsset(username, 'avatar', newTheme, newAccent),
    getOrGenerateAsset(username, 'banner', newTheme, newAccent)
  ]);
  
  await Promise.all([
    uploadAsset(accessToken, 'avatar', avatarResult.buf, `avatar_${avatarResult.hash}.png`),
    uploadAsset(accessToken, 'banner', bannerResult.buf, `banner_${bannerResult.hash}.png`)
  ]);
  
  return {
    avatarHash: avatarResult.hash,
    bannerHash: bannerResult.hash
  };
}