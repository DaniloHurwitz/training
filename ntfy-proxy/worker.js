// Intermediario para ntfy.sh (Cloudflare Workers, plan gratis).
// 1) ntfy.sh bloquea los pedidos que llegan con cabeceras de navegador (Origin, Referer, Sec-Fetch-*).
//    Este Worker reenvía el pedido a ntfy.sh sin esas cabeceras y devuelve la respuesta con CORS.
// 2) Secreto NTFY_TOKEN (token de una cuenta gratis de ntfy.sh): los envíos van con esa cuenta, así el
//    límite diario es de la cuenta y no de la IP compartida de Cloudflare.
// 3) ntfy.sh no programa avisos a más de 3 días. Los que están más lejos se guardan en la cola (KV, binding
//    QUEUE) y un cron cada hora los pasa a ntfy cuando entran en la ventana de 3 días.
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': '*',
};
const WINDOW_MS = 66 * 3600000; // más lejos que esto se encola (ntfy admite hasta 72 h)

const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { ...CORS, 'content-type': 'application/json' } });
const qkey = (topic, seq) => `q:${topic}:${seq}`;

function ntfyHeaders(env) {
  const h = { 'content-type': 'text/plain' };
  if (env.NTFY_TOKEN) h.authorization = 'Bearer ' + env.NTFY_TOKEN;
  return h;
}

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
    const u = new URL(req.url);
    const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : await req.text();

    // Aviso programado muy lejos: a la cola
    if (req.method === 'POST' && u.pathname === '/' && env.QUEUE) {
      let p = null;
      try { p = JSON.parse(body); } catch (e) { /* se reenvía tal cual */ }
      const at = p && Number(p.delay) * 1000;
      if (p && p.topic && p.sequence_id && at > Date.now() + WINDOW_MS) {
        await env.QUEUE.put(qkey(p.topic, p.sequence_id), body, { expirationTtl: 10 * 86400 });
        return json({ queued: true, topic: p.topic, sequence_id: p.sequence_id });
      }
    }

    // Cancelación: también se saca de la cola
    const del = u.pathname.match(/^\/([^/]+)\/([^/]+)\/delete$/);
    if (del && env.QUEUE) await env.QUEUE.delete(qkey(decodeURIComponent(del[1]), decodeURIComponent(del[2])));

    let r = await fetch('https://ntfy.sh' + u.pathname + u.search, { method: req.method, body, headers: ntfyHeaders(env) });
    // Token rechazado (vencido, borrado, mal pegado): se reintenta sin cuenta en vez de dejar de avisar
    if (r.status === 401 && env.NTFY_TOKEN) r = await fetch('https://ntfy.sh' + u.pathname + u.search, { method: req.method, body, headers: ntfyHeaders({}) });
    const h = new Headers(r.headers);
    for (const [k, v] of Object.entries(CORS)) h.set(k, v);
    return new Response(r.body, { status: r.status, headers: h });
  },

  // Cron: pasa a ntfy los avisos de la cola que ya están a menos de 66 h
  async scheduled(event, env) {
    if (!env.QUEUE) return;
    let cursor;
    do {
      const page = await env.QUEUE.list({ prefix: 'q:', cursor });
      for (const k of page.keys) {
        const body = await env.QUEUE.get(k.name);
        if (!body) continue;
        let p;
        try { p = JSON.parse(body); } catch (e) { await env.QUEUE.delete(k.name); continue; }
        const at = Number(p.delay) * 1000;
        if (at > Date.now() + WINDOW_MS) continue;
        if (at <= Date.now() + 15000) delete p.delay; // ya vencido o inminente: sale ya
        let r = await fetch('https://ntfy.sh/', { method: 'POST', body: JSON.stringify(p), headers: ntfyHeaders(env) });
        if (r.status === 401 && env.NTFY_TOKEN) r = await fetch('https://ntfy.sh/', { method: 'POST', body: JSON.stringify(p), headers: ntfyHeaders({}) });
        if (r.ok || (r.status >= 400 && r.status < 500 && r.status !== 429)) await env.QUEUE.delete(k.name); // 429: se reintenta en la próxima vuelta
      }
      cursor = page.list_complete ? undefined : page.cursor;
    } while (cursor);
  },
};
