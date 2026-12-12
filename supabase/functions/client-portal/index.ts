// =====================================================================
// client-portal: emails clients a branded sign-in link to the client
// portal (portal.html), where they see every report sent to them.
// Clients never choose a password: each link signs them in on that
// phone or computer, and they stay signed in there.
//
// Actions (POST JSON):
//   { action: "invite", client_id, email, full_name, app_url }
//       Admins only. Gives this email access to that client's reports
//       and emails a "See your reports" link.
//   { action: "decide", report_id, item_id, decision, note, item_text, app_url }
//       A signed-in client approves or declines an item that needs the
//       owner's approval (decision "" takes the answer back). The
//       consultant, Kasey and accounting get ONE email per sitting with
//       every answer: right away once nothing on the report is waiting,
//       otherwise after 10 quiet minutes (see "digest").
//   { action: "digest" }  (header x-digest-key = the vault secret
//       'approval_digest_key', checked by approval_digest_key_ok())
//       The 5-minute check (supabase/15_approval_digest.sql) sends the
//       summaries for owners who stopped answering.
//   { action: "link", email, app_url }
//       Anyone (the portal's sign-in page). If the email has client
//       access, emails a fresh sign-in link; the answer is the same
//       either way, so it can't be used to find out who's a client.
//       At most one email per address every 2 minutes.
//
// Deploy with "Verify JWT" off (clients aren't signed in yet).
// Secrets: the same GMAIL_APP_PASSWORD (and optional GMAIL_USER and
// APP_URL, REPORT_CC) as send-report.
// =====================================================================
import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import nodemailer from "npm:nodemailer@6.9.16";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });
const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const RESEND_SECONDS = 120;

function serviceKey(): string {
  try {
    const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}");
    if (keys && keys.default) return keys.default;
  } catch (_) { /* fall back */ }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
}

// Only addresses under the app's own site are accepted for links
function baseUrl(given: unknown): string {
  let u = Deno.env.get("APP_URL") || String(given || "");
  if (!/^https:\/\/[^/]+\//.test(u) && !/^http:\/\/localhost[:/]/.test(u)) return "";
  if (!u.endsWith("/")) u += "/";
  return u;
}

function mailer() {
  const pass = (Deno.env.get("GMAIL_APP_PASSWORD") || "").replace(/\s+/g, "");
  if (!pass) return null;
  const mailbox = Deno.env.get("GMAIL_USER") || "accounting@harmonyhorticulture.com";
  return { mailbox, transport: nodemailer.createTransport({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user: mailbox, pass } }) };
}

// Items on a report still waiting for the owner's answer
// deno-lint-ignore no-explicit-any
function waitingCount(content: any, answered: { item_id: string }[]): number {
  const done = new Set(answered.map((a) => a.item_id));
  const keys = new Set<string>();
  for (const sec of Object.values(content || {}) as any[]) {
    for (const it of (sec && Array.isArray(sec.items) ? sec.items : [])) {
      const key = String(it.from || it.id);
      if (it.approval === "yes" && it.status !== "done" && !it.owner_decision && !done.has(key)) keys.add(key);
    }
  }
  return keys.size;
}

