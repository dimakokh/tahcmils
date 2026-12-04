import http from 'node:http';
import net from 'node:net';
import tls from 'node:tls';
import { spawn } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { extname, join, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import { setupAnonAssets, regenerateAnonAssets } from './server-assets.js';

const TARGET = (process.env.TARGET || 'https://slimchat.me').replace(/\/+$/, '');
const MAIL_BASE = (process.env.MAIL_BASE || 'https://api.mail.tm').replace(/\/+$/, '');
const MAIL_RELAY = (process.env.MAIL_RELAY || '').replace(/\/+$/, '');
const MAIL_API = MAIL_RELAY || MAIL_BASE;
const PORT = Number(process.env.SERVER_PORT || process.env.PORT || 17471);
const ROOT = resolve(process.env.PUBLIC_DIR || './public');
const FEATURES = ['anonop', 'mailtm', 'mailread2'];
const ANON_CREATE = new Set(['c', 'new', 'mk', 'm1', 'create', 'mailbox', 'inbox']);
const ANON_READ = new Set(['r', 'read', 'rd', 'r1', 'code', 'otp']);

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization,Content-Type,X-Slim-Client,Range,X-Anon-Op',
  'Access-Control-Expose-Headers': 'Content-Range,Accept-Ranges,Retry-After,Content-Length',
  'Access-Control-Max-Age': '86400',
};

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.wasm': 'application/wasm',
  '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
};

const HOP_BY_HOP = new Set([
  'host', 'origin', 'referer', 'connection', 'keep-alive',
  'transfer-encoding', 'upgrade', 'proxy-connection', 'te', 'trailer',
]);

function sendText(res, status, text, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', ...headers });
  res.end(text);
}

function sendJson(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...CORS });
  res.end(JSON.stringify(value));
}

async function readJson(req) {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (Buffer.byteLength(raw) > 65536) throw new Error('Слишком большой запрос');
  }
  if (!raw) return {};
  const value = JSON.parse(raw);
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

let mailDomainsCache = { list: [], at: 0 };
let curlBroken = false;

function curlMail(method, path, body, token) {
  return new Promise((resolve, reject) => {
    const args = [
      '-sS', '--max-time', '30',
      '-X', method,
      '-H', 'Accept: application/json',
      '-H', 'Content-Type: application/json',
    ];
    if (token) args.push('-H', 'Authorization: Bearer ' + token);
    if (method !== 'GET' && method !== 'HEAD') args.push('--data-binary', '@-');
    args.push('-w', '\n__STATUS__:%{http_code}', MAIL_API + path);
    const child = spawn('curl', args, { windowsHide: true });
    let out = '', err = '';
    const fail = (e) => { child.kill(); reject(e); };
    child.on('error', fail);
    child.stdin.on('error', () => {});
    child.stdout.on('data', (chunk) => { if (out.length < 4000000) out += chunk; });
    child.stderr.on('data', (chunk) => { if (err.length < 20000) err += chunk; });
    child.on('close', (code) => {
      if (code !== 0) return reject(new Error(err.trim() || ('curl ' + code)));
      const marker = '\n__STATUS__:';
      const i = out.lastIndexOf(marker);
      const status = i >= 0 ? Number(out.slice(i + marker.length).trim()) : 0;
      resolve({ status, text: i >= 0 ? out.slice(0, i) : out });
    });
    child.stdin.end(body === undefined ? undefined : JSON.stringify(body));
  });
}

async function mailRequest(method, path, body, token) {
  const init = {
    method,
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    body: method === 'GET' || method === 'HEAD' ? undefined : JSON.stringify(body || {}),
  };
  try {
    const r = await fetch(MAIL_API + path, init);
    const text = await r.text().catch(() => '');
    if (r.status !== 502 && r.status !== 504) return { status: r.status, text };
  } catch {}
  if (!curlBroken) {
    try {
      return await curlMail(method, path, body, token);
    } catch (err) {
      if (err.code === 'ENOENT') curlBroken = true;
      else throw new Error('Почтовый сервис недоступен: ' + (err.message || err));
    }
  }
  throw new Error('Почтовый сервис недоступен: нет ответа');
}

