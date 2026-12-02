// POST /api/stripe-webhook: a pagamento riuscito scala il magazzino e invia le email.
// Binding D1: DB. Variabili: STRIPE_WEBHOOK_SECRET, RESEND_API_KEY, OWNER_EMAIL
const NAMES = { grigio: "Grigio", nero: "Nero", blu: "Blu navy", azzurro: "Azzurro", rosso: "Rosso", viola: "Viola" };

export async function onRequestPost({ request, env }) {
  const raw = await request.text();
  if (!(await verify(raw, request.headers.get("stripe-signature"), env.STRIPE_WEBHOOK_SECRET))) return new Response("bad signature", { status: 400 });
  const ev = JSON.parse(raw);
  const s = ev.data && ev.data.object;
  if (ev.type !== "checkout.session.completed" || s.payment_status !== "paid") return new Response("ignored");

  const color = (s.metadata && s.metadata.color) || "", qty = parseInt(s.metadata && s.metadata.qty, 10) || 1;
  const ins = await env.DB.prepare("INSERT OR IGNORE INTO orders (session_id, color, qty) VALUES (?, ?, ?)").bind(s.id, color, qty).run();
  if (!ins.meta.changes) return new Response("duplicate"); // evento già elaborato
  const upd = await env.DB.prepare("UPDATE stock SET qty = qty - ? WHERE color = ? AND qty >= ?").bind(qty, color, qty).run();
  const row = await env.DB.prepare("SELECT qty FROM stock WHERE color = ?").bind(color).first();

  const sh = (s.collected_information && s.collected_information.shipping_details) || s.shipping_details || {};
  const cd = s.customer_details || {}, a = sh.address || cd.address || {};
  const addr = [sh.name || cd.name, a.line1, a.line2, [a.postal_code, a.city, a.state].filter(Boolean).join(" "), a.country].filter(Boolean).join(", ");
  const total = (s.amount_total / 100).toFixed(2).replace(".", ",") + " €";
  const det = `Prodotto: Organizer da viaggio Filonido FLN-001\nColore: ${NAMES[color] || color}\nQuantità: ${qty}\nSpedizione e imballaggio: 3,99 €\nTotale pagato (spedizione e imballaggio inclusi): ${total}\nOrdine: ${s.id}`;

  try {
    await mail(env, env.OWNER_EMAIL, `Nuovo ordine Filonido: ${qty} x ${NAMES[color] || color}`,
      `${upd.meta.changes ? "" : "ATTENZIONE: magazzino insufficiente per questo ordine. Contatta il cliente o rimborsa da Stripe.\n\n"}${det}\n\nCliente: ${cd.name || ""}\nEmail: ${cd.email || ""}\nTelefono: ${cd.phone || "non fornito"}\nIndirizzo di spedizione: ${addr}\n\nPezzi rimasti in magazzino (${NAMES[color] || color}): ${row ? row.qty : "?"}`);
    if (cd.email) await mail(env, cd.email, "Conferma del tuo ordine Filonido",
      `Ciao ${cd.name || ""},\ngrazie per il tuo ordine! Lo abbiamo ricevuto e lo prepareremo per la spedizione. La consegna è stimata in 2-5 giorni lavorativi.\n\n${det}\nSpedizione a: ${addr}\n\nPuoi restituire il prodotto entro 14 giorni dalla consegna: maggiori informazioni su https://filonido.com/resi.html\nPer qualsiasi domanda scrivici a support@filonido.com.\n\nFilonido, ogni filo ha un nido.`);
  } catch (e) { console.error("email error", e); }
  return new Response("ok");
}

async function mail(env, to, subject, text) {
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: "Filonido <noreply@filonido.com>", to: [to], reply_to: "support@filonido.com", subject, text }),
  });
  if (!r.ok) console.error("Resend error", r.status, await r.text());
}

async function verify(raw, header, secret) {
  if (!header || !secret) return false;
  const p = Object.fromEntries(header.split(",").map(x => x.split("=")));
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${p.t}.${raw}`));
  const hex = [...new Uint8Array(sig)].map(b => b.toString(16).padStart(2, "0")).join("");
  return hex === p.v1 && Math.abs(Date.now() / 1000 - Number(p.t)) < 300;
}
