// Supabase Edge Function: booking-reminders
//
// Emails people from the „Žmonės“ archive a reminder of the days they agreed
// to work (public.booking_reminders, see supabase/sql/people3.sql).
//
// POST {"mode":"cron"}                    header x-cron-secret: <CRON_SECRET>
//   Hourly run: every active reminder whose send_hour is the current hour
//   (Lithuanian time) is sent when its every_days have passed since the last
//   one, and also on the day before a booked day when day_before is on.
//   At most once a day. When all its days are over the reminder switches off.
//
// POST {"mode":"send","id":"<reminder id>"}   Authorization: Bearer <user token>
//   „Siųsti dabar“ from the app. Only users who may edit „Žmonės“.
//
// POST {"mode":"confirm","id":"<reminder id>"}   Authorization: Bearer <user token>
//   An automatic reminder (auto = true, made when a day is marked „Sutiko“ in Bookingas):
//   the confirmation right after saving – to the person and, as a copy, to whoever booked
//   them (reply_to). Later the hourly run sends it 9 days, 3 days and 1 day before each day (10:00).
//
// Secrets: RESEND_API_KEY, CRON_SECRET, REMINDER_FROM (optional sender).
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.

const VERSION = 5;
const AUTO_BEFORE = [9, 3, 1];   // automatic reminders: days before each booked day
// Admin → Priminimai (app_config 'reminders' → booking): off, hour, days before, subject / extra text, copy to the booker
type RemOne = { off?: boolean; hour?: number; days?: number[]; title?: string; text?: string; copy?: boolean };
let BK: RemOne = {};
const bkDays = () => (Array.isArray(BK.days) && BK.days.length ? BK.days.map(Number).filter((n) => n >= 0 && n <= 60) : AUTO_BEFORE);
const bkHour = (r: Reminder) => r.auto && Number.isFinite(BK.hour) ? Number(BK.hour) : r.send_hour;
export function remTpl(tpl: string | undefined, orig: string): string {
  const t = String(tpl ?? "").trim(); if (!t) return orig;
  return t.includes("{tekstas}") ? t.split("{tekstas}").join(orig) : t;
}
const bkNote = (r: Reminder) => [r.message, r.auto ? BK.text : ""].map((x) => String(x ?? "").trim()).filter(Boolean).join("\n\n");
const bkWhen = () => { const d = [...bkDays()].sort((a, b) => b - a), h = String(Number.isFinite(BK.hour) ? BK.hour : 10).padStart(2, "0") + ":00";
  const w = d.map((n) => n === 1 ? "dieną prieš" : n === 0 ? "tą pačią dieną" : `likus ${n} d.`);
  return w.length ? `Priminimus atsiųsime ${w.join(", ")} kiekvieną darbo dieną (${h}).` : ""; };
const DEFAULT_FROM = "Event Solutions <onboarding@resend.dev>";
const TIME_ZONE = "Europe/Vilnius";
const DAY_MS = 24 * 60 * 60 * 1000;
const WEEKDAYS = ["sekmadienis", "pirmadienis", "antradienis", "trečiadienis", "ketvirtadienis", "penktadienis", "šeštadienis"];
const MONTHS = ["sausio", "vasario", "kovo", "balandžio", "gegužės", "birželio", "liepos", "rugpjūčio", "rugsėjo", "spalio", "lapkričio", "gruodžio"];

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export type Reminder = {
  id: string;
  contact_id: string;
  email: string;
  dates: string[];
  every_days: number;
  send_hour: number;
  day_before: boolean;
  message: string | null;
  active: boolean;
  last_sent: string | null;
  sent_count: number;
  reply_to: string | null;
  created_by_name: string | null;
  auto?: boolean;
};

type Contact = { first?: string; last?: string };

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json; charset=utf-8" },
  });
}

function env(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`${name} is not configured`);
  return value;
}

export function todayInVilnius(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE }).format(now);
}

export function hourInVilnius(now = new Date()): number {
  const h = new Intl.DateTimeFormat("en-GB", { timeZone: TIME_ZONE, hour: "2-digit", hourCycle: "h23" }).format(now);
  return Number(h) % 24;
}

