// GET /api/reviews -> recensioni approvate (solo di ordini reali), le più recenti per prime
export async function onRequestGet({ env }) {
  const { results } = await env.DB.prepare("SELECT name, stars, title, body FROM reviews WHERE status = 'approved' ORDER BY created_at DESC LIMIT 50").all();
  const out = results.map(r => ({ n: r.name, s: r.stars, t: r.title, b: r.body, v: true }));
  return new Response(JSON.stringify(out), { headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=60" } });
}