function mailJson(r) {
  try { return JSON.parse(r.text); } catch { return null; }
}

function mailFailure(r, action) {
  if (r.status === 429) return new Error('Почтовый сервис ограничил частоту запросов. Подождите минуту и повторите.');
  if (r.status === 502 || r.status === 504) return new Error('Почтовый сервис временно недоступен (' + r.status + '). Попробуйте ещё раз.');
  const data = mailJson(r);
  const detail = data && (data.message || data.detail || data.msg);
  return new Error(detail || (action + ': ' + (r.status || 'сеть')));
}

async function mailDomains() {
  if (mailDomainsCache.list.length && Date.now() - mailDomainsCache.at < 3600000) return mailDomainsCache.list;
  const r = await mailRequest('GET', '/domains');
  if (!r.status || r.status < 200 || r.status >= 300) throw mailFailure(r, 'Не удалось получить домены');
  const data = mailJson(r) || {};
  const raw = Array.isArray(data) ? data : (Array.isArray(data['hydra:member']) ? data['hydra:member'] : []);
  const list = raw.map((d) => d.domain).filter(Boolean);
  if (!list.length) throw new Error('Почтовый сервис не вернул ни одного домена');
  mailDomainsCache = { list, at: Date.now() };
  return list;
}

async function createMailbox() {
  const domains = await mailDomains();
  const domain = domains[randomBytes(1)[0] % domains.length];
  const email = 'mils' + randomBytes(5).toString('hex') + '@' + domain;
  const password = randomBytes(16).toString('hex');
  const created = await mailRequest('POST', '/accounts', { address: email, password });
  if (!created.status || created.status < 200 || created.status >= 300) throw mailFailure(created, 'Не удалось создать ящик');
  const account = mailJson(created) || {};
  const auth = await mailRequest('POST', '/token', { address: email, password });
  if (!auth.status || auth.status < 200 || auth.status >= 300) throw mailFailure(auth, 'Не удалось получить токен ящика');
  const tokenData = mailJson(auth) || {};
  if (!tokenData.token) throw new Error('Почтовый сервис не вернул токен ящика');
  return { email, uuid: account.id || tokenData.id || '', token: tokenData.token, expireTime: 0 };
}

function extractCode(text) {
  const source = String(text || '');
  const near = source.match(/(?:код|code|otp|verification)[^\d]{0,48}\b(\d{6})\b/i) || source.match(/\b(\d{6})\b[^\d]{0,24}(?:код|code)/i);
  if (near) return near[1];
  const found = source.match(/\b\d{6}\b/g);
  return found ? found[found.length - 1] : '';
}

function mailHtml(text) {
  return String(text || '')
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&');
}

async function messageText(id, token, fallback) {
  const r = await mailRequest('GET', '/messages/' + encodeURIComponent(id), undefined, token);
  if (!r.status || r.status < 200 || r.status >= 300) return fallback;
  const data = mailJson(r) || {};
  const parts = [data.text || '', mailHtml(data.html || ''), data.intro || ''].filter(Boolean);
  return parts.join('\n') || fallback;
}

