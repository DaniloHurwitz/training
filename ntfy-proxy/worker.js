// Intermediario para ntfy.sh (Cloudflare Workers, plan gratis).
// ntfy.sh bloquea los pedidos que llegan con cabeceras de navegador (Origin, Referer, Sec-Fetch-*).
// Este Worker recibe el pedido de la agenda, lo reenvía a ntfy.sh sin esas cabeceras y devuelve la
// respuesta con CORS para que la agenda pueda leerla.
// Si existe la variable secreta NTFY_TOKEN (token de una cuenta gratis de ntfy.sh), los envíos van con esa cuenta:
// así el límite diario es de la cuenta y no de la IP compartida de Cloudflare.
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': '*',
};

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
    const u = new URL(req.url);
    const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : await req.text();
    const headers = { 'content-type': 'text/plain' };
    if (env.NTFY_TOKEN) headers.authorization = 'Bearer ' + env.NTFY_TOKEN;
    const r = await fetch('https://ntfy.sh' + u.pathname + u.search, { method: req.method, body, headers });
    const h = new Headers(r.headers);
    for (const [k, v] of Object.entries(CORS)) h.set(k, v);
    return new Response(r.body, { status: r.status, headers: h });
  },
};
