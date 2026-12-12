// =====================================================================
// send-report: emails a finished report to the client (RC-26, RC-27), and to anyone
// else on the report's recipient list: the whole report, or a copy with
// only the items assigned to them (team members, the landscaper)
// through Harmony Horticulture's Google Workspace mailbox (Gmail SMTP).
// Runs on Supabase as an Edge Function.
//
// Secret to set in Supabase (Edge Functions > Secrets):
//   GMAIL_APP_PASSWORD   the 16-letter Google app password for the
//                        sending mailbox (the same one used for
//                        Supabase sign-in emails)
// Optional:
//   GMAIL_USER           sending mailbox (default accounting@harmonyhorticulture.com)
//   TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM
//                        turn on automatic access-code texts (sms_to).
//                        Without them the app keeps its Text code button.
//   REPORT_CC            who is copied on every report email (comma
//                        separated). Default: Kasey and accounting, plus
//                        the consultant who wrote the report.
//   APP_URL              the app's web address, e.g.
//                        https://harmony-horticulture.github.io/report-builder/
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

// The project's secret (service) key: new-style keys first, then the legacy one
function serviceKey(): string {
  try {
    const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}");
    if (keys && keys.default) return keys.default;
  } catch (_) { /* fall back */ }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const auth = req.headers.get("Authorization") ?? "";
    // Acts as the signed-in person, so the database security rules apply
    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: auth } },
    });
    const { data: userData } = await sb.auth.getUser();
    const user = userData?.user;
    if (!user) return json({ error: "Please sign in again." }, 401);

    const { report_id, to, message, app_url, greet, part, items_for, item_count, extra, code_only, sms_to, type_name } = await req.json();
    if (part && !/^[0-9a-z-]{8,40}$/i.test(String(part))) return json({ error: "That recipient's copy wasn't found." }, 400);
    if (!sms_to && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(to || ""))) return json({ error: "Enter a valid email address." }, 400);

    const { data: report, error } = await sb.from("reports").select("*").eq("id", report_id).single();
    if (error || !report) return json({ error: "Report not found." }, 404);
    // A person can get a different kind of report than the client (one entry page, several layouts)
    const typeName = String(type_name || report.type_name || "Property Report").replace(/[\r\n]+/g, " ").slice(0, 80);
    if (!code_only && !report.share_token) return json({ error: "The report wasn't prepared for sending. Please try again." }, 400);
    if ((code_only || sms_to) && !(report.content && report.content._access_code)) return json({ error: "This report doesn't have an access code." }, 400);

    // The access code by text, from the Twilio number (only once it's set up)
    if (sms_to) {
      const sid = Deno.env.get("TWILIO_ACCOUNT_SID"), tok = Deno.env.get("TWILIO_AUTH_TOKEN"), from = Deno.env.get("TWILIO_FROM");
      if (!sid || !tok || !from) return json({ error: "sms_not_set_up" }, 501);
      let num = String(sms_to).replace(/[^\d+]/g, "");
      if (!num.startsWith("+")) num = num.length === 10 ? "+1" + num : num.length === 11 && num.startsWith("1") ? "+" + num : "";
      if (!/^\+\d{10,15}$/.test(num)) return json({ error: "That mobile number doesn't look right." }, 400);
      const body = `Harmony Horticulture: your report access code is ${report.content._access_code}. Reply STOP to opt out.`;
      const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
        method: "POST",
        headers: { Authorization: "Basic " + btoa(`${sid}:${tok}`), "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ To: num, From: from, Body: body }),
      });
      if (!res.ok) { console.error("Twilio error", res.status, await res.text()); return json({ error: "The text didn't go through. Use Text code instead." }, 502); }
      await sb.from("report_sends").insert({ report_id: report.id, version: report.version, sent_by: user.id, sent_to: `Text ${num} (access code)`, message: "" });
      return json({ ok: true });
    }

    let appUrl = Deno.env.get("APP_URL") || String(app_url || "");
    if (!/^https?:\/\//.test(appUrl)) return json({ error: "Missing app address." }, 400);
    if (!appUrl.endsWith("/")) appUrl += "/";
    const link = `${appUrl}view.html?r=${report.share_token}${part ? `&p=${part}` : ""}`;

    const cons = report.consultant || {};
    const property = report.property || report.client_name;
    const first = String((greet ?? report.contact_name) || "").trim().split(/\s+/)[0];
    // A team member's or contractor's copy: only the items assigned to them
    const mine = !!(part && items_for);
    const n = Number(item_count) || 0;
    const itemsLine = `${n ? `${n} ${n === 1 ? "item" : "items"}` : "The items"} from the ${typeName} for ${property} ${n === 1 ? "is" : "are"} assigned to you.`;
    const sig = [cons.name, cons.title, cons.credentials, cons.email, cons.phone].filter((x: string) => x && String(x).trim());
    const locked = !!(report.content && report.content._access_code);
    const privacyUrl = `${appUrl}privacy.html`;
    const lockLine = "This report is private. To open it, you'll need the 6-digit access code we've shared with you separately.";
    // Approvers: when this person has a client portal login for the
    // property and items on the report still need an answer, the email
    // says so and its first button signs them in to approve (the portal
    // opens this report once they're signed in).
    let toApprove = 0;
    if (!mine && !code_only && report.client_id) {
      try {
        const admin = createClient(Deno.env.get("SUPABASE_URL")!, serviceKey(), { auth: { persistSession: false, autoRefreshToken: false } });
        const { data: logins, error: le } = await admin.from("client_logins").select("id").eq("client_id", report.client_id).eq("active", true).ilike("email", String(to || "").trim());
        if (le) console.error("approval check: client_logins", le.message);
        if (logins && logins.length) {
          const { data: answered } = await admin.from("report_approvals").select("item_id").eq("report_id", report.id);
          const done = new Set((answered || []).map((a: { item_id: string }) => a.item_id));
          const keys = new Set<string>();
          for (const sec of Object.values(report.content || {}) as any[]) {
            for (const it of (sec && Array.isArray(sec.items) ? sec.items : [])) {
              const key = String(it.from || it.id);
              if (it.approval === "yes" && it.status !== "done" && !it.owner_decision && !done.has(key)) keys.add(key);
            }
          }
          toApprove = keys.size;
        }
        console.log(`approval check: login ${logins && logins.length ? "yes" : "no"}, waiting ${toApprove}`);
      } catch (e) { console.error("approval check", e); }
    }
    const approveUrl = `${appUrl}portal.html#/r/${report.id}`;
    const approveLine = `${toApprove} ${toApprove === 1 ? "item on this report needs" : "items on this report need"} your approval before work can start.`;
    const subject = toApprove ? `Approval needed · ${property}` : mine ? `Your items · ${property}` : `Property Report · ${property}`;

    const html = `<!DOCTYPE html><html><body style="margin:0;padding:0;background:#F2F2F2;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F2F2F2;padding:24px 12px;font-family:Montserrat,Arial,Helvetica,sans-serif;color:#1A1A1A;">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#FFFFFF;border-radius:10px;overflow:hidden;">
  <tr><td style="background:#FFFFFF;padding:24px 28px 18px;border-bottom:3px solid #8AC641;"><img src="${esc(appUrl)}assets/logo.png" width="150" alt="Harmony Horticulture" style="display:block;width:150px;height:auto;border:0;"></td></tr>
  <tr><td style="padding:30px 28px 8px;">
    <p style="margin:0 0 6px;color:#F065A5;font-size:12px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;">${esc(typeName)}</p>
    <h1 style="margin:0 0 20px;color:#5F351B;font-size:22px;font-weight:300;letter-spacing:1px;text-transform:uppercase;">${esc(property)}</h1>
    <p style="margin:0 0 14px;font-size:15px;line-height:1.55;">${first ? `Hi ${esc(first)},` : "Hello,"}</p>
    <p style="margin:0 0 14px;font-size:15px;line-height:1.55;">${mine ? esc(itemsLine) : `${extra ? "The" : "Your"} ${esc(typeName)} for ${esc(property)} is ready.`}</p>
    ${message ? `<p style="margin:0 0 14px;font-size:15px;line-height:1.55;white-space:pre-line;">${esc(message)}</p>` : ""}
    ${toApprove ? `<div style="margin:22px 0 0;padding:16px 18px;background:#FDEEF5;border-left:4px solid #F065A5;border-radius:6px;">
      <p style="margin:0 0 12px;font-size:15px;line-height:1.5;color:#5F351B;"><strong>${esc(approveLine)}</strong></p>
      <table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="background:#F065A5;border-radius:8px;">
        <a href="${esc(approveUrl)}" style="display:inline-block;padding:13px 24px;color:#FFFFFF;font-weight:700;font-size:15px;text-decoration:none;">Sign in to approve</a>
      </td></tr></table>
      <p style="margin:10px 0 0;font-size:12px;color:#595959;line-height:1.5;">You'll go straight to this report with Approve and Decline buttons. If you're not signed in yet, enter your email there and we'll send you a one-tap sign-in link.</p>
    </div>` : ""}
    <table role="presentation" cellpadding="0" cellspacing="0" style="margin:22px 0;"><tr><td style="background:#009344;border-radius:8px;">
      <a href="${esc(link)}" style="display:inline-block;padding:13px 24px;color:#FFFFFF;font-weight:700;font-size:15px;text-decoration:none;">${mine ? "View your items" : "View your report"}</a>
    </td></tr></table>
    ${locked ? `<p style="margin:0 0 14px;font-size:14px;line-height:1.5;padding:10px 14px;background:#EEF7E6;border-left:4px solid #8AC641;border-radius:6px;">&#128274; ${esc(lockLine)}</p>` : ""}
    <p style="margin:0 0 22px;font-size:13px;color:#595959;line-height:1.5;">The report opens in your browser, where you can download or print it. If you have questions, just reply to this email.</p>
    <p style="margin:0;font-size:14px;line-height:1.5;">${sig.map((l: string, i: number) => (i === 0 ? `<strong>${esc(l)}</strong>` : `<span style="color:#595959;">${esc(l)}</span>`)).join("<br>")}</p>
  </td></tr>
  <tr><td style="padding:22px 28px;"><div style="border-top:2px solid #8AC641;padding-top:10px;font-size:11px;color:#595959;">Harmony Horticulture &middot; This report is private to you. <a href="${esc(privacyUrl)}" style="color:#009344;">How we keep your reports private</a></div></td></tr>
</table></td></tr></table></body></html>`;

    const text = `${first ? `Hi ${first},` : "Hello,"}\n\n${mine ? itemsLine : `${extra ? "The" : "Your"} ${typeName} for ${property} is ready.`}\n\n${message ? message + "\n\n" : ""}${toApprove ? `${approveLine}\nSign in to approve: ${approveUrl}\n\n` : ""}${mine ? "View your items" : "View your report"}: ${link}\n\n${locked ? lockLine + "\n\n" : ""}${sig.join("\n")}\n\nHarmony Horticulture\nHow we keep your reports private: ${privacyUrl}`;

    // Just the access code, in its own email (never with the link)
    let mail = { subject, html, text };
    if (code_only) {
      const code = String(report.content._access_code);
      const codeText = "Here is the 6-digit access code for your reports from Harmony Horticulture. You'll type it once when you open the report link we sent in a separate message; after that your phone or computer remembers it.";
      mail = {
        subject: `Your report access code · ${property}`,
        html: `<!DOCTYPE html><html><body style="margin:0;padding:0;background:#F2F2F2;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F2F2F2;padding:24px 12px;font-family:Montserrat,Arial,Helvetica,sans-serif;color:#1A1A1A;">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#FFFFFF;border-radius:10px;overflow:hidden;">
  <tr><td style="background:#FFFFFF;padding:24px 28px 18px;border-bottom:3px solid #8AC641;"><img src="${esc(appUrl)}assets/logo.png" width="150" alt="Harmony Horticulture" style="display:block;width:150px;height:auto;border:0;"></td></tr>
  <tr><td style="padding:30px 28px 8px;">
    <p style="margin:0 0 6px;color:#F065A5;font-size:12px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;">Report access code</p>
    <h1 style="margin:0 0 20px;color:#5F351B;font-size:22px;font-weight:300;letter-spacing:1px;text-transform:uppercase;">${esc(property)}</h1>
    <p style="margin:0 0 14px;font-size:15px;line-height:1.55;">${first ? `Hi ${esc(first)},` : "Hello,"}</p>
    <p style="margin:0 0 18px;font-size:15px;line-height:1.55;">${esc(codeText)}</p>
    <p style="margin:0 0 22px;font-size:32px;font-weight:700;letter-spacing:8px;color:#5F351B;">${esc(code)}</p>
    <p style="margin:0 0 22px;font-size:13px;color:#595959;line-height:1.5;">Please keep this code private. If you didn't expect it, just reply to this email.</p>
    <p style="margin:0;font-size:14px;line-height:1.5;">${sig.map((l: string, i: number) => (i === 0 ? `<strong>${esc(l)}</strong>` : `<span style="color:#595959;">${esc(l)}</span>`)).join("<br>")}</p>
  </td></tr>
  <tr><td style="padding:22px 28px;"><div style="border-top:2px solid #8AC641;padding-top:10px;font-size:11px;color:#595959;">Harmony Horticulture &middot; <a href="${esc(privacyUrl)}" style="color:#009344;">How we keep your reports private</a></div></td></tr>
</table></td></tr></table></body></html>`,
        text: `${first ? `Hi ${first},` : "Hello,"}\n\n${codeText}\n\nAccess code: ${code}\n\nPlease keep this code private.\n\n${sig.join("\n")}\n\nHarmony Horticulture\nHow we keep your reports private: ${privacyUrl}`,
      };
    }

    const pass = (Deno.env.get("GMAIL_APP_PASSWORD") || "").replace(/\s+/g, "");
    if (!pass) return json({ error: "Email isn't set up yet. Add the GMAIL_APP_PASSWORD secret in Supabase (see docs/SETUP.md)." }, 500);
    const mailbox = Deno.env.get("GMAIL_USER") || "accounting@harmonyhorticulture.com";
    const replyTo = cons.email || user.email;
    // The team is copied on every report email, so a client's "reply all"
    // reaches everyone: the consultant who wrote it, Kasey and accounting.
    // REPORT_CC (comma separated) replaces the default list. Access-code
    // emails and the approver's own email aren't copied.
    const ccList = (Deno.env.get("REPORT_CC") || "kasey@harmonyhorticulture.com, accounting@harmonyhorticulture.com")
      .split(/[\s,;]+/).concat(replyTo || "").map((x) => x.trim().toLowerCase()).filter((x) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x));
    // The approver's email (with Sign in to approve) goes to the approver
    // alone: the team hears about their answers in the "Owner answer" email.
    const cc = code_only || toApprove ? [] : [...new Set(ccList)].filter((x) => x !== String(to || "").trim().toLowerCase());
    try {
      const mailer = nodemailer.createTransport({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user: mailbox, pass } });
      await mailer.sendMail({
        from: { name: "Harmony Horticulture", address: mailbox },
        to,
        cc: cc.length ? cc : undefined,
        replyTo: replyTo || undefined, // client replies go to the consultant
        ...mail,
      });
    } catch (err) {
      console.error("Gmail error", err);
      return json({ error: "Gmail didn't accept the message. Check the GMAIL_APP_PASSWORD secret in Supabase (see docs/SETUP.md)." }, 502);
    }

    if (code_only) {
      await sb.from("report_sends").insert({ report_id: report.id, version: report.version, sent_by: user.id, sent_to: `${to} (access code)`, message: "" });
      return json({ ok: true });
    }
    const now = new Date().toISOString();
    const label = mine ? `${to} (${String(items_for).slice(0, 80)}'s items)` : to;
    await sb.from("report_sends").insert({ report_id: report.id, version: report.version, sent_by: user.id, sent_to: label, message: message || "" });
    // sent_to stays the client's address; everyone else is in the send history
    await sb.from("reports").update(extra ? { status: "sent", sent_at: now } : { status: "sent", sent_at: now, sent_to: to }).eq("id", report.id);
    return json({ ok: true });
  } catch (e) {
    console.error(e);
    return json({ error: "Something went wrong sending the report." }, 500);
  }
});