async function readMailCode(body) {
  const token = String(body.token || '').slice(0, 8192);
  const lastime = Number(body.lastime) || 0;
  if (!token) throw new Error('Нет данных ящика');
  const r = await mailRequest('GET', '/messages?page=1', undefined, token);
  if (r.status === 401) throw new Error('Сессия ящика истекла, создайте ящик заново');
  if (!r.status || r.status < 200 || r.status >= 300) throw mailFailure(r, 'Не удалось получить письма');
  const data = mailJson(r) || {};
  // mail.tm answers a plain JSON array for Accept: application/json and a
  // Hydra collection for other Accept values. Support both shapes.
  const items = Array.isArray(data) ? data : (Array.isArray(data['hydra:member']) ? data['hydra:member'] : []);
  let fresh = 0;
  for (const msg of items) {
    const time = Date.parse(msg.createdAt) || 0;
    if (lastime && time && time <= lastime) continue;
    const id = String(msg.id || '');
    if (!id) continue;
    fresh++;
    const subject = String(msg.subject || '');
    const intro = String(msg.intro || '');
    // The list already carries subject/intro. Extract there first so a normal
    // read costs one mail.tm request instead of one per message.
    let code = extractCode(subject) || extractCode(intro);
    if (!code) {
      const text = await messageText(id, token, intro);
      code = extractCode(text);
    }
    if (code) return { code, messageId: id, subject, time };
  }
  return { code: '', time: lastime, count: items.length, fresh };
}

async function proxy(req, res, url) {
  const targetUrl = TARGET + url.pathname.slice(4) + url.search;

  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (HOP_BY_HOP.has(key) || value === undefined) continue;
    if (Array.isArray(value)) value.forEach((v) => headers.append(key, v));
    else headers.set(key, value);
  }

  const hasBody = !['GET', 'HEAD'].includes(req.method);

  let upstream;
  try {
    upstream = await fetch(targetUrl, {
      method: req.method,
      headers,
      body: hasBody ? Readable.toWeb(req) : undefined,
      duplex: hasBody ? 'half' : undefined,
      redirect: 'manual',
    });
  } catch (err) {
    return sendText(res, 502, `Bad gateway: ${err.message}`);
  }

  const outHeaders = {};
  upstream.headers.forEach((value, key) => {
    if (['content-encoding', 'content-length', 'transfer-encoding', 'connection'].includes(key)) return;
    outHeaders[key] = value;
  });
  Object.assign(outHeaders, CORS);

  res.writeHead(upstream.status, outHeaders);
  if (!upstream.body) return res.end();
  Readable.fromWeb(upstream.body).pipe(res);
}

async function serveStatic(req, res, url) {
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    return sendText(res, 400, 'Bad request');
  }

  let filePath = resolve(join(ROOT, pathname));
  if (filePath !== ROOT && !filePath.startsWith(ROOT + sep)) {
    return sendText(res, 403, 'Forbidden');
  }

  let info = await stat(filePath).catch(() => null);
  if (info?.isDirectory()) {
    filePath = join(filePath, 'index.html');
    info = await stat(filePath).catch(() => null);
  }

  if (!info?.isFile()) {
    const fallback = join(ROOT, 'index.html');
    const fallbackInfo = await stat(fallback).catch(() => null);
    if (!fallbackInfo?.isFile()) return sendText(res, 404, 'Not found');
    filePath = fallback;
    info = fallbackInfo;
  }

  const type = MIME[extname(filePath).toLowerCase()] || 'application/octet-stream';
  const baseHeaders = {
    'Content-Type': type,
    'Cache-Control': filePath.endsWith('index.html') ? 'no-cache' : 'public, max-age=3600',
    'Accept-Ranges': 'bytes',
  };

  const range = req.headers.range;
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (match) {
      const start = match[1] ? Number(match[1]) : 0;
      let end = match[2] ? Number(match[2]) : info.size - 1;
      if (start >= info.size) {
        res.writeHead(416, { 'Content-Range': `bytes */${info.size}` });
        return res.end();
      }
      end = Math.min(end, info.size - 1);
      res.writeHead(206, {
        ...baseHeaders,
        'Content-Length': end - start + 1,
        'Content-Range': `bytes ${start}-${end}/${info.size}`,
      });
      if (req.method === 'HEAD') return res.end();
      return createReadStream(filePath, { start, end }).pipe(res);
    }
  }

  res.writeHead(200, { ...baseHeaders, 'Content-Length': info.size });
  if (req.method === 'HEAD') return res.end();
  createReadStream(filePath).pipe(res);
}

