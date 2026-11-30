// Cloudflare Worker — бесплатный CORS-прокси для SlimChat (JS, без PHP и без своего сервера).
// Деплой: dash.cloudflare.com → Workers & Pages → Create Worker → вставить этот код → Deploy.
// Адрес воркера (https://имя.аккаунт.workers.dev) вписать в «Настройки сервера (API)» на экране входа.
const TARGET = 'https://slimchat.me';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization,Content-Type,X-Slim-Client,Range',
  'Access-Control-Expose-Headers': 'Content-Range,Accept-Ranges,Retry-After,Content-Length',
  'Access-Control-Max-Age': '86400'
};

export default {
  async fetch(req) {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    const u = new URL(req.url);
    const headers = new Headers(req.headers);
    headers.delete('origin'); headers.delete('referer'); headers.delete('host');
    const r = await fetch(TARGET + u.pathname + u.search, {
      method: req.method, headers,
      body: ['GET', 'HEAD'].includes(req.method) ? undefined : req.body
    });
    const out = new Headers(r.headers);
    for (const [k, v] of Object.entries(CORS)) out.set(k, v);
    return new Response(r.body, { status: r.status, headers: out });
  }
};
