// POST /api/stripe-webhook: a pagamento riuscito scala il magazzino e invia le email.
// Binding D1: DB. Variabili: STRIPE_WEBHOOK_SECRET, RESEND_API_KEY, OWNER_EMAIL,
//   META_ACCESS_TOKEN (secret, token della Conversions API: senza, nessun evento viene inviato a Meta)
const PIXEL_ID = "4752623035063687";
const NAMES = { grigio: "Grigio", nero: "Nero", blu: "Blu navy", azzurro: "Azzurro", rosso: "Rosso", viola: "Viola" };

export async function onRequestPost({ request, env, waitUntil }) {
  const raw = await request.text();
  if (!(await verify(raw, request.headers.get("stripe-signature"), env.STRIPE_WEBHOOK_SECRET))) return new Response("bad signature", { status: 400 });
  const ev = JSON.parse(raw);
  const s = ev.data && ev.data.object;
  if (ev.type !== "checkout.session.completed" || s.payment_status !== "paid") return new Response("ignored");

  const m = s.metadata || {};
  // items = "nero:1,rosso:2". Senza items è un ordine iniziato prima dei colori misti: un colore, spedizione 3,99 €.
  const items = m.items ? m.items.split(",").map(x => x.split(":")).map(([c, q]) => [c, parseInt(q, 10)]) : [[m.color || "", parseInt(m.qty, 10) || 1]];
  const qty = items.reduce((t, [, q]) => t + q, 0);
  const ship = m.items ? parseInt(m.shipping_cents, 10) : 399;
  const label = items.map(([c, q]) => `${q} x ${NAMES[c] || c}`).join(", ");
  if (!(await saveOrder(env, s.id, items, qty))) return new Response("duplicate"); // evento già elaborato
  // in background: un errore di Meta non deve toccare ordine, magazzino o email
  waitUntil(metaPurchase(env, s, qty, ev.created).catch(e => console.error("Meta CAPI error", e)));
  const upd = await env.DB.batch(items.map(([c, q]) => env.DB.prepare("UPDATE stock SET qty = qty - ? WHERE color = ? AND qty >= ?").bind(q, c, q)));
  const short = items.filter((_, i) => !upd[i].meta.changes).map(([c]) => NAMES[c] || c);
  const { results } = await env.DB.prepare("SELECT color, qty FROM stock").all();
  const left = Object.fromEntries(results.map(r => [r.color, r.qty]));

  const sh = (s.collected_information && s.collected_information.shipping_details) || s.shipping_details || {};
  const cd = s.customer_details || {}, a = sh.address || cd.address || {};
  const addr = [sh.name || cd.name, a.line1, a.line2, [a.postal_code, a.city, a.state].filter(Boolean).join(" "), a.country].filter(Boolean).join(", ");
  const eur = c => (c / 100).toFixed(2).replace(".", ",") + " €";
  const total = eur(s.amount_total);
  const det = `Prodotto: Organizer da viaggio Filonido FLN-001\n${items.length > 1 ? "Colori" : "Colore"}: ${label}\nPezzi totali: ${qty}\nSpedizione e imballaggio: ${ship ? eur(ship) : "gratuita"}\nTotale pagato (spedizione e imballaggio inclusi): ${total}\nOrdine: ${s.id}`;

  let reviewTxt = "";
  try { // link personale per la recensione (solo clienti che hanno pagato)
    const tok = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, "0")).join("");
    const nm = (cd.name || "").trim().split(/\s+/).filter(Boolean);
    const disp = nm[0] ? nm[0] + (nm.length > 1 ? " " + nm[nm.length - 1][0].toUpperCase() + "." : "") : "";
    await env.DB.prepare("INSERT INTO review_tokens (token, session_id, name, created_at) VALUES (?, ?, ?, ?)").bind(tok, s.id, disp, Math.floor(Date.now() / 1000)).run();
    reviewTxt = `https://filonido.com/recensione.html?c=${tok}`;
  } catch (e) { console.error("review token", e); }

  try {
    await mail(env, env.OWNER_EMAIL, `Nuovo ordine Filonido: ${label}`,
      `${short.length ? `ATTENZIONE: magazzino insufficiente per questo ordine (${short.join(", ")}). Contatta il cliente o rimborsa da Stripe.\n\n` : ""}${det}\n\nCliente: ${cd.name || ""}\nEmail: ${cd.email || ""}\nTelefono: ${cd.phone || "non fornito"}\nIndirizzo di spedizione: ${addr}\n\nPezzi rimasti in magazzino: ${items.map(([c]) => `${NAMES[c] || c} ${left[c] ?? "?"}`).join(", ")}`);
    if (cd.email) await mail(env, cd.email, "Conferma del tuo ordine Filonido",
      `Ciao ${cd.name || ""},\ngrazie per il tuo ordine! Lo abbiamo ricevuto e lo prepareremo per la spedizione. La consegna è stimata in 2-5 giorni lavorativi.\n\n${det}\nSpedizione a: ${addr}\n\nPuoi restituire il prodotto entro 14 giorni dalla consegna: maggiori informazioni su https://filonido.com/resi.html\nPer qualsiasi domanda scrivici a support@filonido.com.\n\nFilonido, ogni filo ha un nido.`);
    // email separata per la recensione, programmata dopo la consegna (default: 8 giorni dopo l'ordine, max 30)
    if (cd.email && reviewTxt) {
      const n = parseFloat(env.REVIEW_EMAIL_DAYS), d = Math.min(Math.max(isNaN(n) ? 8 : n, 0), 29);
      await mail(env, cd.email, "Com'è andato il tuo organizer Filonido?",
        `Ciao ${cd.name || ""},\nil tuo ordine dovrebbe esserti arrivato: speriamo che l'organizer Filonido ti piaccia!\n\nCi racconti com'è andata? Bastano due minuti, e la tua opinione aiuta chi sta scegliendo:\n${reviewTxt}\n\nGrazie,\nFilonido, ogni filo ha un nido.\nPer qualsiasi problema con l'ordine scrivici a support@filonido.com.`,
        d > 0 ? new Date(Date.now() + d * 86400000).toISOString() : undefined);
    }
  } catch (e) { console.error("email error", e); }
  return new Response("ok");
}