// The owner's answers on one report, in one email to the consultant who
// wrote it, copied to Kasey and accounting (REPORT_CC, same as reports).
// Claims the unsent answers first, so an answer is never emailed twice.
// deno-lint-ignore no-explicit-any
async function sendSummary(admin: any, reportId: string, app: string) {
  const m = mailer();
  if (!m) return;
  const { data: rows, error: ce } = await admin.from("report_approvals").update({ notified_at: new Date().toISOString() })
    .eq("report_id", reportId).is("notified_at", null).select("item_id, item_text, decision, note, decided_name, decided_at, decided_by");
  if (ce) console.error("approval summary: claim", ce.message);
  if (!rows || !rows.length) return;
  try {
    const { data: r } = await admin.from("reports").select("id, consultant, property, client_name, type_name, report_date, user_id").eq("id", reportId).maybeSingle();
    if (!r) return;
    let to = String(r.consultant?.email || "").trim().toLowerCase();
    if (!EMAIL.test(to) && r.user_id) {
      const { data: p } = await admin.from("profiles").select("email").eq("id", r.user_id).maybeSingle();
      to = String(p?.email || "").trim().toLowerCase();
    }
    const cc = [...new Set((Deno.env.get("REPORT_CC") || "kasey@harmonyhorticulture.com, accounting@harmonyhorticulture.com")
      .split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter((x) => EMAIL.test(x)))].filter((x) => x !== to);
    if (!EMAIL.test(to)) { to = cc.shift() || ""; }
    if (!to) return;
    // deno-lint-ignore no-explicit-any
    const list = (rows as any[]).sort((a, b) => String(a.decided_at).localeCompare(String(b.decided_at)));
    const ok = list.filter((x) => x.decision === "approved"), no = list.filter((x) => x.decision !== "approved");
    const name = list.map((x) => x.decided_name).find((x) => x) || "The owner";
    let replyTo = "";
    const by = list.map((x) => x.decided_by).find((x) => x);
    if (by) { const { data: cl } = await admin.from("client_logins").select("email").eq("user_id", by).limit(1).maybeSingle(); replyTo = cl?.email || ""; }
    const property = r.property || r.client_name;
    const n = (k: number) => `${k} ${k === 1 ? "item" : "items"}`;
    const all = (k: number, w: string) => (k === 1 ? w[0].toUpperCase() + w.slice(1) : k === 2 ? `Both ${w}` : `All ${k} ${w}`);
    const status = !no.length ? all(ok.length, "approved") : !ok.length ? all(no.length, "declined") : `${ok.length} approved, ${no.length} declined`;
    const lead = !no.length ? `${name} approved ${ok.length === 1 ? "this item" : `all ${ok.length} items`}.` : !ok.length ? `${name} declined ${no.length === 1 ? "this item" : `all ${no.length} items`}.` : `${name} approved ${n(ok.length)} and declined ${n(no.length)}.`;
    const row = (x: any) => {
      const yes = x.decision === "approved";
      return `<tr><td style="padding:10px 12px;border-bottom:1px solid #EEEEEE;vertical-align:top;width:110px;"><span style="display:inline-block;padding:3px 10px;border-radius:999px;font-size:12px;font-weight:700;color:#FFFFFF;background:${yes ? "#009344" : "#F065A5"};">${yes ? "&#10003; Approved" : "&#10005; Declined"}</span></td>
<td style="padding:10px 12px;border-bottom:1px solid #EEEEEE;font-size:15px;line-height:1.5;">${esc(x.item_text || "(item)")}${x.note ? `<div style="margin-top:4px;font-size:13px;color:#595959;"><b>Note:</b> ${esc(x.note)}</div>` : ""}</td></tr>`;
    };
    const html = `<!DOCTYPE html><html><body style="margin:0;padding:0;background:#F2F2F2;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F2F2F2;padding:24px 12px;font-family:Montserrat,Arial,Helvetica,sans-serif;color:#1A1A1A;"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#FFFFFF;border-radius:10px;overflow:hidden;">
  <tr><td style="padding:24px 28px 18px;border-bottom:3px solid #8AC641;"><img src="${esc(app)}assets/logo.png" width="150" alt="Harmony Horticulture" style="display:block;width:150px;height:auto;border:0;"></td></tr>
  <tr><td style="padding:28px 28px 8px;">
    <p style="margin:0 0 6px;color:#F065A5;font-size:12px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;">Owner answer &middot; ${esc(status)}</p>
    <h1 style="margin:0 0 18px;color:#5F351B;font-size:22px;font-weight:300;letter-spacing:1px;text-transform:uppercase;">${esc(property)}</h1>
    <p style="margin:0 0 16px;font-size:15px;line-height:1.55;"><b>${esc(lead)}</b> From the ${esc(r.type_name)} of ${esc(r.report_date)}:</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:0 0 18px;">${[...no, ...ok].map(row).join("")}</table>
    ${no.length ? `<p style="margin:0 0 14px;font-size:14px;line-height:1.5;">For a decline, read the note and follow up with the owner.</p>` : ""}
    ${ok.length ? `<p style="margin:0 0 14px;font-size:14px;line-height:1.5;">Approved work can be scheduled.</p>` : ""}
    <p style="margin:0 0 22px;font-size:13px;color:#595959;">Every answer is on the report's review screen in <a href="${esc(app)}#/review/${esc(r.id)}" style="color:#009344;">Reports</a>. Reply to this email to reach the owner.</p>
  </td></tr>
  <tr><td style="padding:0 28px 22px;"><div style="border-top:2px solid #8AC641;padding-top:10px;font-size:11px;color:#595959;">Harmony Horticulture</div></td></tr>
</table></td></tr></table></body></html>`;
    const text = `${lead}\nFrom the ${r.type_name} for ${property} (${r.report_date}):\n\n${[...no, ...ok].map((x) => `${x.decision === "approved" ? "APPROVED" : "DECLINED"}: ${x.item_text || "(item)"}${x.note ? `\n  Note: ${x.note}` : ""}`).join("\n")}\n\nSee every answer in Reports: ${app}#/review/${r.id}`;
    await m.transport.sendMail({
      from: { name: "Harmony Horticulture", address: m.mailbox }, to, cc: cc.length ? cc : undefined, replyTo: replyTo || undefined,
      subject: `Owner answer: ${status} · ${property}`,
      html, text,
    });
  } catch (e) {
    // Not sent: free the answers so the next check tries again
    console.error("approval summary", e);
    await admin.from("report_approvals").update({ notified_at: null }).eq("report_id", reportId).in("item_id", rows.map((x: any) => x.item_id));
  }
}

