// Один Worker: статика из public/ + прокси /api/* -> https://slimchat.me/*
// CORS включён, поэтому фронтенд можно хостить и на другом домене (InfinityFree и т.п.),
// указав в «Настройки сервера (API)»:  https://<воркер>.workers.dev/api
const TARGET = 'https://slimchat.me';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization,Content-Type,X-Slim-Client,Range',
  'Access-Control-Expose-Headers': 'Content-Range,Accept-Ranges,Retry-After,Content-Length',
  'Access-Control-Max-Age': '86400'
};

export default {
  async fetch(req, env) {
    const u = new URL(req.url);
    if (!u.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });

    const headers = new Headers(req.headers);
    headers.delete('origin'); headers.delete('referer'); headers.delete('host');
    const r = await fetch(TARGET + u.pathname.slice(4) + u.search, {
      method: req.method,
      headers,
      body: ['GET', 'HEAD'].includes(req.method) ? undefined : req.body
    });
    const out = new Headers(r.headers);
    for (const [k, v] of Object.entries(CORS)) out.set(k, v);
    return new Response(r.body, { status: r.status, headers: out });
  }
};
