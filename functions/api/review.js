// GET /api/review?c=CODICE -> stato del link recensione. POST /api/review -> invia la recensione (resta "pending" finché non la approvi).
// Binding D1: DB. Variabili opzionali: REVIEW_MIN_DAYS (default 7), OWNER_EMAIL, RESEND_API_KEY
const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
const clean = (v, n) => String(v || "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim().slice(0, n);
const minSecs = env => { const d = parseFloat(env.REVIEW_MIN_DAYS); return (isNaN(d) ? 7 : d) * 86400; };

export async function onRequestGet({ request, env }) {
  const c = clean(new URL(request.url).searchParams.get("c"), 64);
  const t = c && await env.DB.prepare("SELECT name, created_at, used FROM review_tokens WHERE token = ?").bind(c).first();
  if (!t) return J({ state: "invalid" });
  if (t.used) return J({ state: "used" });
  const unlock = t.created_at + minSecs(env);
  if (Date.now() / 1000 < unlock) return J({ state: "early", unlock });
  return J({ state: "ok", name: t.name || "" });
}

export async function onRequestPost({ request, env }) {
  let b; try { b = await request.json(); } catch (e) { return J({ error: "Richiesta non valida" }, 400); }
  const c = clean(b.c, 64), stars = parseInt(b.stars, 10), title = clean(b.title, 80), body = clean(b.body, 1000);
  if (!(stars >= 1 && stars <= 5)) return J({ error: "Scegli un voto da 1 a 5 stelle." }, 400);
  if (body.length < 10) return J({ error: "Scrivi almeno qualche parola nella recensione." }, 400);
  const t = c && await env.DB.prepare("SELECT session_id, name, created_at, used FROM review_tokens WHERE token = ?").bind(c).first();
  if (!t) return J({ error: "Link non valido." }, 403);
  if (t.used) return J({ error: "Hai già inviato la recensione per questo ordine." }, 409);
  if (Date.now() / 1000 < t.created_at + minSecs(env)) return J({ error: "Potrai recensire quando avrai ricevuto il prodotto." }, 403);
  const name = clean(b.name, 30) || t.name || "Cliente";
  const lock = await env.DB.prepare("UPDATE review_tokens SET used = 1 WHERE token = ? AND used = 0").bind(c).run();
  if (!lock.meta.changes) return J({ error: "Hai già inviato la recensione per questo ordine." }, 409);
  await env.DB.prepare("INSERT INTO reviews (session_id, name, stars, title, body, status, created_at) VALUES (?, ?, ?, ?, ?, 'pending', ?)")
    .bind(t.session_id, name, stars, title, body, Math.floor(Date.now() / 1000)).run();
  try {
    if (env.OWNER_EMAIL && env.RESEND_API_KEY) await fetch("https://api.resend.com/emails", {
      method: "POST", headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: "Filonido <noreply@filonido.com>", to: [env.OWNER_EMAIL], subject: `Nuova recensione da approvare (${stars}★)`,
        text: `${name} ha lasciato una recensione da ${stars} stelle.\n\n${title}\n${body}\n\nApprovala o rifiutala qui: ${new URL(request.url).origin}/admin-recensioni.html` }),
    });
  } catch (e) { console.error("review mail", e); }
  return J({ ok: true });
}
