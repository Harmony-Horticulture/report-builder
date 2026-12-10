// =====================================================================
// lead-alert: when Krista adds a lead or moves one to another step,
// Kasey gets an email, and the other way round. Called by Harmony Leads
// (leads-app/) and the Leads page right after the change is saved.
// Emails every other active admin; the person who made the change
// doesn't get one. Sent from the Google Workspace mailbox (Gmail SMTP),
// the same as report emails.
//
// Secrets (already set for send-report): GMAIL_APP_PASSWORD, optional
// GMAIL_USER. Optional APP_URL: the report builder's web address.
// =====================================================================
import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import nodemailer from "npm:nodemailer@6.9.16";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

// The board's columns, by the stage saved in the database
const STEP: Record<string, string> = {
  new: "New", contacted: "New (called)", intake_sent: "Intake form (sent)", intake_received: "Intake form (back)",
  scheduled: "Inspection booked", proposal_sent: "Quoted", won: "Won", lost: "Lost",
};
const CHANNEL: Record<string, string> = {
  phone: "Phone call", text: "Text", email: "Email", website: "Website form", intake_form: "Intake form", referral: "Referral", other: "Other",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const auth = req.headers.get("Authorization") ?? "";
    // Acts as the signed-in person, so only admins can read the lead
    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } } });
    const { data: u } = await sb.auth.getUser();
    if (!u?.user) return json({ error: "Please sign in again." }, 401);

    const { lead_id, event, app_url } = await req.json();
    if (!["added", "moved"].includes(String(event))) return json({ error: "Unknown event." }, 400);
    const { data: me } = await sb.from("profiles").select("id, full_name, email, role, active").eq("id", u.user.id).single();
    if (!me || me.role !== "admin" || !me.active) return json({ error: "Admins only." }, 403);
    const { data: lead, error } = await sb.from("leads").select("*").eq("id", lead_id).single();
    if (error || !lead) return json({ error: "Lead not found." }, 404);

    // Everyone else who can see leads: the other admins
    const { data: admins } = await sb.rpc("lead_people");
    const ids = (admins || []).filter((p: { id: string; role: string }) => p.role === "admin" && p.id !== me.id).map((p: { id: string }) => p.id);
    if (!ids.length) return json({ ok: true, sent: 0 });
    const { data: people } = await sb.from("profiles").select("email, full_name").in("id", ids).eq("active", true);
    const to = (people || []).map((p: { email: string }) => p.email).filter(Boolean);
    if (!to.length) return json({ ok: true, sent: 0 });

    const who = (me.full_name || me.email || "").split(" ")[0];
    const name = lead.project_name || lead.company || lead.contact_name || lead.email || lead.phone || "A lead";
    const step = STEP[lead.stage] || lead.stage;
    let base = String(Deno.env.get("APP_URL") || app_url || "https://harmony-horticulture.github.io/report-builder/");
    if (!/^https:\/\//.test(base)) base = "https://harmony-horticulture.github.io/report-builder/";
    if (!base.endsWith("/")) base += "/";
    const link = `${base}leads-app/#lead=${encodeURIComponent(lead.id)}`;
    const subject = event === "added" ? `New lead: ${name} (added by ${who})` : `${name} moved to ${step} (by ${who})`;
    const headline = event === "added" ? `${who} added a new lead` : `${who} moved a lead to ${step}`;
    const rows: [string, string][] = [
      ["Lead", name], ["Contact", lead.contact_name], ["Phone", lead.phone], ["Email", lead.email], ["Address", lead.address],
      ["Came in by", CHANNEL[lead.channel] || lead.channel], ["What they asked for", lead.request],
      ["Step", step], ["Next step", lead.next_steps ? `${lead.next_steps}${lead.next_step_due ? ` (due ${lead.next_step_due})` : ""}` : ""],
      ...(lead.stage === "lost" && lead.closed_reason ? [["Why", lead.closed_reason] as [string, string]] : []),
    ];
    const shown = rows.filter(([, v]) => v);
    const html = `<!DOCTYPE html><html><body style="margin:0;background:#F2F2F2;font-family:Montserrat,Arial,Helvetica,sans-serif;color:#1A1A1A;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F2F2F2;padding:24px 0;"><tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;background:#FFFFFF;border-radius:10px;overflow:hidden;">
  <tr><td style="background:#5F351B;padding:18px 28px;color:#FFFFFF;font-size:13px;letter-spacing:2px;text-transform:uppercase;">Harmony Leads</td></tr>
  <tr><td style="padding:26px 28px 8px;">
    <p style="margin:0 0 4px;color:#F065A5;font-size:11px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;">${esc(headline)}</p>
    <h1 style="margin:0 0 16px;font-size:22px;font-weight:300;letter-spacing:1px;text-transform:uppercase;color:#5F351B;">${esc(name)}</h1>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:14px;line-height:1.45;">
      ${shown.map(([k, v]) => `<tr><td style="padding:6px 12px 6px 0;width:150px;vertical-align:top;color:#595959;font-weight:600;">${esc(k)}</td><td style="padding:6px 0;vertical-align:top;">${esc(v)}</td></tr>`).join("")}
    </table>
  </td></tr>
  <tr><td style="padding:16px 28px 26px;"><a href="${esc(link)}" style="display:inline-block;background:#009344;color:#FFFFFF;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:8px;">Open in Harmony Leads</a></td></tr>
  <tr><td style="padding:0 28px 22px;"><div style="border-top:2px solid #8AC641;padding-top:10px;font-size:11px;color:#595959;">Sent because ${esc(who)} made this change in Harmony Leads. You get these when the other admin adds or moves a lead.</div></td></tr>
</table></td></tr></table></body></html>`;
    const text = `${headline}\n\n${shown.map(([k, v]) => `${k}: ${v}`).join("\n")}\n\nOpen in Harmony Leads: ${link}`;

    const pass = (Deno.env.get("GMAIL_APP_PASSWORD") || "").replace(/\s+/g, "");
    if (!pass) return json({ error: "Email isn't set up (GMAIL_APP_PASSWORD)." }, 500);
    const mailbox = Deno.env.get("GMAIL_USER") || "accounting@harmonyhorticulture.com";
    const mailer = nodemailer.createTransport({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user: mailbox, pass } });
    await mailer.sendMail({ from: { name: "Harmony Leads", address: mailbox }, to, replyTo: me.email || undefined, subject, html, text });
    return json({ ok: true, sent: to.length });
  } catch (e) {
    console.error(e);
    return json({ error: "The lead email couldn't be sent." }, 500);
  }
});
