// Pannello approvazione recensioni. Richiede la variabile ADMIN_PASSWORD (Authorization: Bearer <password>).
const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
const authed = (request, env) => !!env.ADMIN_PASSWORD && request.headers.get("Authorization") === `Bearer ${env.ADMIN_PASSWORD}`;

export async function onRequestGet({ request, env }) {
  if (!authed(request, env)) return J({ error: "Non autorizzato" }, 401);
  const { results } = await env.DB.prepare("SELECT id, name, stars, title, body, status, created_at FROM reviews ORDER BY (status = 'pending') DESC, created_at DESC LIMIT 200").all();
  return J(results);
}
export async function onRequestPost({ request, env }) {
  if (!authed(request, env)) return J({ error: "Non autorizzato" }, 401);
  let b; try { b = await request.json(); } catch (e) { return J({ error: "bad" }, 400); }
  const st = { approve: "approved", reject: "rejected" }[b.action];
  if (!st || !Number.isInteger(b.id)) return J({ error: "Richiesta non valida" }, 400);
  await env.DB.prepare("UPDATE reviews SET status = ? WHERE id = ?").bind(st, b.id).run();
  return J({ ok: true });
}
