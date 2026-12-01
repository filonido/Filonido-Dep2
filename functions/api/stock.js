// GET /api/stock -> {"grigio":10,"nero":7,...}
export async function onRequestGet({ env }) {
  const { results } = await env.DB.prepare("SELECT color, qty FROM stock").all();
  const out = {}; results.forEach(r => (out[r.color] = r.qty));
  return new Response(JSON.stringify(out), { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
}