async function gitCommitFromRepo() {
  try {
    const dir = resolve(process.env.GIT_DIR || '.git');
    const head = (await readFile(join(dir, 'HEAD'), 'utf8')).trim();
    if (head.startsWith('ref: ')) {
      const ref = head.slice(5).trim();
      const direct = await readFile(join(dir, ref), 'utf8').catch(() => '');
      if (direct.trim()) return direct.trim().slice(0, 7);
      const packed = await readFile(join(dir, 'packed-refs'), 'utf8').catch(() => '');
      const hit = packed.split('\n').find((line) => line.trim().endsWith(' ' + ref));
      if (hit) return hit.trim().split(/\s+/)[0].slice(0, 7);
      return null;
    }
    return head.slice(0, 7) || null;
  } catch {
    return null;
  }
}

async function buildFile() {
  try {
    const raw = (await readFile(resolve(process.env.BUILD_FILE || '.build'), 'utf8')).trim();
    return raw.slice(0, 40) || null;
  } catch {
    return null;
  }
}

async function gitCommit() {
  return (await gitCommitFromRepo()) || (await buildFile());
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

  if (url.pathname === '/__mailtest') {
    const out = { mail: MAIL_API, relay: MAIL_RELAY || 'none' };
    const t0 = Date.now();
    try {
      const r = await curlMail('GET', '/domains');
      out.curl = { status: r.status, ms: Date.now() - t0, body: r.text.slice(0, 120) };
    } catch (err) {
      out.curl = { error: String(err.message || err) };
    }
    const t1 = Date.now();
    try {
      const r = await fetch(MAIL_API + '/domains', { headers: { Accept: 'application/json' } });
      out.fetch = { status: r.status, ms: Date.now() - t1, body: (await r.text()).slice(0, 120) };
    } catch (err) {
      out.fetch = { error: String(err.message || err) };
    }
    res.writeHead(200, { 'Content-Type': 'application/json', ...CORS });
    return res.end(JSON.stringify(out));
  }

  if (url.pathname === '/__health') {
    res.writeHead(200, { 'Content-Type': 'application/json', ...CORS });
    return res.end(JSON.stringify({ ok: true, port: PORT, target: TARGET, commit: await gitCommit(), features: FEATURES, mail: { relay: MAIL_RELAY || 'none', base: MAIL_BASE } }));
  }

  if (url.pathname === '/api/x' && (req.method === 'POST' || req.method === 'GET')) {
    try {
      let outer = {};
      if (req.method === 'GET') {
        const c = url.searchParams.get('c') || '';
        if (c) outer = { c };
      } else {
        outer = await readJson(req);
      }
      let op = '';
      let payload = {};
      if (typeof outer.c === 'string' && outer.c) {
        try {
          const inner = JSON.parse(Buffer.from(outer.c, 'base64').toString('utf8'));
          op = String(inner?.op || '').trim().toLowerCase();
          payload = inner?.body && typeof inner.body === 'object' ? inner.body : {};
        } catch {}
      }
      if (ANON_CREATE.has(op)) return sendJson(res, 200, await createMailbox());
      if (ANON_READ.has(op)) return sendJson(res, 200, await readMailCode(payload));
      return sendText(res, 404, 'Not found', CORS);
    } catch (err) {
      return sendJson(res, 502, { error: err.message || 'Anon proxy error' });
    }
  }

  const anonHeader = String(req.headers['x-anon-op'] || '').trim().toLowerCase();
  if (url.pathname.startsWith('/api/') && (anonHeader || url.searchParams.has('anonop'))) {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, CORS);
      return res.end();
    }
    try {
      const op = anonHeader || (url.searchParams.get('anonop') || '').trim().toLowerCase();
      const body = req.method === 'POST' ? await readJson(req) : {};
      if (req.method === 'POST' && ANON_CREATE.has(op)) return sendJson(res, 200, await createMailbox());
      if (req.method === 'POST' && ANON_READ.has(op)) return sendJson(res, 200, await readMailCode(body));
      if (op === 'setup-assets' && req.method === 'POST') {
        const { accessToken, username, theme, accent } = body;
        if (!accessToken || !username) return sendJson(res, 400, { error: 'accessToken and username required' });
        const result = await setupAnonAssets(accessToken, username, theme || 'light', accent || '#5b6cff');
        return sendJson(res, 200, result);
      }
      if (op === 'regenerate-assets' && req.method === 'POST') {
        const { accessToken, username, oldTheme, newTheme, oldAccent, newAccent } = body;
        if (!accessToken || !username) return sendJson(res, 400, { error: 'accessToken and username required' });
        const result = await regenerateAnonAssets(accessToken, username, oldTheme, newTheme, oldAccent, newAccent);
        return sendJson(res, 200, result || { unchanged: true });
      }
      return sendText(res, 404, 'Not found', CORS);
    } catch (err) {
      return sendJson(res, 502, { error: err.message || 'Anon proxy error' });
    }
  }

  if (url.pathname === '/api/anon' || url.pathname.startsWith('/api/anon/')) {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, CORS);
      return res.end();
    }
    try {
      const action = url.pathname === '/api/anon'
        ? (url.searchParams.get('op') || '')
        : url.pathname.slice('/api/anon/'.length).replace(/\/+$/, '');
      const body = req.method === 'POST' ? await readJson(req) : {};
      if ((action === 'mk' || action === 'inbox' || action === 'mailbox') && req.method === 'POST') return sendJson(res, 200, await createMailbox());
      if ((action === 'rd' || action === 'otp' || action === 'code') && req.method === 'POST') return sendJson(res, 200, await readMailCode(body));
      return sendText(res, 404, 'Not found', CORS);
    } catch (err) {
      return sendJson(res, 502, { error: err.message || 'Anon proxy error' });
    }
  }

  try {
    if (!url.pathname.startsWith('/api/')) {
      return await serveStatic(req, res, url);
    }
    if (req.method === 'OPTIONS') {
      res.writeHead(204, CORS);
      return res.end();
    }
    await proxy(req, res, url);
  } catch (err) {
    if (!res.headersSent) sendText(res, 500, `Internal error: ${err.message}`);
    else res.destroy();
  }
});

