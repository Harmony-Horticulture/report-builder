// =====================================================================
// open-report: what a client's report link calls before showing the
// report (view.html). No sign-in. It finds the report by the random code
// in the link, checks the 6-digit access code when the report has one,
// records the open, and returns links to the report files that work for
// one hour. After 8 wrong codes in 15 minutes it stops accepting tries
// for that report for 15 minutes.
// Deploy with "Verify JWT" off (clients aren't signed in).
// =====================================================================
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });

const MAX_WRONG = 8;
const WINDOW_MIN = 15;
const LINK_SECONDS = 3600;

// Newer Supabase projects provide the secret key as SUPABASE_SECRET_KEYS
// ({"default": "sb_secret_..."}); older ones as SUPABASE_SERVICE_ROLE_KEY.
function serviceKey(): string {
  try {
    const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}");
    if (keys && keys.default) return keys.default;
  } catch (_) { /* fall back */ }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Not found." }, 404);
  try {
    const { token, part, code } = await req.json().catch(() => ({}));
    const t = String(token || ""), p = String(part || "");
    if (!/^[0-9a-f-]{36}$/i.test(t) || (p && !/^[0-9a-z-]{8,40}$/i.test(p))) return json({ error: "not_found" }, 404);

    const sb = createClient(Deno.env.get("SUPABASE_URL")!, serviceKey(), { auth: { persistSession: false } });
    const { data: r, error: re } = await sb.from("reports").select("id, content").eq("share_token", t).maybeSingle();
    if (re) console.error("report lookup", re);
    if (!r) return json({ error: "not_found" }, 404);

    const want = String((r.content && r.content._access_code) || "").trim();
    if (want) {
      const since = new Date(Date.now() - WINDOW_MIN * 60000).toISOString();
      const { count } = await sb.from("report_views").select("id", { count: "exact", head: true })
        .eq("report_id", r.id).eq("ok", false).gte("opened_at", since);
      if ((count || 0) >= MAX_WRONG) return json({ error: "locked", minutes: WINDOW_MIN }, 429);
      const given = String(code || "").replace(/\D/g, "");
      if (!given) return json({ error: "need_code" }, 401);
      if (given !== want) {
        await sb.from("report_views").insert({ report_id: r.id, part: p, ok: false });
        return json({ error: "wrong_code", left: Math.max(0, MAX_WRONG - (count || 0) - 1) }, 401);
      }
    }

    const dir = `${t}/${p ? p + "/" : ""}`;
    const bucket = sb.storage.from("shared-reports");
    const { data: j, error: je } = await bucket.createSignedUrl(dir + "report.json", LINK_SECONDS);
    if (je || !j) { console.error("signed url", je); return json({ error: "not_found" }, 404); }
    const { data: f } = await bucket.createSignedUrl(dir + "report.pdf", LINK_SECONDS);
    await sb.from("report_views").insert({ report_id: r.id, part: p, ok: true });
    // The owner's answers on items that need approval (client portal), so the
    // landscaper and the team see them on their copies too
    const { data: ap } = await sb.from("report_approvals").select("item_id, decision, decided_name, decided_at").eq("report_id", r.id);
    return json({ json_url: j.signedUrl, pdf_url: f ? f.signedUrl : "", approvals: ap || [] });
  } catch (e) {
    console.error(e);
    return json({ error: "error" }, 500);
  }
});