export function addDays(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

export function upcoming(r: Reminder, today: string): string[] {
  return [...new Set((r.dates ?? []).map((d) => String(d).slice(0, 10)))].filter((d) => d >= today).sort();
}

// Is this reminder to be sent in this hour?
export function isDue(r: Reminder, today: string, hour: number): boolean {
  if (!r.active || bkHour(r) !== hour) return false;
  const days = upcoming(r, today);
  if (!days.length) return false;
  if (r.last_sent === today) return false;
  // automatic ones: 9 days, 3 days and 1 day before a booked day (a day booked later gets only what is left)
  if (r.auto) return bkDays().some((n) => days.includes(addDays(today, n)));
  if (r.day_before && days.includes(addDays(today, 1))) return true;
  if (!r.last_sent) return true;
  return daysBetween(r.last_sent, today) >= Math.max(1, r.every_days);
}

export function dayLabel(d: string): string {
  const t = new Date(`${d}T12:00:00Z`);
  return `${MONTHS[t.getUTCMonth()]} ${t.getUTCDate()} d. (${WEEKDAYS[t.getUTCDay()]})`;
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

// what is known about a booked day: the event the person was booked for (name, place), the agreed start time and
// the comment marked „į laišką“ (contact_calls.work_time / mail_note), and the person's places in events' crews
// that day (phase, start time, position) – read from the events at the moment the letter is sent
export type Role = { phase: string; time?: string; pos?: string; ev?: string };
export type DayFacts = { name?: string; place?: string; time?: string; note?: string; roles?: Role[] };
export type DayInfo = Record<string, DayFacts>;

// a link that adds the day to the person's Google Calendar (an all-day entry)
export function gcalLink(d: string, info: DayFacts = {}): string {
  const ymd = (x: string) => x.replace(/-/g, "");
  const t0 = info.time || info.roles?.find((r) => r.time)?.time || "";
  const hm = t0 ? t0.replace(":", "") + "00" : "";
  const end = hm ? String((Number(t0.slice(0, 2)) + 4) % 24).padStart(2, "0") + t0.slice(3, 5) + "00" : "";
  const endDay = hm && Number(t0.slice(0, 2)) + 4 >= 24 ? addDays(d, 1) : d;
  const q = new URLSearchParams({
    action: "TEMPLATE",
    text: info.name ? `Event Solutions – ${info.name}` : "Event Solutions – darbo diena",
    dates: hm ? `${ymd(d)}T${hm}/${ymd(endDay)}T${end}` : `${ymd(d)}/${ymd(addDays(d, 1))}`,
    ...(hm ? { ctz: TIME_ZONE } : {}),
    details: "Darbo diena su Event Solutions.",
    ...(info.place ? { location: info.place } : {}),
  });
  return `https://calendar.google.com/calendar/render?${q.toString().replace("%2F", "/")}`;
}

function dayItem(d: string, today: string, info: DayInfo, when: boolean): string {
  const i = info[d] ?? {};
  const extra = [i.name, i.place].filter(Boolean).join(", ");
  const tag = !when ? "" : d === today ? " — šiandien" : d === addDays(today, 1) ? " — rytoj" : d === addDays(today, 3) ? " — po 3 dienų" : d === addDays(today, 9) ? " — po 9 dienų" : "";
  const multi = new Set((i.roles ?? []).map((r) => r.ev).filter(Boolean)).size > 1;
  const roles = (i.roles ?? []).map((r) => `<div style="margin:2px 0;">${escapeHtml(r.phase)}${r.time ? ` – <b>${escapeHtml(r.time)}</b>` : ""}${r.pos ? ` · ${escapeHtml(r.pos)}` : ""}${multi && r.ev ? ` <span style="color:#555;">(${escapeHtml(r.ev)})</span>` : ""}</div>`).join("");
  const time = i.time ? `<div style="margin:2px 0;">Darbų pradžia: <b>${escapeHtml(i.time)}</b></div>` : "";
  const note = i.note ? `<div style="margin:4px 0;padding:6px 10px;background:#fff8e1;border-left:3px solid #f5a623;white-space:pre-wrap;"><b>Sutarta:</b> ${escapeHtml(i.note)}</div>` : "";
  return `<li style="margin:8px 0;"><b>${escapeHtml(dayLabel(d))}</b>${tag}${extra ? ` <span style="color:#555;">(${escapeHtml(extra)})</span>` : ""}<br>` +
    time + roles + note +
    `<a href="${escapeHtml(gcalLink(d, i))}" style="color:#1a73e8;font-size:13px;">📅 Pridėti į Google kalendorių</a></li>`;
}

export function buildEmail(r: Reminder, c: Contact | null, today: string, info: DayInfo = {}) {
  const days = upcoming(r, today);
  const first = (c?.first ?? "").trim();
  const tomorrow = days.includes(addDays(today, 1));
  const subject = days.length === 1
    ? `Priminimas: ${tomorrow ? "rytoj " : ""}dirbate su Event Solutions ${dayLabel(days[0])}`
    : `Priminimas: jūsų darbo dienos su Event Solutions (${days.length})`;
  const list = days.map((d) => dayItem(d, today, info, true)).join("");
  const who = r.created_by_name ? escapeHtml(r.created_by_name) : "Event Solutions";
  const html = `<div style="font-family:Arial,sans-serif;font-size:14px;color:#222;line-height:1.5;">
    <p>Sveiki${first ? ", " + escapeHtml(first) : ""},</p>
    <p>primename, kad esate užsiregistravę dirbti su Event Solutions šiomis dienomis:</p>
    <ul style="padding-left:18px;">${list}</ul>
    ${bkNote(r) ? `<p style="white-space:pre-wrap;">${escapeHtml(bkNote(r))}</p>` : ""}
    <p>Jei planai pasikeitė — atsakykite į šį laišką arba susisiekite su ${who}.</p>
    <p style="color:#777;font-size:12px;margin-top:18px;">Event Solutions · automatinis priminimas</p>
  </div>`;
  return { subject: r.auto ? remTpl(BK.title, subject) : subject, html };
}

async function db(path: string, init: RequestInit = {}): Promise<Response> {
  const key = env("SUPABASE_SERVICE_ROLE_KEY");
  const res = await fetch(`${env("SUPABASE_URL")}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", ...(init.headers ?? {}) },
  });
  if (!res.ok) throw new Error(`Database ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return res;
}

async function contactOf(id: string): Promise<Contact | null> {
  const rows = (await (await db(`contacts?select=data&id=eq.${encodeURIComponent(id)}`)).json()) as { data: Contact }[];
  return rows[0]?.data ?? null;
}

// a day's info: the events the person agreed to work (their newest „Sutiko“ / „Kita“ mark of the day, with its
// agreed time and the comment marked for the letter), and where the person stands in the events' crews that day
const norm = (x: string) => String(x ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim();
const HM = (x: string) => { const m = String(x ?? "").match(/(\d{1,2})[:.](\d{2})/); return m && +m[1] < 24 ? String(+m[1]).padStart(2, "0") + ":" + m[2] : ""; };
type Ev = { name?: string; title?: string; kind?: string; location?: string; venue?: string; date?: string; dateEnd?: string; deletedAt?: string; handoverId?: string; status?: string;
  times?: { label?: string; time?: string }[]; crew?: { title?: string; note?: string; entries?: { pos?: string; person?: string; status?: string }[] }[] };
function evDays(e: Ev): string[] {
  const a = String(e.date ?? "").slice(0, 10), b0 = String(e.dateEnd ?? "").slice(0, 10), b = b0 > a ? b0 : a, out: string[] = [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(a)) return out;
  for (let d = a, n = 0; d <= b && n < 62; d = addDays(d, 1), n++) out.push(d);
  return out;
}
// a crew block's day from its note („17 d. 10:00–14:00“), the same way the app reads it
function grpDay(e: Ev, note: string): string {
  const m = /(\d{1,2})\s*d\.?/i.exec(note); const base = String(e.date ?? "").slice(0, 10);
  if (!m || !base) return "";
  let y = +base.slice(0, 4), mo = +base.slice(5, 7); const bd = +base.slice(8, 10), dd = +m[1];
  if (dd < bd - 15) { mo++; if (mo > 12) { mo = 1; y++; } } else if (dd > bd + 15) { mo--; if (mo < 1) { mo = 12; y--; } }
  return `${y}-${String(mo).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
}
export function crewRoles(e: Ev, who: string[]): { day: string; role: Role }[] {
  const out: { day: string; role: Role }[] = [];
  const days = evDays(e); if (!days.length) return out;
  const lab = (re: RegExp) => (e.times ?? []).filter((t) => HM(t.time ?? "") && re.test(norm(t.label ?? ""))).map((t) => HM(t.time ?? "")).sort();
  const mont = (e.times ?? []).filter((t) => HM(t.time ?? "") && /sandel|isvaz|lokacij|montav/.test(norm(t.label ?? "")) && !/demont/.test(norm(t.label ?? ""))).map((t) => HM(t.time ?? "")).sort()[0] ?? "";
  const evName = (e.kind === "work" ? e.title : e.name) || "";
  for (const g of e.crew ?? []) {
    const t = norm(g.title ?? ""), note = String(g.note ?? "");
    const mine = (g.entries ?? []).filter((x) => x.status !== "negali" && who.includes(norm(x.person ?? "")));
    if (!mine.length) continue;
    const dem = /demont/.test(t), mon = !dem && /montav/.test(t);
    const phase = dem ? "Demontažas" : mon ? "Montažas" : /budi/.test(t) ? "Budėjimas renginyje" : /operator/.test(t) ? "Darbas renginyje (operatorius)" : /rusiav/.test(t) ? "Daiktų rūšiavimas" : "Darbas renginyje";
    const own = HM(note.replace(/\d{1,2}\s*d\.?/i, " "));
    const time = own || (dem ? lab(/demont/)[0] : mon ? mont : lab(/pradzi/)[0]) || "";
    const gd = grpDay(e, note);
    const at = gd ? [gd] : dem ? [days[days.length - 1]] : mon && /pries/.test(t) ? [addDays(days[0], -1)] : mon ? [days[0]] : days;
    for (const d of at) for (const x of mine) out.push({ day: d, role: { phase, time: time || undefined, pos: String(x.pos ?? "").trim() || undefined, ev: evName || undefined } });
  }
  return out;
}
async function dayInfo(r: Reminder, c: Contact | null = null): Promise<DayInfo> {
  const out: DayInfo = {};
  const days = upcoming(r, todayInVilnius());
  try {
    let marks: { for_date: string; event_id: string | null; outcome: string; work_time?: string | null; mail_note?: string | null }[];
    try {
      marks = await (await db(`contact_calls?select=for_date,event_id,outcome,work_time,mail_note,called_at&contact_id=eq.${encodeURIComponent(r.contact_id)}&outcome=in.(sutiko,placiau)&order=called_at.desc`)).json();
    } catch {   // before people7.sql
      marks = await (await db(`contact_calls?select=for_date,event_id,outcome,called_at&contact_id=eq.${encodeURIComponent(r.contact_id)}&outcome=eq.sutiko&order=called_at.desc`)).json();
    }
    const byDay = new Map<string, typeof marks[number]>();
    marks.forEach((m) => { const d = String(m.for_date).slice(0, 10); if (!byDay.has(d)) byDay.set(d, m); });
    byDay.forEach((m, d) => {
      out[d] = { ...(m.work_time ? { time: HM(m.work_time) || m.work_time } : {}), ...(m.mail_note && String(m.mail_note).trim() ? { note: String(m.mail_note).trim() } : {}) };
    });
    const ids = [...new Set([...byDay.values()].map((m) => m.event_id).filter(Boolean) as string[])];
    if (ids.length) {
      const evs = (await (await db(`events?select=id,data&id=in.(${ids.map((x) => `"${x.replace(/"/g, "")}"`).join(",")})`)).json()) as { id: string; data: Ev }[];
      const m = new Map(evs.map((e) => [e.id, e.data ?? {}]));
      byDay.forEach((x, d) => {
        const e = x.event_id ? m.get(x.event_id) : null; if (!e) return;
        out[d] = { ...out[d], name: (e.kind === "work" ? e.title : e.name) || undefined, place: e.location || e.venue || undefined };
      });
    }
    // the person's places in the crews of the events on these days (as the events are now)
    const who = [norm(`${c?.first ?? ""} ${c?.last ?? ""}`), norm(`${c?.last ?? ""} ${c?.first ?? ""}`)].filter((x) => x.includes(" "));
    if (who.length && days.length) {
      const from = addDays(days[0], -40), to = addDays(days[days.length - 1], 1);
      const evs = (await (await db(`events?select=id,data&data->>date=gte.${from}&data->>date=lte.${to}`)).json()) as { id: string; data: Ev }[];
      for (const { data: e } of evs) {
        if (!e || e.deletedAt || e.handoverId || e.status === "cancel") continue;
        for (const { day, role } of crewRoles(e, who)) {
          if (!days.includes(day)) continue;
          const o = out[day] = out[day] ?? {};
          (o.roles = o.roles ?? []).push(role);
          if (!o.name && role.ev) { o.name = role.ev; o.place = o.place || e.location || e.venue || undefined; }
        }
      }
      const order = (p: string) => p === "Montažas" ? 0 : p === "Demontažas" ? 2 : 1;
      Object.values(out).forEach((o) => o.roles?.sort((a, b) => order(a.phase) - order(b.phase) || String(a.time ?? "").localeCompare(String(b.time ?? ""))));
    }
  } catch (err) {
    console.error("day info:", err);
  }
  return out;
}

async function patch(id: string, body: Record<string, unknown>) {
  await db(`booking_reminders?id=eq.${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify(body),
  });
}

export function buildConfirm(r: Reminder, c: Contact | null, today: string, info: DayInfo = {}) {
  const days = upcoming(r, today);
  const first = (c?.first ?? "").trim();
  const who = r.created_by_name ? escapeHtml(r.created_by_name) : "Event Solutions";
  const subject = days.length === 1
    ? `Patvirtinta: dirbate su Event Solutions ${dayLabel(days[0])}`
    : `Patvirtinta: jūsų darbo dienos su Event Solutions (${days.length})`;
  const list = days.map((d) => dayItem(d, today, info, false)).join("");
  const html = `<div style="font-family:Arial,sans-serif;font-size:14px;color:#222;line-height:1.5;">
    <p>Sveiki${first ? ", " + escapeHtml(first) : ""},</p>
    <p>ačiū, kad sutikote dirbti su Event Solutions. Jūsų darbo dienos:</p>
    <ul style="padding-left:18px;">${list}</ul>
    ${bkNote(r) ? `<p style="white-space:pre-wrap;">${escapeHtml(bkNote(r))}</p>` : ""}
    ${bkWhen() ? `<p>${escapeHtml(bkWhen())}</p>` : ""}
    <p>Jei planai pasikeitė — atsakykite į šį laišką arba susisiekite su ${who}.</p>
    <p style="color:#777;font-size:12px;margin-top:18px;">Event Solutions · automatinis laiškas</p>
  </div>`;
  return { subject: r.auto ? remTpl(BK.title, subject) : subject, html };
}

// the person, and for automatic ones a copy to whoever booked them
function copyTo(r: Reminder): string[] {
  const cc = (r.reply_to ?? "").trim().toLowerCase();
  return r.auto && BK.copy !== false && cc && cc !== r.email.trim().toLowerCase() ? [cc] : [];
}

// every booking letter (confirmation and reminders) also goes to the office as a copy
const ALWAYS_CC = ["indre@eventsolutions.lt"];

async function sendEmail(to: string, subject: string, html: string, replyTo: string | null, ccIn: string[] = []): Promise<void> {
  const self = to.trim().toLowerCase();
  const cc = [...new Set([...ccIn, ...ALWAYS_CC].map((x) => x.trim().toLowerCase()))].filter((x) => x && x !== self);
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env("RESEND_API_KEY")}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: Deno.env.get("REMINDER_FROM") || DEFAULT_FROM,
      to: [to],
      ...(cc.length ? { cc } : {}),
      subject,
      html,
      ...(replyTo ? { reply_to: replyTo } : {}),
    }),
  });
  if (!res.ok) throw new Error(`Resend ${res.status}: ${(await res.text()).slice(0, 300)}`);
}

