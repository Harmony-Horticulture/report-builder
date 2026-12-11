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
//       consultant who wrote the report gets an email with the answer.
//   { action: "link", email, app_url }
//       Anyone (the portal's sign-in page). If the email has client
//       access, emails a fresh sign-in link; the answer is the same
//       either way, so it can't be used to find out who's a client.
//       At most one email per address every 2 minutes.
//
// Deploy with "Verify JWT" off (clients aren't signed in yet).
// Secrets: the same GMAIL_APP_PASSWORD (and optional GMAIL_USER and
// APP_URL) as send-report.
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

// The owner approves or declines an item; the consultant hears about it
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

  // Tell the consultant who wrote the report (best effort: the answer is saved either way)
  try {
    const { data: r } = await admin.from("reports").select("id, consultant, property, client_name, type_name, report_date").eq("id", body.report_id).maybeSingle();
    const { data: who } = await asCaller.auth.getUser();
    const { data: login } = await admin.from("client_logins").select("full_name, email").eq("user_id", who?.user?.id).limit(1).maybeSingle();
    const to = r?.consultant?.email;
    const m = mailer();
    if (r && to && m) {
      const name = login?.full_name || login?.email || "The client";
      const property = r.property || r.client_name;
      const verb = decision === "approved" ? "approved" : "declined";
      const html = `<div style="font-family:Montserrat,Arial,sans-serif;max-width:560px;color:#1A1A1A">
<p style="margin:0 0 6px;color:#F065A5;font-size:12px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;">Owner ${esc(verb)}</p>
<h2 style="margin:0 0 16px;color:#5F351B;font-weight:300;text-transform:uppercase;letter-spacing:1px;">${esc(property)}</h2>
<p style="font-size:15px;line-height:1.55;"><b>${esc(name)}</b> ${esc(verb)} this item on the ${esc(r.type_name)} of ${esc(r.report_date)}:</p>
<p style="font-size:15px;line-height:1.55;padding:10px 14px;background:${decision === "approved" ? "#EEF7E6" : "#FDEAF2"};border-left:4px solid ${decision === "approved" ? "#009344" : "#F065A5"};border-radius:6px;">${esc(itemText || "(item)")}</p>
${note ? `<p style="font-size:15px;line-height:1.55;"><b>Their note:</b> ${esc(note)}</p>` : ""}
<p style="font-size:13px;color:#595959;">You can see every answer on the report's review screen in <a href="${esc(app)}#/review/${esc(r.id)}" style="color:#009344;">Reports</a>.</p></div>`;
      await m.transport.sendMail({
        from: { name: "Harmony Horticulture", address: m.mailbox }, to, replyTo: login?.email || undefined,
        subject: `Owner ${verb}: ${property}`,
        html, text: `${name} ${verb} this item on the ${r.type_name} for ${property} (${r.report_date}):\n\n${itemText}\n\n${note ? "Their note: " + note + "\n\n" : ""}See every answer in Reports: ${app}#/review/${r.id}`,
      });
    }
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
