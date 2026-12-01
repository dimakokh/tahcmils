import http from 'node:http';
import net from 'node:net';
import tls from 'node:tls';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';

const TARGET = (process.env.TARGET || 'https://slimchat.me').replace(/\/+$/, '');
const PORT = Number(process.env.SERVER_PORT || process.env.PORT || 17471);
const ROOT = resolve(process.env.PUBLIC_DIR || './public');

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization,Content-Type,X-Slim-Client,Range',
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

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

  if (url.pathname === '/__health') {
    res.writeHead(200, { 'Content-Type': 'application/json', ...CORS });
    return res.end(JSON.stringify({ ok: true, port: PORT, target: TARGET }));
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