// The owner approves or declines an item; the team hears about it
// deno-lint-ignore no-explicit-any
async function decide(url: string, admin: any, req: Request, body: any, app: string) {
  const asCaller = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    auth: { persistSession: false },
  });
  const decision = String(body.decision || "");
  const itemText = String(body.item_text || "").slice(0, 500);
  const note = String(body.note || "").slice(0, 1000);
  const { error } = await asCaller.rpc("portal_decide", {
    p_report: String(body.report_id || ""), p_item: String(body.item_id || ""), p_decision: decision, p_note: note, p_item_text: itemText,
  });
  if (error) return json({ error: /not found/i.test(error.message) ? "That report isn't available to you." : "Couldn't save your answer. Please try again." }, 400);
  if (!decision) return json({ ok: true });

  // One email per sitting: send now if nothing on this report is still
  // waiting; otherwise the 5-minute check sends it once they go quiet.
  try {
    const { data: r } = await admin.from("reports").select("id, content").eq("id", body.report_id).maybeSingle();
    const { data: answered } = await admin.from("report_approvals").select("item_id").eq("report_id", body.report_id);
    if (r && waitingCount(r.content, answered || []) === 0) await sendSummary(admin, String(body.report_id), app);
  } catch (e) { console.error("decision email", e); }
  return json({ ok: true });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Use POST." }, 405);
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const admin = createClient(url, serviceKey(), { auth: { persistSession: false, autoRefreshToken: false } });
    const body = await req.json().catch(() => ({}));
    const email = String(body.email || "").trim().toLowerCase();
    const app = baseUrl(body.app_url);
    if (!app) return json({ error: "Missing app address." }, 400);
    if (body.action === "decide") return await decide(url, admin, req, body, app);
    // The 5-minute check: summaries for owners who stopped answering
    if (body.action === "digest") {
      const { data: okKey } = await admin.rpc("approval_digest_key_ok", { p_key: req.headers.get("x-digest-key") || "" });
      if (okKey !== true) return json({ error: "Not allowed." }, 401);
      const { data: due } = await admin.from("report_approvals").select("report_id, decided_at").is("notified_at", null);
      const latest = new Map<string, number>();
      for (const d of due || []) latest.set(d.report_id, Math.max(latest.get(d.report_id) || 0, new Date(d.decided_at).getTime()));
      let sent = 0;
      for (const [id, t] of latest) if (Date.now() - t >= 10 * 60 * 1000) { await sendSummary(admin, id, app); sent++; }
      return json({ ok: true, sent });
    }
    if (!EMAIL.test(email)) return json({ error: "Enter a valid email address." }, 400);

    let greetName = "";
    let invitedBy: { full_name?: string; email?: string } | null = null;

    if (body.action === "invite") {
      // Who is calling? Must be an active admin.
      const asCaller = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
        global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
        auth: { persistSession: false },
      });
      const { data: who } = await asCaller.auth.getUser();
      if (!who?.user) return json({ error: "Please sign in again." }, 401);
      const { data: me } = await admin.from("profiles").select("id, role, active, full_name, email").eq("id", who.user.id).maybeSingle();
      if (!me || me.role !== "admin" || !me.active) return json({ error: "Only admins can give clients a login." }, 403);
      const clientId = Number(body.client_id);
      const { data: client } = await admin.from("clients").select("id, name").eq("id", clientId).maybeSingle();
      if (!client) return json({ error: "Pick a client from the list." }, 400);
      const full_name = String(body.full_name || "").trim().slice(0, 120);
      const { error: ue } = await admin.from("client_logins").upsert(
        { email, client_id: client.id, full_name, active: true, invited_by: me.id, invited_at: new Date().toISOString() },
        { onConflict: "email,client_id" },
      );
      if (ue) { console.error("client_logins upsert", ue); return json({ error: "Couldn't save the client login. Has 14_client_portal.sql been run?" }, 500); }
      greetName = full_name;
      invitedBy = me;
    } else if (body.action === "link") {
      const { data: rows } = await admin.from("client_logins").select("id, full_name, last_link_at").eq("email", email).eq("active", true);
      if (!rows || !rows.length) return json({ ok: true });
      const recent = rows.some((r) => r.last_link_at && Date.now() - new Date(r.last_link_at).getTime() < RESEND_SECONDS * 1000);
      if (recent) return json({ ok: true });
      greetName = rows.find((r) => r.full_name)?.full_name || "";
    } else {
      return json({ error: "Unknown action." }, 400);
    }

    // A one-time sign-in link. It lands on the app's main address (already on
    // Supabase's list of allowed sign-in addresses), which sees a client
    // sign-in and goes straight on to the portal.
    const redirectTo = app;
    let { data: link, error: le } = await admin.auth.admin.generateLink({ type: "magiclink", email, options: { redirectTo } });
    if (le) {
      // No sign-in yet for this email: create one (the database lets it in as a client)
      const { error: ce } = await admin.auth.admin.createUser({ email, email_confirm: true });
      if (ce && !/already/i.test(ce.message)) { console.error("createUser", ce); return json({ error: "Couldn't set up the sign-in for that email." }, 500); }
      ({ data: link, error: le } = await admin.auth.admin.generateLink({ type: "magiclink", email, options: { redirectTo } }));
    }
    const action = link?.properties?.action_link;
    if (le || !action) { console.error("generateLink", le); return json({ error: "Couldn't make a sign-in link." }, 500); }

    const first = greetName.split(/\s+/)[0];
    const isInvite = body.action === "invite";
    const intro = isInvite
      ? "Harmony Horticulture has set up a private place for you to see every report we send you: monthly property care reports, site visit photos and punch lists, newest first. You can open, download or print any of them."
      : "Here is your link to sign in and see your Harmony Horticulture reports.";
    const privacyUrl = `${app}privacy.html`;
    const html = `<!DOCTYPE html><html><body style="margin:0;padding:0;background:#F2F2F2;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F2F2F2;padding:24px 12px;font-family:Montserrat,Arial,Helvetica,sans-serif;color:#1A1A1A;">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#FFFFFF;border-radius:10px;overflow:hidden;">
  <tr><td style="background:#FFFFFF;padding:24px 28px 18px;border-bottom:3px solid #8AC641;"><img src="${esc(app)}assets/logo.png" width="150" alt="Harmony Horticulture" style="display:block;width:150px;height:auto;border:0;"></td></tr>
  <tr><td style="padding:30px 28px 8px;">
    <p style="margin:0 0 6px;color:#F065A5;font-size:12px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;">Client portal</p>
    <h1 style="margin:0 0 20px;color:#5F351B;font-size:22px;font-weight:300;letter-spacing:1px;text-transform:uppercase;">Your property reports</h1>
    <p style="margin:0 0 14px;font-size:15px;line-height:1.55;">${first ? `Hi ${esc(first)},` : "Hello,"}</p>
    <p style="margin:0 0 14px;font-size:15px;line-height:1.55;">${esc(intro)}</p>
    <table role="presentation" cellpadding="0" cellspacing="0" style="margin:22px 0;"><tr><td style="background:#009344;border-radius:8px;">
      <a href="${esc(action)}" style="display:inline-block;padding:13px 24px;color:#FFFFFF;font-weight:700;font-size:15px;text-decoration:none;">See your reports</a>
    </td></tr></table>
    <p style="margin:0 0 14px;font-size:13px;color:#595959;line-height:1.5;">No password needed. This button signs you in on this phone or computer and works once, within a day. After that, bookmark <a href="${esc(app)}portal.html" style="color:#009344;">${esc(app)}portal.html</a> and ask for a new link there whenever you need one.</p>
    <p style="margin:0 0 22px;font-size:13px;color:#595959;line-height:1.5;">If you weren't expecting this, you can ignore it. Questions? Just reply to this email.</p>
  </td></tr>
  <tr><td style="padding:22px 28px;"><div style="border-top:2px solid #8AC641;padding-top:10px;font-size:11px;color:#595959;">Harmony Horticulture &middot; <a href="${esc(privacyUrl)}" style="color:#009344;">How we keep your reports private</a></div></td></tr>
</table></td></tr></table></body></html>`;
    const text = `${first ? `Hi ${first},` : "Hello,"}\n\n${intro}\n\nSee your reports: ${action}\n\nNo password needed. This link signs you in on this phone or computer and works once, within a day. After that, bookmark ${app}portal.html and ask for a new link there whenever you need one.\n\nIf you weren't expecting this, you can ignore it.\n\nHarmony Horticulture\nHow we keep your reports private: ${privacyUrl}`;

    const m = mailer();
    if (!m) return json({ error: "Email isn't set up yet. Add the GMAIL_APP_PASSWORD secret in Supabase." }, 500);
    try {
      await m.transport.sendMail({
        from: { name: "Harmony Horticulture", address: m.mailbox },
        to: email,
        replyTo: invitedBy?.email || undefined,
        subject: isInvite ? "Your Harmony Horticulture reports" : "Your sign-in link · Harmony Horticulture reports",
        html, text,
      });
    } catch (err) {
      console.error("Gmail error", err);
      return json({ error: "Gmail didn't accept the message. Check the GMAIL_APP_PASSWORD secret in Supabase." }, 502);
    }
    await admin.from("client_logins").update({ last_link_at: new Date().toISOString() }).eq("email", email);
    return json({ ok: true });
  } catch (e) {
    console.error(e);
    return json({ error: "Something went wrong." }, 500);
  }
});
