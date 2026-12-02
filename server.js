import http from 'node:http';
import net from 'node:net';
import tls from 'node:tls';
import { spawn } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { extname, join, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';

const TARGET = (process.env.TARGET || 'https://slimchat.me').replace(/\/+$/, '');
const MAIL_BASE = (process.env.MAIL_BASE || 'https://22.do').replace(/\/+$/, '');
const PORT = Number(process.env.SERVER_PORT || process.env.PORT || 17471);
const ROOT = resolve(process.env.PUBLIC_DIR || './public');
const MAIL_DOMAINS = ['colabeta.com', 'linshiyou.com', 'youxiang.dev', 'colaname.com', 'usdtbeta.com', 'tnbeta.com'];
const MAIL_RESERVED = new Set(['admin', 'root', 'fuck', 'webmaster', 'idiot', 'support', 'mail', 'postmaster', 'www', 'master', 'about', 'noreply']);
const POPULAR_MAIL = /(^|@)(gmail\.com|googlemail\.com|outlook\.com|hotmail\.com|live\.com|msn\.com|yahoo\.com|icloud\.com|proton\.me|protonmail\.com)$/i;
const MAIL_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
let curlUnavailable = false;
const FEATURES = ['anonop'];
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
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...CORS });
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

function curlRequest(method, path, body, token, accept) {
  return new Promise((resolve, reject) => {
    const args = [
      '-sS', '-L', '--max-time', '25',
      '-X', method,
      '-A', MAIL_UA,
      '-H', 'Origin: https://22.do',
      '-H', 'Referer: https://22.do/ru/inbox',
      '-H', 'Accept: ' + (accept || 'application/json, text/plain, */*'),
      '-w', '\n__HTTP_STATUS__:%{http_code}'
    ];
    if (body !== undefined) args.push('-H', 'Content-Type: application/json', '--data-binary', '@-');
    if (token) args.push('-H', 'Authorization: Bearer ' + token);
    args.push(MAIL_BASE + path);
    const child = spawn('curl', args, { windowsHide: true });
    let out = '', err = '';
    const fail = e => { child.kill(); reject(e); };
    child.on('error', fail);
    child.stdin.on('error', () => {});
    child.stdout.on('data', chunk => { if (out.length < 4_000_000) out += chunk; });
    child.stderr.on('data', chunk => { if (err.length < 20000) err += chunk; });
    child.on('close', code => {
      if (code !== 0) return reject(new Error(err.trim() || ('curl ' + code)));
      const marker = '\n__HTTP_STATUS__:';
      const i = out.lastIndexOf(marker);
      const status = i >= 0 ? Number(out.slice(i + marker.length).trim()) : 0;
      resolve({ status, text: i >= 0 ? out.slice(0, i) : out });
    });
    child.stdin.end(body === undefined ? undefined : JSON.stringify(body));
  });
}

function parseMailResponse(status, text) {
  let j = null;
  try { j = JSON.parse(text); } catch {}
  if (status < 200 || status >= 300) {
    if (status === 403) throw new Error('22.do временно блокирует запросы (Cloudflare 403). Установите curl, попробуйте позже или запустите прокси на домашнем IP.');
    if (status === 429) throw new Error('22.do ограничил частоту запросов (429). Подождите и повторите.');
    throw new Error(j?.msg || j?.message || ('22.do ' + (status || 'network')));
  }
  if (j && (j.status === false || (j.code && j.code !== 200))) throw new Error(j.msg || j.message || 'Ошибка 22.do');
  return j?.data || j || {};
}

async function mailPost(path, body, token) {
  if (!curlUnavailable) {
    try {
      const r = await curlRequest('POST', path, body, token);
      return parseMailResponse(r.status, r.text);
    } catch (err) {
      if (err.code === 'ENOENT') curlUnavailable = true;
      else throw new Error('22.do недоступен: ' + err.message);
    }
  }
  let r;
  try {
    r = await fetch(MAIL_BASE + path, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://22.do',
        Referer: 'https://22.do/ru/inbox',
        'User-Agent': MAIL_UA,
        ...(token ? { Authorization: 'Bearer ' + token } : {})
      },
      body: JSON.stringify(body)
    });
  } catch (err) {
    throw new Error('22.do недоступен: ' + err.message);
  }
  let text = '';
  try { text = await r.text(); } catch {}
  return parseMailResponse(r.status, text);
}