async function deliver(r: Reminder, today: string) {
  const c = await contactOf(r.contact_id);
  const { subject, html } = buildEmail(r, c, today, await dayInfo(r, c));
  await sendEmail(r.email, subject, html, r.reply_to, copyTo(r));
  await patch(r.id, { last_sent: today, sent_count: (r.sent_count ?? 0) + 1, last_error: null });
}

async function editor(req: Request): Promise<boolean> {
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token || token.split(".").length !== 3) return false;
  const res = await fetch(`${env("SUPABASE_URL")}/auth/v1/user`, {
    headers: { apikey: env("SUPABASE_SERVICE_ROLE_KEY"), Authorization: `Bearer ${token}` },
  });
  if (!res.ok) return false;
  const user = await res.json();
  if (!user?.id) return false;
  const profiles = (await (await db(`profiles?select=role&id=eq.${encodeURIComponent(user.id)}`)).json()) as { role: string }[];
  const role = profiles[0]?.role;
  if (!role) return false;
  if (role === "admin") return true;
  const perms = (await (await db(
    `role_permissions?select=can_edit&section=eq.people&role=eq.${encodeURIComponent(role)}`,
  )).json()) as { can_edit: boolean }[];
  return !!perms[0]?.can_edit;
}

async function runScheduled() {
  const today = todayInVilnius();
  const hour = hourInVilnius();
  const rows = (await (await db("booking_reminders?select=*&active=eq.true")).json()) as Reminder[];
  const sent: unknown[] = [];
  for (const r of rows) {
    if (BK.off) break;   // Admin → Priminimai: turned off
    if (!upcoming(r, today).length) {
      await patch(r.id, { active: false });
      continue;
    }
    if (!isDue(r, today, hour)) continue;
    try {
      await deliver(r, today);
      sent.push({ id: r.id, to: r.email });
    } catch (err) {
      console.error(`Reminder ${r.id} failed:`, err);
      await patch(r.id, { last_error: String(err).slice(0, 300) }).catch(() => {});
      sent.push({ id: r.id, error: String(err) });
    }
  }
  return { v: VERSION, date: today, hour, checked: rows.length, sent };
}

