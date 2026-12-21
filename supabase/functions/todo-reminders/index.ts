// =====================================================================
// todo-reminders: emails for the shared to-do list (todos.html)
//
// Actions (POST JSON):
//   { action: "tagged", todo_id, app_url }
//       A signed-in teammate just added a to-do for someone else. That
//       person gets one email: who tagged them, what, and when it's due.
//       Sent once per to-do (tagged_sent_at).
//   { action: "daily", app_url }  (header x-todo-key = the vault secret
//       'todo_reminder_key', checked by todo_key_ok())
//       Weekdays at 7 AM Arizona time (supabase/23_todos.sql). Everyone
//       with open to-dos that are overdue, due today or tomorrow, or have
//       no due date gets one email listing them.
//
// Deploy with "Verify JWT" off (the daily check has no user).
// Secrets: the same GMAIL_APP_PASSWORD (and optional GMAIL_USER, APP_URL)
// as send-report. Phone notifications also need VAPID_PUBLIC_KEY and
// VAPID_PRIVATE_KEY, as function secrets or in the database vault
// (supabase/26_push_keys.sql); without them only the emails go.
// =====================================================================
import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import nodemailer from "npm:nodemailer@6.9.16";
import webpush from "npm:web-push@3.6.7";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-todo-key",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });
const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function serviceKey(): string {
  try {
    const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}");
    if (keys && keys.default) return keys.default;
  } catch (_) { /* fall back */ }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
}
function baseUrl(given: unknown): string {
  let u = Deno.env.get("APP_URL") || String(given || "");
  if (!/^https:\/\/[^/]+\//.test(u) && !/^http:\/\/localhost[:/]/.test(u)) u = "https://harmony-horticulture.github.io/report-builder/";
  if (!u.endsWith("/")) u += "/";
  return u;
}
function mailer() {
  const pass = (Deno.env.get("GMAIL_APP_PASSWORD") || "").replace(/\s+/g, "");
  if (!pass) return null;
  const mailbox = Deno.env.get("GMAIL_USER") || "accounting@harmonyhorticulture.com";
  return { mailbox, transport: nodemailer.createTransport({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user: mailbox, pass } }) };
}
// Today in Arizona (no daylight saving: UTC-7)
const azToday = () => new Date(Date.now() - 7 * 3600e3).toISOString().slice(0, 10);
const nice = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
};
// deno-lint-ignore no-explicit-any
function when(t: any, today: string): string {
  if (!t.due_date) return "No due date";
  if (t.due_date < today) return `Overdue: was due ${nice(t.due_date)}`;
  if (t.due_date === today) return "Due today";
  return `Due ${nice(t.due_date)}`;
}

function page(app: string, title: string, intro: string, rows: string, button: string) {
  return `<!DOCTYPE html><html><body style="margin:0;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F2F2F2;padding:24px 12px;font-family:Montserrat,Arial,Helvetica,sans-serif;color:#1A1A1A;"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#FFFFFF;border-radius:10px;overflow:hidden;">
  <tr><td style="padding:24px 28px 18px;border-bottom:3px solid #8AC641;"><img src="${esc(app)}assets/logo.png" width="150" alt="Harmony Horticulture" style="display:block;width:150px;height:auto;border:0;"></td></tr>
  <tr><td style="padding:24px 28px 8px;">
    <h1 style="margin:0 0 14px;color:#5F351B;font-size:22px;font-weight:300;letter-spacing:1px;text-transform:uppercase;">${esc(title)}</h1>
    <p style="margin:0 0 16px;font-size:15px;line-height:1.5;">${intro}</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:0 0 20px;">${rows}</table>
    <p style="margin:0 0 24px;"><a href="${esc(app)}todos.html" style="display:inline-block;background:#009344;color:#FFFFFF;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:8px;">${esc(button)}</a></p>
  </td></tr>
  <tr><td style="padding:0 28px 22px;"><div style="border-top:2px solid #8AC641;padding-top:10px;font-size:11px;color:#595959;">Harmony Horticulture</div></td></tr>
</table></td></tr></table></body></html>`;
}
// deno-lint-ignore no-explicit-any
function row(t: any, today: string) {
  const late = t.due_date && t.due_date < today;
  return `<tr><td style="padding:10px 0;border-top:1px solid #E5E5E5;font-size:14px;line-height:1.45;">
    ${t.kind === "proposal" ? `<span style="display:inline-block;background:#FDE7F1;color:#A3125A;font-size:11px;font-weight:700;padding:2px 8px;border-radius:10px;margin-right:6px;">PROPOSAL TO REVIEW</span>` : ""}<strong style="color:#5F351B;">${esc(t.title)}</strong><br>
    <span style="color:${late ? "#A3125A" : "#595959"};font-size:13px;">${esc(when(t, today))}${t.created_by_name ? ` · from ${esc(t.created_by_name)}` : ""}</span>
    ${t.notes ? `<br><span style="color:#595959;font-size:13px;">${esc(String(t.notes).slice(0, 300))}</span>` : ""}
    ${/^https:\/\//.test(t.link || "") ? `<br><a href="${esc(t.link)}" style="color:#009344;font-size:13px;">Open the link</a>` : ""}
  </td></tr>`;
}

