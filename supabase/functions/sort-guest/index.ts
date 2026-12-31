// Supabase Edge Function: sort-guest
//
// Rūšiavimas through the project's own link (app.eventsolutions.lt/rusiavimas.html#…), for a technician without an app account:
//   * every project has one link (public.sort_links, sort_links.sql), made the first time a member asks for it; it is checked
//     by its sha256, the link itself is kept so that it can be copied again; „renew“ makes a new one (the old one stops working);
//   * the link works until the project's end (rp_projects.date_to – the planning span the app writes);
//   * whoever has it writes their name and surname, sees the project's equipment (the Krovimas list of the project:
//     project_items of data.loadProjectId) and can ONLY mark what is sorted – nothing else of the project is shown or changed;
//   * a mark goes into rp_projects.load_state.sorted / sortedTs (rp_sort_guest_set) marked „Vardas Pavardė (nuoroda)“,
//     the app takes it at once (realtime, ldRemote → ldMergeSorted).
//
// POST {action:"get", pid}          member who may edit Projektai / Krovimas → { url, expires_at, opened }
// POST {action:"many", pids}       the same member: the links of many projects at once (the list's link icons) → { links:{pid:{url, expires_at, expired}} }
// POST {action:"renew", pid}        the same member: a new link (the old one stops working)
// POST {action:"hello", token, name}
// POST {action:"list", token}       → { project:{name, from, to}, items:[{k, label, g, qty, n}] }
// POST {action:"save", token, name, k, n}
// SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (given by Supabase).

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const APP = "https://app.eventsolutions.lt";
const E = (n: string) => Deno.env.get(n) ?? "";
class UserError extends Error {}
const enc = encodeURIComponent;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json; charset=utf-8" } });
}
async function db<T = unknown>(path: string, init: RequestInit = {}): Promise<T> {
  const key = E("SUPABASE_SERVICE_ROLE_KEY");
  const res = await fetch(`${E("SUPABASE_URL")}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", ...(init.headers as Record<string, string> ?? {}) },
  });
  const t = await res.text();
  if (!res.ok) {
    if (/sort_links|rp_sort_guest_set|does not exist|schema cache/i.test(t)) throw new UserError("Nuorodos dar neparuoštos – paleisk supabase/sql/sort_links.sql.");
    throw new Error(`Database ${res.status}: ${t.slice(0, 300)}`);
  }
  return (t ? JSON.parse(t) : null) as T;
}
async function sha(s: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
  return [...d].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function newToken(): string {
  const b = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// ---- the member asking for the link ----
async function member(req: Request): Promise<{ id: string; name: string } | null> {
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const res = await fetch(`${E("SUPABASE_URL")}/auth/v1/user`, { headers: { apikey: E("SUPABASE_SERVICE_ROLE_KEY"), Authorization: `Bearer ${token}` } });
  if (!res.ok) return null;
  const u = await res.json() as { id?: string };
  if (!u?.id) return null;
  const [p] = await db<{ role: string; level: string | null; full_name?: string; first_name?: string; last_name?: string }[]>(`profiles?select=role,level,full_name,first_name,last_name&id=eq.${enc(u.id)}`);
  if (!p || ["pending", "blocked"].includes(p.role)) return null;
  let ok = p.role === "admin" || p.level === "super";
  if (!ok) {
    const x = await db<{ can_edit: boolean }[]>(`role_permissions?select=can_edit&section=in.(newproj,projects,load)&role=eq.${enc(p.role)}`);
    ok = x.some((r) => r.can_edit);
  }
  if (!ok) throw new UserError("Nuorodą gali gauti tie, kas redaguoja projektus ar krovimą.");
  return { id: u.id, name: p.full_name || [p.first_name, p.last_name].filter(Boolean).join(" ") || "" };
}

type PItem = { id?: string; item?: string | number | null; parent?: string; bundle?: unknown; acc?: Record<string, unknown> };
type Proj = { id: string; name: string; date_from: string | null; date_to: string | null; is_template: boolean; data: { loadProjectId?: string; subs?: { id: string }[]; groups?: { sub?: string; name?: string; items?: PItem[] }[] } | null; load_state: { sorted?: Record<string, number> } | null };
async function project(pid: string, cols = "id,name,date_from,date_to,is_template"): Promise<Proj> {
  const [p] = await db<Proj[]>(`rp_projects?select=${cols}&id=eq.${enc(pid)}`);
  if (!p || p.is_template) throw new UserError("Projektas nerastas (gal ištrintas).");
  return p;
}
const expired = (p: Proj) => !p.date_to || Date.parse(p.date_to) < Date.now();

// ---- the link ----
type Link = { id: string; project_id: string; opened: { name: string; at: string }[] };
async function link(token: string): Promise<{ l: Link; p: Proj }> {
  if (!token || token.length < 20) throw new UserError("Nuoroda neteisinga.");
  const [l] = await db<Link[]>(`sort_links?select=id,project_id,opened&token_hash=eq.${await sha(token)}`);
  if (!l) throw new UserError("Nuoroda neteisinga arba pakeista nauja – paprašyk naujos.");
  const p = await project(l.project_id, "id,name,date_from,date_to,is_template,data,load_state");
  if (!p.date_to) throw new UserError("Projektui dar neįvesti laikai – nuoroda neveikia.");
  if (expired(p)) throw new UserError("Projektas jau pasibaigė – nuoroda nebegalioja.");
  return { l, p };
}
function guestName(n: unknown): string {
  const s = String(n ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
  if (s.split(" ").filter((w) => w.length > 1).length < 2) throw new UserError("Įrašyk savo vardą ir pavardę.");
  return s;
}

// the project's categories (subprojects → groups → items, as Projektai shows them): item id → { c: group, o: place }
function cats(p: Proj): Map<string, { c: string; o: number }> {
  const d = p.data || {}, m = new Map<string, { c: string; o: number }>(); let o = 0;
  const subs = (d.subs || []).map((x) => x.id), at = (id?: string) => { const i = subs.indexOf(id || ""); return i < 0 ? 1e9 : i; };
  [...(d.groups || [])].sort((a, b) => at(a.sub) - at(b.sub)).forEach((g) => {
    const its = g.items || [], ids = new Set(its.map((x) => x.id)), out: PItem[] = [], acc: PItem[] = [];
    its.forEach((r) => { if (r.parent && ids.has(r.parent)) return; const to = r.acc && Object.keys(r.acc).length ? acc : out; to.push(r); its.forEach((c) => { if (c.parent === r.id) to.push(c); }); });
    out.concat(acc).forEach((r) => { if (r.bundle || r.item == null || r.item === "") return; const k = String(r.item); if (!m.has(k)) m.set(k, { c: String(g.name || "").trim() || "Be kategorijos", o: o++ }); });
  });
  return m;
}
// the project's equipment, as the app's Rūšiavimas shows it: one line per item (ldKey), small-box rows left out
type Row = { ref_id: string | null; rule_id: string | null; label: string | null; group_key: string | null; qty: number | null; kind: string | null };
async function items(p: Proj) {
  const lid = p.data?.loadProjectId;
  if (!lid) return [];
  const rows = await db<Row[]>(`project_items?select=ref_id,rule_id,label,group_key,qty,kind&project_id=eq.${enc(lid)}&order=created_at.asc`);
  const srt = p.load_state?.sorted || {};
  const out: { k: string; label: string; g: string; qty: number; n: number; box: boolean; c?: string; o?: number }[] = [];
  const by: Record<string, typeof out[0]> = {};
  rows.forEach((r) => {
    const q = Number(r.qty) || 0;
    if (q <= 0 || String(r.rule_id || "").startsWith("smallbox:")) return;
    const k = r.ref_id != null && r.ref_id !== "" ? String(r.ref_id) : "l:" + (r.label || "");
    if (by[k]) { by[k].qty += q; return; }
    by[k] = { k, label: r.label || "", g: r.group_key || "kita", qty: q, n: 0, box: r.kind === "case" };
    out.push(by[k]);
  });
  out.forEach((x) => { x.n = Math.max(0, Number(srt[x.k]) || 0); });
  // in the project's order, under its categories; items not in it – at the end („Kita“)
  const cm = cats(p);
  if (cm.size) { out.forEach((x) => { const c = cm.get(x.k); x.c = c ? c.c : "Kita"; x.o = c ? c.o : 1e9; }); out.sort((a, b) => (a.o ?? 0) - (b.o ?? 0)); }
  return out;
}
const projView = (p: Proj) => ({ name: p.name || "Projektas", from: p.date_from, to: p.date_to });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "POST" }, 405);
  let b: Record<string, unknown> = {};
  try { b = await req.json(); } catch { /* empty */ }
  const action = String(b.action || "");
  try {
    // ---- the app ----
    if (action === "many") {
      const m = await member(req);
      if (!m) return json({ error: "Prisijunk iš naujo." }, 401);
      const pids = (Array.isArray(b.pids) ? b.pids : []).map(String).filter(Boolean).slice(0, 400);
      if (!pids.length) return json({ ok: true, links: {} });
      const list = `(${pids.map((x) => `"${x.replace(/"/g, "")}"`).join(",")})`;
      const ps = await db<Proj[]>(`rp_projects?select=id,name,date_from,date_to,is_template&is_template=eq.false&id=in.${enc(list)}`);
      const have = await db<{ project_id: string; token: string | null }[]>(`sort_links?select=project_id,token&project_id=in.${enc(list)}`);
      const tok: Record<string, string> = {};
      have.forEach((l) => { if (l.token) tok[l.project_id] = l.token; });
      const add = [];
      for (const p of ps) if (!tok[p.id]) { const t = newToken(); tok[p.id] = t; add.push({ project_id: p.id, token_hash: await sha(t), token: t, created_by: m.id, created_by_name: m.name, created_at: new Date().toISOString(), opened: [] }); }
      if (add.length) await db("sort_links?on_conflict=project_id", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(add) });
      const links: Record<string, unknown> = {};
      ps.forEach((p) => { links[p.id] = { url: `${APP}/rusiavimas.html#${tok[p.id]}`, expires_at: p.date_to, expired: expired(p) }; });
      return json({ ok: true, links });
    }
    if (action === "get" || action === "renew") {
      const m = await member(req);
      if (!m) return json({ error: "Prisijunk iš naujo." }, 401);
      const p = await project(String(b.pid || ""));
      const [cur] = await db<(Link & { token: string | null })[]>(`sort_links?select=id,project_id,opened,token&project_id=eq.${enc(p.id)}`);
      let token = cur?.token || "", opened = cur?.opened || [];
      if (!cur || !token || action === "renew") {
        token = newToken(); opened = [];
        const row = { project_id: p.id, token_hash: await sha(token), token, created_by: m.id, created_by_name: m.name, created_at: new Date().toISOString(), opened: [] };
        await db("sort_links?on_conflict=project_id", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(row) });
      }
      return json({ ok: true, url: `${APP}/rusiavimas.html#${token}`, expires_at: p.date_to, expired: expired(p), opened });
    }
    // ---- the link ----
    const { l, p } = await link(String(b.token || ""));
    if (action === "hello") {
      const name = guestName(b.name);
      const opened = (l.opened || []).filter((o) => o.name !== name).concat([{ name, at: new Date().toISOString() }]).slice(-30);
      await db(`sort_links?id=eq.${enc(l.id)}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ opened }) });
      return json({ ok: true, project: projView(p) });
    }
    if (action === "list") return json({ ok: true, project: projView(p), items: await items(p) });
    if (action === "save") {
      const name = guestName(b.name), k = String(b.k ?? "");
      const it = (await items(p)).find((x) => x.k === k);
      if (!it) throw new UserError("Šio daikto projekte nebėra – atnaujink sąrašą.");
      const n = Math.max(0, Math.min(9999, Math.round(Number(b.n) || 0)));
      await db("rpc/rp_sort_guest_set", { method: "POST", body: JSON.stringify({ pid: p.id, k, n, who: `${name} (nuoroda)` }) });
      return json({ ok: true, k, n });
    }
    return json({ error: "Nežinomas veiksmas." }, 400);
  } catch (e) {
    if (e instanceof UserError) return json({ error: e.message }, 400);
    console.error("sort-guest", (e as Error).message);
    return json({ error: "Klaida: " + (e as Error).message }, 500);
  }
});
