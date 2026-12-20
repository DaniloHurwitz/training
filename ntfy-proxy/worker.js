// Intermediario para ntfy.sh (Cloudflare Workers, plan gratis).
// ntfy.sh bloquea los pedidos que llegan con cabeceras de navegador (Origin, Referer, Sec-Fetch-*).
// Este Worker recibe el pedido de la agenda, lo reenvía a ntfy.sh sin esas cabeceras y devuelve la
// respuesta con CORS para que la agenda pueda leerla.
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': '*',
};

export default {
  async fetch(req) {
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
    const u = new URL(req.url);
    const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : await req.text();
    const r = await fetch('https://ntfy.sh' + u.pathname + u.search, { method: req.method, body, headers: { 'content-type': 'text/plain' } });
    const h = new Headers(r.headers);
    for (const [k, v] of Object.entries(CORS)) h.set(k, v);
    return new Response(r.body, { status: r.status, headers: h });
  },
};