server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

  if (!url.pathname.startsWith('/api/')) {
    socket.destroy();
    return;
  }

  const target = new URL(TARGET);
  const useTls = target.protocol === 'https:';
  const port = Number(target.port || (useTls ? 443 : 80));

  const upstream = useTls
    ? tls.connect({ host: target.hostname, port, servername: target.hostname })
    : net.connect({ host: target.hostname, port });

  const onReady = () => {
    const path = url.pathname.slice(4) + url.search;

    let raw = `GET ${path} HTTP/1.1\r\n`;
    for (const [key, value] of Object.entries(req.headers)) {
      if (['origin', 'referer', 'host'].includes(key)) continue;
      if (Array.isArray(value)) value.forEach((v) => { raw += `${key}: ${v}\r\n`; });
      else raw += `${key}: ${value}\r\n`;
    }
    raw += `Host: ${target.host}\r\n\r\n`;

    upstream.write(raw);
    if (head?.length) upstream.write(head);

    upstream.pipe(socket);
    socket.pipe(upstream);
  };

  upstream.once(useTls ? 'secureConnect' : 'connect', onReady);
  upstream.on('error', () => socket.destroy());
  socket.on('error', () => upstream.destroy());
  socket.on('close', () => upstream.destroy());
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`milschat-server слушает http://localhost:${PORT}`);
  console.log(`  статика: ${ROOT}`);
  console.log(`  /api/*  -> ${TARGET}`);
});
