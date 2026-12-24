/** Same-origin /api proxy only. This deliberately avoids third-party login cookies. */
export function createSupabaseGateway(handler, allowedOrigins) {
  const allowed = new Set(allowedOrigins);
  return async request => {
    const original = new URL(request.url);
    const origin = request.headers.get('origin');
    if (origin && !allowed.has(origin)) return new Response(JSON.stringify({message:'请从已配置的网站或本地预览操作'}), {status:403,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
    if (request.headers.get('sec-fetch-site') === 'cross-site') return new Response('Forbidden', {status:403});
    const tail = original.pathname.replace(/^\/(?:functions\/v1\/)?realm-api(?=\/|$)/, '');
    const path = tail.startsWith('/api/') ? tail : '/api' + tail;
    if (!path.startsWith('/api/')) return new Response('Not found', {status:404});
    const url = new URL(path + original.search, origin || 'https://example.invalid');
    const headers = new Headers(request.headers);
    // After checking the actual browser Origin, adapt to the shared same-origin handler.
    if (origin) headers.set('origin', url.origin);
    const adapted = new Request(url, {method:request.method, headers, body:['GET','HEAD'].includes(request.method)?undefined:request.body, duplex:'half'});
    return handler(adapted, {ip:request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'edge'});
  };
}