// Phone notifications to every device the person turned them on for.
// Devices that are gone (unsubscribed, app deleted) are removed.
// deno-lint-ignore no-explicit-any
async function pushTo(admin: any, userId: string, msg: Record<string, unknown>, mailbox: string) {
  let pub = Deno.env.get("VAPID_PUBLIC_KEY"), priv = Deno.env.get("VAPID_PRIVATE_KEY");
  if (!pub || !priv) {
    // Or kept in the database vault (supabase/26_push_keys.sql)
    const { data: k } = await admin.rpc("push_vapid_keys");
    const row = Array.isArray(k) ? k[0] : k;
    if (row) { pub = row.public_key; priv = row.private_key; }
  }
  if (!pub || !priv) return 0;
  const { data: subs } = await admin.from("push_subscriptions").select("id, endpoint, p256dh, auth").eq("user_id", userId);
  let sent = 0;
  for (const s of subs || []) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(msg),
        { vapidDetails: { subject: "mailto:" + mailbox, publicKey: pub, privateKey: priv }, TTL: 86400 });
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await admin.from("push_subscriptions").delete().eq("id", s.id);
      else console.error("push", (e as Error).message);
    }
  }
  return sent;
}
// deno-lint-ignore no-explicit-any
async function openCount(admin: any, userId: string) {
  const { count } = await admin.from("todos").select("id", { count: "exact", head: true }).is("done_at", null).eq("assigned_to", userId);
  return count || 0;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch (_) { return json({ error: "Bad request" }, 400); }
  const url = Deno.env.get("SUPABASE_URL")!;
  const admin = createClient(url, serviceKey(), { auth: { persistSession: false } });
  const app = baseUrl(body.app_url);
  const today = azToday();
  const m = mailer();
  if (!m) return json({ error: "Email isn't set up (GMAIL_APP_PASSWORD)." }, 500);

  if (body.action === "tagged") {
    const auth = req.headers.get("Authorization") || "";
    const asCaller = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
    // The caller must be able to see this to-do (an active teammate)
    const { data: t } = await asCaller.from("todos").select("*").eq("id", String(body.todo_id || "")).maybeSingle();
    if (!t) return json({ error: "To-do not found." }, 404);
    if (!t.assigned_to || t.tagged_sent_at || t.assigned_to === t.created_by) return json({ ok: true, sent: false });
    const { data: claimed } = await admin.from("todos").update({ tagged_sent_at: new Date().toISOString() }).eq("id", t.id).is("tagged_sent_at", null).select("id");
    if (!claimed || !claimed.length) return json({ ok: true, sent: false });
    const { data: p } = await admin.from("profiles").select("email, full_name, active").eq("id", t.assigned_to).maybeSingle();
    if (!p || !p.active || !EMAIL.test(p.email || "")) return json({ ok: true, sent: false });
    const first = String(p.full_name || "").split(" ")[0];
    const from = t.created_by_name || "A teammate";
    const what = t.kind === "proposal" ? "a proposal to review" : "a to-do";
    await m.transport.sendMail({
      from: { name: "Harmony Horticulture", address: m.mailbox }, to: p.email,
      subject: `${from} tagged you: ${t.title}`,
      html: page(app, t.kind === "proposal" ? "Proposal to review" : "New to-do", `Hi ${esc(first || "there")}, ${esc(from)} tagged you on ${what}.`, row(t, today), "Open my to-dos"),
    });
    let pushed = 0;
    try {
      pushed = await pushTo(admin, t.assigned_to, {
        title: `${from} tagged you${t.kind === "proposal" ? ": proposal to review" : ""}`,
        body: `${t.title}${t.due_date ? " · " + when(t, today) : ""}`, url: "todos.html#mine", tag: "todo-" + t.id, count: await openCount(admin, t.assigned_to),
      }, m.mailbox);
    } catch (e) { console.error("push tagged", (e as Error).message); }
    return json({ ok: true, sent: true, pushed });
  }

  if (body.action === "daily") {
    const { data: okKey } = await admin.rpc("todo_key_ok", { p_key: req.headers.get("x-todo-key") || "" });
    if (!okKey) return json({ error: "Not allowed." }, 403);
    const tomorrow = new Date(Date.parse(today + "T00:00:00Z") + 864e5).toISOString().slice(0, 10);
    const { data: list } = await admin.from("todos").select("*").is("done_at", null).not("assigned_to", "is", null);
    // deno-lint-ignore no-explicit-any
    const by: Record<string, any[]> = {};
    for (const t of list || []) if (!t.due_date || t.due_date <= tomorrow) (by[t.assigned_to] = by[t.assigned_to] || []).push(t);
    let sent = 0;
    for (const [uid, items] of Object.entries(by)) {
      const { data: p } = await admin.from("profiles").select("email, full_name, active, role").eq("id", uid).maybeSingle();
      if (!p || !p.active || p.role === "marketing" || !EMAIL.test(p.email || "")) continue;
      items.sort((a, b) => String(a.due_date || "9999").localeCompare(String(b.due_date || "9999")));
      const late = items.filter((t) => t.due_date && t.due_date < today).length;
      const first = String(p.full_name || "").split(" ")[0];
      try {
        await m.transport.sendMail({
          from: { name: "Harmony Horticulture", address: m.mailbox }, to: p.email,
          subject: `Your to-dos today: ${items.length}${late ? ` (${late} overdue)` : ""}`,
          html: page(app, "Your to-dos today", `Good morning ${esc(first || "")}. Here's what's on your list${late ? `, including ${late} overdue` : ""}.`, items.map((t) => row(t, today)).join(""), "Open my to-dos"),
        });
        sent++;
      } catch (e) { console.error("todo daily", uid, (e as Error).message); }
      try {
        await pushTo(admin, uid, { title: `Your to-dos today: ${items.length}`, body: late ? `${late} overdue. Tap to open your list.` : "Tap to open your list.", url: "todos.html#mine", tag: "todo-daily", count: items.length }, m.mailbox);
      } catch (e) { console.error("push daily", uid, (e as Error).message); }
    }
    return json({ ok: true, sent });
  }
  return json({ error: "Unknown action" }, 400);
});
