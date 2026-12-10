// Supabase Edge Function: app-login
//
// ES Chatas (the chat as an app of its own, /chat) signs in without a password:
// POST {"email":"...","device":"..."} (no session) → if the e-mail belongs to an approved member, a one-time
// Supabase e-mail OTP is made with the Admin API (generate_link – no letter is sent) and written to
// public.login_codes (sql/login_codes.sql). The member's open EventSolutions App shows it (Realtime) with
// „Kopijuoti“; the code typed in ES Chatas is checked by supabase.auth.verifyOtp in the browser.
// The answer is always {ok:true} (does not tell which e-mails exist); at most 5 codes per member in 10 min.
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json; charset=utf-8" } });

const URL_ = (Deno.env.get("SUPABASE_URL") || "").replace(/\/$/, "");
const KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const H = { apikey: KEY, Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST" }, 405);
  let body: { email?: string; device?: string } = {};
  try { body = await req.json(); } catch (_) { /* empty */ }
  const email = String(body.email || "").trim().toLowerCase();
  const device = String(body.device || "").slice(0, 80);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 200) return json({ error: "El. paštas netinka." }, 400);
  try {
    // an approved member with this e-mail
    const pr = await fetch(`${URL_}/rest/v1/profiles?select=id,email,role&email=ilike.${encodeURIComponent(email)}&limit=2`, { headers: H });
    const rows = pr.ok ? await pr.json() : [];
    const p = Array.isArray(rows) && rows.length === 1 ? rows[0] : null;
    if (!p || !p.role || p.role === "pending" || p.role === "blocked") return json({ ok: true });
    // at most 5 codes in 10 minutes
    const since = new Date(Date.now() - 10 * 60000).toISOString();
    const cr = await fetch(`${URL_}/rest/v1/login_codes?select=id&user_id=eq.${p.id}&created_at=gte.${encodeURIComponent(since)}`, { headers: H });
    const recent = cr.ok ? await cr.json() : [];
    if (Array.isArray(recent) && recent.length >= 5) return json({ ok: true, wait: true });
    // a one-time code for this e-mail (no letter is sent)
    const gl = await fetch(`${URL_}/auth/v1/admin/generate_link`, { method: "POST", headers: H, body: JSON.stringify({ type: "magiclink", email: p.email }) });
    const g = await gl.json().catch(() => ({}));
    const code = String(g.email_otp || (g.properties && g.properties.email_otp) || "");
    if (!gl.ok || !code) return json({ error: "Nepavyko sukurti kodo." }, 500);
    // older codes of this member are no longer valid (the new one replaced them)
    await fetch(`${URL_}/rest/v1/login_codes?user_id=eq.${p.id}&seen=eq.false`, { method: "PATCH", headers: H, body: JSON.stringify({ seen: true }) });
    await fetch(`${URL_}/rest/v1/login_codes?created_at=lt.${encodeURIComponent(new Date(Date.now() - 86400000).toISOString())}`, { method: "DELETE", headers: H });
    const ins = await fetch(`${URL_}/rest/v1/login_codes`, { method: "POST", headers: { ...H, Prefer: "return=minimal" }, body: JSON.stringify({ user_id: p.id, code, device }) });
    if (!ins.ok) return json({ error: "Nepavyko išsaugoti kodo." }, 500);
    return json({ ok: true });
  } catch (e) {
    return json({ error: String((e as Error).message || e) }, 500);
  }
});