function randomLocal() {
  let value;
  do { value = 'tm' + randomBytes(9).toString('hex'); } while (MAIL_RESERVED.has(value));
  return value;
}

async function createMailbox() {
  let email = randomLocal() + '@' + MAIL_DOMAINS[randomBytes(1)[0] % MAIL_DOMAINS.length];
  const first = await mailPost('/action/mailbox/account', { email });
  email = first.email || email;
  let data = null;
  for (let i = 0; i < 8; i++) {
    const changed = await mailPost('/action/mailbox/change', { email });
    email = changed.email || email;
    if (POPULAR_MAIL.test(email)) { data = changed; break; }
  }
  if (!data) throw new Error('22.do не выдал почту gmail/outlook. Повторите попытку.');
  const uuid = randomBytes(16).toString('hex');
  const tokenData = await mailPost('/action/mailbox/applyToken', { email, uuid });
  if (!tokenData.token) throw new Error('22.do не вернул токен ящика');
  return { email, uuid, token: tokenData.token, expireTime: tokenData.expireTime || 0 };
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

async function mailGet(path) {
  if (!curlUnavailable) {
    try {
      const r = await curlRequest('GET', path, undefined, '', 'text/html,application/xhtml+xml,*/*;q=0.8');
      return r.status >= 200 && r.status < 300 ? r.text : '';
    } catch (err) {
      if (err.code === 'ENOENT') curlUnavailable = true;
      else return '';
    }
  }
  try {
    const r = await fetch(MAIL_BASE + path, {
      headers: {
        'User-Agent': MAIL_UA,
        Accept: 'text/html,application/xhtml+xml,*/*;q=0.8'
      }
    });
    return r.ok ? await r.text() : '';
  } catch {
    return '';
  }
}

async function messageCode(messageId) {
  const content = await mailGet('/ru/content/' + encodeURIComponent(messageId));
  if (!content) return '';
  const flat = mailHtml(content);
  const direct = extractCode(flat);
  if (direct) return direct;
  const source = content.replace(/\\\//g, '/');
  const match = source.match(/\/view\/([A-Za-z0-9_-]{8,})/) || source.match(/viewId\s*[:=]\s*['"]([A-Za-z0-9_-]{8,})['"]/);
  if (!match) return '';
  return extractCode(mailHtml(await mailGet('/view/' + encodeURIComponent(match[1]))));
}

async function readMailCode(body) {
  const email = String(body.email || '').slice(0, 320);
  const token = String(body.token || '').slice(0, 8192);
  const lastime = Number(body.lastime) || 0;
  if (!email || !token) throw new Error('Нет данных ящика');
  const list = await mailPost('/action/mailbox/message', { email, lastime }, token);
  const items = Array.isArray(list.data) ? list.data : Array.isArray(list) ? list : [];
  for (const msg of items) {
    let code = extractCode(msg.subject);
    if (!code && msg.messageId) code = await messageCode(msg.messageId);
    if (code) return { code, messageId: msg.messageId || '', subject: msg.subject || '', time: msg.time || 0 };
  }
  return { code: '', time: items.length ? Math.max(...items.map(m => Number(m.time) || 0)) : lastime };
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

  if (url.pathname === '/__health') {
    res.writeHead(200, { 'Content-Type': 'application/json', ...CORS });
    return res.end(JSON.stringify({ ok: true, port: PORT, target: TARGET, commit: await gitCommit(), features: FEATURES }));
  }

  if (url.pathname === '/api/x' && req.method === 'POST') {
    try {
      const outer = await readJson(req);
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
