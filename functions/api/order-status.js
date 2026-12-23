// GET /api/order-status?session_id=cs_... -> {"paid":true,"value":12.98,"qty":1}
// Usata da grazie.html per registrare l'acquisto solo a pagamento riuscito. Non restituisce dati personali.
export async function onRequestGet({ request, env }) {
  const h = { "Content-Type": "application/json", "Cache-Control": "no-store" };
  const id = new URL(request.url).searchParams.get("session_id") || "";
  if (!/^cs_[A-Za-z0-9_]+$/.test(id)) return new Response(JSON.stringify({ paid: false }), { status: 400, headers: h });
  const res = await fetch(`https://api.stripe.com/v1/checkout/sessions/${id}`, {
    headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`, "Stripe-Version": "2026-03-25.dahlia" },
  });
  if (!res.ok) {
    console.error("Stripe order-status error", res.status);
    return new Response(JSON.stringify({ paid: false }), { status: 502, headers: h });
  }
  const s = await res.json();
  if (s.payment_status !== "paid") return new Response(JSON.stringify({ paid: false }), { headers: h });
  return new Response(JSON.stringify({ paid: true, value: s.amount_total / 100, qty: parseInt(s.metadata && s.metadata.qty, 10) || 1 }), { headers: h });
}
