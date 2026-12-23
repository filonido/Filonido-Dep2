// Cloudflare Pages Function: POST /api/create-checkout-session
// Variabili d'ambiente (Cloudflare Pages > Settings > Variables and Secrets):
//   STRIPE_SECRET_KEY (secret), DOMAIN (es. https://tuodominio.it, senza "/" finale)
const COLORS = { grigio: "Grigio", nero: "Nero", blu: "Blu navy", azzurro: "Azzurro", rosso: "Rosso", viola: "Viola" };

// Spedizione per numero di pezzi: 1 = 3,99 €, 2 = 1,99 €, da 3 gratis.
// Se la cambi, aggiorna anche shipFor() in index.html e i testi in index.html e termini.html.
const shippingCents = n => (n >= 3 ? 0 : n === 2 ? 199 : 399);

export async function onRequestPost({ request, env }) {
  let body = {};
  try { body = await request.json(); } catch (e) {}
  const h = { "Content-Type": "application/json" };

  // body.items = {"nero":1,"rosso":2}. {color, qty} arriva solo da pagine aperte prima dell'aggiornamento.
  const wanted = body && body.items && typeof body.items === "object" ? body.items : { [body && body.color]: parseInt(body && body.qty, 10) };
  const items = Object.entries(wanted);
  if (!items.length || items.some(([c, q]) => !Object.hasOwn(COLORS, c) || !Number.isSafeInteger(q) || q < 1))
    return new Response(JSON.stringify({ error: "bad_items" }), { status: 400, headers: h });
  const qty = items.reduce((t, [, q]) => t + q, 0);
  const shipping = shippingCents(qty);

  // il limite è la giacenza di ogni colore
  const { results } = await env.DB.prepare("SELECT color, qty FROM stock").all();
  const stock = Object.fromEntries(results.map(r => [r.color, r.qty]));
  if (items.some(([c, q]) => !(stock[c] >= q))) return new Response(JSON.stringify({ error: "sold_out" }), { status: 409, headers: h });

  const order = {
    colore: items.map(([c, q]) => `${q} x ${COLORS[c]}`).join(", "),
    items: items.map(([c, q]) => `${c}:${q}`).join(","), // letto da stripe-webhook.js
    qty: String(qty),
    shipping_cents: String(shipping),
  };

  // Dati per l'evento Purchase lato server: presenti solo se il cliente ha accettato il marketing.
  // Ogni valore dei metadata Stripe ha un limite di 500 caratteri.
  const metaData = {};
  if (body.meta && typeof body.meta === "object") {
    const put = (k, v) => { if (typeof v === "string" && v && v.length <= 500) metaData[k] = v; };
    metaData.meta_consent = "yes";
    put("meta_fbp", body.meta.fbp);
    put("meta_fbc", body.meta.fbc);
    put("meta_ip", request.headers.get("CF-Connecting-IP"));
    put("meta_ua", (request.headers.get("User-Agent") || "").slice(0, 500));
  }

  const mode = "payment"; // pagamento singolo
  const params = {
    ui_mode: "form",
    mode,
    line_items: [
      { price: "price_1UgPEOAQzi2vE4IEWWOfSzie", quantity: qty },
      ...(shipping ? [{ price_data: { currency: "eur", unit_amount: shipping, product_data: { name: "Spedizione e imballaggio" } }, quantity: 1 }] : []),
    ],
    billing_address_collection: "required",
    phone_number_collection: { enabled: true },
    automatic_tax: { enabled: false },
    submit_type: "auto",
    shipping_address_collection: { allowed_countries: ["IT"] },
    name_collection: { individual: { enabled: true } },
    integration_identifier: "custom_embedded_web_0002",
    return_url: `${env.DOMAIN}/grazie.html?session_id={CHECKOUT_SESSION_ID}`,
    metadata: { ...order, ...metaData },
    payment_intent_data: { metadata: order },
  };

  const res = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
      "Content-Type": "application/x-www-form-urlencoded",
      "Stripe-Version": "2026-03-25.dahlia",
    },
    body: encode(params),
  });
  const session = await res.json();
  if (!res.ok) {
    console.error("Stripe error:", JSON.stringify(session));
    return new Response(JSON.stringify({ error: "checkout_failed" }), { status: 500, headers: h });
  }
  return new Response(JSON.stringify({ client_secret: session.client_secret, amount_total: session.amount_total }), { headers: h });
}

// Codifica annidata in formato form-urlencoded richiesto da Stripe
function encode(obj, prefix = "") {
  return Object.entries(obj).flatMap(([k, v]) => {
    const key = prefix ? `${prefix}[${k}]` : k;
    return v !== null && typeof v === "object" ? encode(v, key) : [`${encodeURIComponent(key)}=${encodeURIComponent(v)}`];
  }).join("&");
}
