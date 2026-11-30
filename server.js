// Мини-сервер без зависимостей: статика + прокси /api/* -> https://slimchat.me/*
// (у SlimChat не включён CORS, поэтому браузер ходит через этот прокси)
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
const PORT = process.env.PORT || 3000;
const TARGET = 'slimchat.me';
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.ico': 'image/x-icon', '.json': 'application/json'
};

function proxy(req, res) {
  const headers = { ...req.headers, host: TARGET };
  delete headers.origin; delete headers.referer; delete headers['accept-encoding'];
  const up = https.request({
    hostname: TARGET, path: req.url.slice(4), method: req.method, headers
  }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
  up.on('error', () => { res.writeHead(502); res.end('{"error":"PROXY_FAILED","message":"Прокси не достучался до SlimChat"}'); });
  req.pipe(up);
}

http.createServer((req, res) => {
  if (req.url.startsWith('/api/')) return proxy(req, res);
  let p = decodeURIComponent(req.url.split('?')[0]);
  let file = path.normalize(path.join(ROOT, p));
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(ROOT, 'index.html'); // SPA-фолбэк
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
}).listen(PORT, () => console.log('TahcMils: http://localhost:' + PORT + '/web/chats'));