// Registra l'ordine una sola volta. false = già registrato.
// Un colore: "nero". Colori misti: "nero:1,rosso:2"; se la tabella non accetta questo testo, salva il primo colore.
async function saveOrder(env, id, items, qty) {
  const put = async color => (await env.DB.prepare("INSERT OR IGNORE INTO orders (session_id, color, qty) VALUES (?, ?, ?)").bind(id, color, qty).run()).meta.changes > 0;
  if (items.length === 1) return put(items[0][0]);
  try { if (await put(items.map(([c, q]) => `${c}:${q}`).join(","))) return true; } catch (e) { console.error("orders", e); }
  if (await env.DB.prepare("SELECT 1 AS x FROM orders WHERE session_id = ?").bind(id).first()) return false;
  return put(items[0][0]);
}

// Evento Purchase alla Conversions API di Meta, solo con il consenso al marketing.
// event_id = ID della sessione, uguale all'eventID del Pixel in grazie.html (niente doppi conteggi).
async function metaPurchase(env, s, qty, created) {
  const m = s.metadata || {};
  if (m.meta_consent !== "yes" || !env.META_ACCESS_TOKEN) return;
  const cd = s.customer_details || {}, a = cd.address || {};
  const nm = (cd.name || "").trim().toLowerCase().split(/\s+/).map(x => x.replace(/[^\p{L}]/gu, "")).filter(Boolean);
  const user_data = {};
  const add = async (k, v) => { if (v) user_data[k] = [await sha256(v)]; };
  await add("em", (cd.email || "").trim().toLowerCase());
  await add("ph", (cd.phone || "").replace(/\D/g, "").replace(/^0+/, ""));
  await add("fn", nm[0]);
  await add("ln", nm.length > 1 ? nm[nm.length - 1] : "");
  await add("ct", (a.city || "").toLowerCase().replace(/[^\p{L}]/gu, ""));
  await add("zp", (a.postal_code || "").trim().toLowerCase());
  await add("country", (a.country || "").toLowerCase());
  if (m.meta_ip) user_data.client_ip_address = m.meta_ip;
  if (m.meta_ua) user_data.client_user_agent = m.meta_ua;
  if (m.meta_fbp) user_data.fbp = m.meta_fbp;
  if (m.meta_fbc) user_data.fbc = m.meta_fbc;

  const r = await fetch(`https://graph.facebook.com/v26.0/${PIXEL_ID}/events`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${env.META_ACCESS_TOKEN}` },
    body: JSON.stringify({ data: [{
      event_name: "Purchase",
      event_time: created,
      event_id: s.id,
      event_source_url: "https://filonido.com/grazie",
      action_source: "website",
      user_data,
      custom_data: { currency: (s.currency || "eur").toUpperCase(), value: s.amount_total / 100, content_ids: ["FLN-001"], content_type: "product", num_items: qty, order_id: s.id },
    }] }),
    signal: AbortSignal.timeout(10000),
  });
  if (r.ok) console.log("Meta CAPI ok", s.id); else console.error("Meta CAPI error", r.status, await r.text());
}

async function sha256(v) {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(v));
  return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, "0")).join("");
}

async function mail(env, to, subject, text, scheduledAt) {
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: "Filonido <noreply@filonido.com>", to: [to], reply_to: "support@filonido.com", subject, text, ...(scheduledAt ? { scheduled_at: scheduledAt } : {}) }),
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