if (import.meta.main) Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed, use POST" }, 405);
  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch { /* empty body = scheduled run */ }
  try {
    try { const c = (await (await db("app_config?select=value&key=eq.reminders")).json()) as { value: Record<string, RemOne> }[]; BK = c[0]?.value?.booking ?? {}; } catch { BK = {}; }
    if (body?.mode === "confirm") {
      if (!(await editor(req))) return json({ error: "Neturi teisės redaguoti „Žmonės“ skilties." }, 403);
      const id = String(body.id ?? "");
      const rows = (await (await db(`booking_reminders?select=*&id=eq.${encodeURIComponent(id)}`)).json()) as Reminder[];
      const r = rows[0];
      if (!r) return json({ error: "Priminimas nerastas." }, 404);
      const today = todayInVilnius();
      if (!upcoming(r, today).length) return json({ error: "Visos dienos jau praėjo." }, 400);
      if (BK.off) return json({ sent: false, off: true });
      const c = await contactOf(r.contact_id);
      const { subject, html } = buildConfirm(r, c, today, await dayInfo(r, c));
      await sendEmail(r.email, subject, html, r.reply_to, copyTo(r));
      await patch(r.id, { sent_count: (r.sent_count ?? 0) + 1, last_error: null });
      return json({ sent: true, to: r.email, cc: copyTo(r) });
    }
    if (body?.mode === "send") {
      if (!(await editor(req))) return json({ error: "Neturi teisės redaguoti „Žmonės“ skilties." }, 403);
      const id = String(body.id ?? "");
      const rows = (await (await db(`booking_reminders?select=*&id=eq.${encodeURIComponent(id)}`)).json()) as Reminder[];
      const r = rows[0];
      if (!r) return json({ error: "Priminimas nerastas." }, 404);
      const today = todayInVilnius();
      if (!upcoming(r, today).length) return json({ error: "Visos priminimo dienos jau praėjo." }, 400);
      await deliver(r, today);
      return json({ sent: true, to: r.email });
    }
    const secret = Deno.env.get("CRON_SECRET");
    if (!secret || req.headers.get("x-cron-secret") !== secret) return json({ error: "Unauthorized" }, 401);
    return json(await runScheduled());
  } catch (err) {
    console.error(err);
    const message = err instanceof Error ? err.message : String(err);
    const shown = /is not configured|^Resend \d+|^Database \d+/.test(message) ? message : "Nepavyko išsiųsti priminimo";
    return json({ error: shown }, 500);
  }
});
