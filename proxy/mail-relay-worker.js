const UPSTREAM = 'https://api.mail.tm';

const POST_PATHS = new Set([
  '/domains',
  '/accounts',
  '/token',
  '/messages',
]);

const GET_PREFIXES = ['/messages/', '/accounts/', '/domains'];

function corsHeaders() {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization,Content-Type,Accept',
    'Access-Control-Max-Age': '86400',
  };
}

function allowed(method, pathname) {
  if (method === 'POST') return POST_PATHS.has(pathname) || pathname.startsWith('/accounts/') || pathname.startsWith('/messages/');
  if (method === 'GET') return GET_PREFIXES.some((p) => pathname.startsWith(p)) || pathname === '/domains';
  return false;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders() });
    }

    if (!allowed(request.method, url.pathname)) {
      return new Response(JSON.stringify({ error: 'Not found' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json', ...corsHeaders() },
      });
    }

    const headers = new Headers();
    headers.set('Accept', request.headers.get('Accept') || 'application/ld+json');
    headers.set('Content-Type', request.headers.get('Content-Type') || 'application/json');
    headers.set('User-Agent', request.headers.get('User-Agent') || 'Mozilla/5.0 (compatible; TahcMils/1.0)');
    const auth = request.headers.get('Authorization');
    if (auth) headers.set('Authorization', auth);

    let body;
    if (request.method === 'POST' || request.method === 'PUT' || request.method === 'PATCH' || request.method === 'DELETE') {
      body = await request.arrayBuffer().catch(() => undefined);
    }

    let upstream;
    try {
      upstream = await fetch(UPSTREAM + url.pathname + url.search, {
        method: request.method,
        headers,
        body,
        redirect: 'manual',
      });
    } catch (err) {
      return new Response(JSON.stringify({ error: 'Upstream error: ' + (err.message || err) }), {
        status: 502,
        headers: { 'Content-Type': 'application/json', ...corsHeaders() },
      });
    }

    const outHeaders = new Headers(corsHeaders());
    outHeaders.set('Content-Type', upstream.headers.get('Content-Type') || 'application/json');
    outHeaders.set('Cache-Control', 'no-store');

    return new Response(upstream.body, { status: upstream.status, headers: outHeaders });
  },
};
