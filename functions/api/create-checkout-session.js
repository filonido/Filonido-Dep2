// Cloudflare Pages Function: POST /api/create-checkout-session
// Variabili d'ambiente (Cloudflare Pages > Settings > Variables and Secrets):
//   STRIPE_SECRET_KEY (secret), DOMAIN (es. https://tuodominio.it, senza "/" finale)
const COLORS = { grigio: "Grigio", nero: "Nero", blu: "Blu navy", azzurro: "Azzurro", rosso: "Rosso", viola: "Viola" };

const SHIPPING_CENTS = 399; // spese di spedizione per ordine (3,99 €)

export async function onRequestPost({ request, env }) {
  let body = {};
  try { body = await request.json(); } catch (e) {}
  const color = COLORS[body.color] ? body.color : "grigio";
  const qty = Math.max(1, parseInt(body.qty, 10) || 1); // il limite è la giacenza in magazzino

  const h = { "Content-Type": "application/json" };
  const row = await env.DB.prepare("SELECT qty FROM stock WHERE color = ?").bind(color).first();
  if (!row || row.qty < qty) return new Response(JSON.stringify({ error: "sold_out" }), { status: 409, headers: h });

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
      { price_data: { currency: "eur", unit_amount: SHIPPING_CENTS, product_data: { name: "Spedizione e imballaggio" } }, quantity: 1 },
    ],
    billing_address_collection: "required",
    phone_number_collection: { enabled: true },
    automatic_tax: { enabled: false },
    submit_type: "auto",
    shipping_address_collection: { allowed_countries: ["IT"] },
    name_collection: { individual: { enabled: true } },
    integration_identifier: "custom_embedded_web_0002",
    return_url: `${env.DOMAIN}/grazie.html?session_id={CHECKOUT_SESSION_ID}`,
    metadata: { colore: COLORS[color], color, qty: String(qty), ...metaData },
    payment_intent_data: { metadata: { colore: COLORS[color], color, qty: String(qty) } },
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
  return new Response(JSON.stringify({ client_secret: session.client_secret }), { headers: h });
}

// Codifica annidata in formato form-urlencoded richiesto da Stripe
function encode(obj, prefix = "") {
  return Object.entries(obj).flatMap(([k, v]) => {
    const key = prefix ? `${prefix}[${k}]` : k;
    return v !== null && typeof v === "object" ? encode(v, key) : [`${encodeURIComponent(key)}=${encodeURIComponent(v)}`];
  }).join("&");
}
