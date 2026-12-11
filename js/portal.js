// =====================================================================
// Client portal (portal.html): clients sign in with an emailed link (no
// password) and see every report Harmony Horticulture has sent them,
// newest first. Items marked "Approval required" can be approved or
// declined here, and everything still waiting is listed at the top.
//
// Clients have no team profile, so the database only lets them reach
// their own sent reports (supabase/14_client_portal.sql).
// Try it without signing in: portal.html?demo
// =====================================================================
(function () {
  const R = window.Report;
  const cfg = window.HH_CONFIG || {};
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const esc = R.esc;
  const body = $("#pBody"), who = $("#pWho");
  const params = new URLSearchParams(location.search);
  const DEMO = params.has("demo") || !cfg.SUPABASE_URL;
  const appUrl = location.origin + location.pathname.replace(/[^/]*$/, "");
  const sb = DEMO ? null : window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  });

  const state = { me: [], reports: [], approvals: [], data: new Map(), filter: "", waiting: null, preview: null };

  let toastTimer;
  function toast(msg, isError) {
    const t = $("#toast");
    t.textContent = msg;
    t.className = "toast" + (isError ? " error" : "");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.add("hidden"), isError ? 6000 : 3200);
  }

  // -------------------------------------------------------------------
  // Data: live (Supabase) or demo (made-up reports, nothing saved online)
  // -------------------------------------------------------------------
  const live = {
    async session() { const { data } = await sb.auth.getSession(); return data.session; },
    async me() { const { data, error } = await sb.rpc("portal_me"); if (error) throw error; return data || []; },
    async reports() { const { data, error } = await sb.rpc("portal_reports"); if (error) throw error; return data || []; },
    async approvals(ids) {
      if (!ids.length) return [];
      const { data, error } = await sb.from("report_approvals").select("report_id, item_id, decision, note, decided_name, decided_at").in("report_id", ids);
      if (error) throw error;
      return data || [];
    },
    async report(rep) {
      const { data, error } = await sb.storage.from("shared-reports").createSignedUrl(`${rep.share_token}/report.json`, 600);
      if (error || !data) throw new Error("This report isn't available right now.");
      return (await (await fetch(data.signedUrl, { cache: "no-store" })).json()).report;
    },
    async pdfUrl(rep) {
      const { data } = await sb.storage.from("shared-reports").createSignedUrl(`${rep.share_token}/report.pdf`, 600);
      return data ? data.signedUrl : "";
    },
    async opened(rep) { await sb.rpc("portal_opened", { p_report: rep.id }); },
    async decide(rep, it, decision, note) {
      const { data, error } = await sb.functions.invoke("client-portal", {
        body: { action: "decide", report_id: rep.id, item_id: R.approvalKey(it), decision, note: note || "", item_text: firstLine(it), app_url: appUrl },
      });
      if (error) {
        let msg = "Couldn't save your answer. Please try again.";
        try { const j = await error.context.json(); if (j && j.error) msg = j.error; } catch (e) { /* keep */ }
        throw new Error(msg);
      }
      if (data && data.error) throw new Error(data.error);
    },
    async sendLink(email) {
      const res = await fetch(`${cfg.SUPABASE_URL}/functions/v1/client-portal`, {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: cfg.SUPABASE_ANON_KEY },
        body: JSON.stringify({ action: "link", email, app_url: appUrl }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(out.error || "Couldn't send the link. Please try again.");
    },
    async signOut() { await sb.auth.signOut(); },
  };

  const demo = (() => {
    const today = new Date();
    const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const ago = (days) => iso(new Date(today.getTime() - days * 86400000));
    const later = (days) => iso(new Date(today.getTime() + days * 86400000));
    const cons = { name: "Kasey Bell", title: "Owner, Consulting Horticulturist", email: "hello@example.com" };
    const sections = [
      { key: "summary", title: "Visit Summary", kind: "notes" },
      { key: "punch", title: "Punch List", kind: "punchlist" },
      { key: "followup", title: "Follow-up", kind: "notes" },
    ];
    const item = (id, text, extra) => ({ id, text, note: "", tier: "p2", assigned: "Landscaper", due: "", status: "open", approval: "no", date: ago(35), ...extra });
    const oct = {
      id: "demo-oct", type_name: "Punch List", client_name: "Smith Residence", property: "Smith Residence", report_date: ago(35), consultant: cons, sections,
      content: {
        summary: { text: "Walked the full property. Irrigation is on the fall schedule and the new plantings are rooting in well." },
        punch: { items: [
          item("a1", "Remove the declining Aleppo pine by the back wall", { tier: "p1", approval: "yes", approver: "Jane Smith", note: "Estimate: $1,450. Roots are lifting the wall footing.", due: ago(5) }),
          item("a2", "Thin the mesquite canopy by about 15 percent", { approval: "yes", approver: "Jane Smith", note: "Estimate: $380." }),
          item("a3", "Replace the cracked drip emitter on the agave bed", { status: "done", done_by: "Robbie Stephens", done_on: ago(30), tier: "p3" }),
        ] },
        followup: { text: "Next visit in four weeks." },
      },
    };
    const nov = {
      id: "demo-nov", type_name: "Punch List", client_name: "Smith Residence", property: "Smith Residence", report_date: ago(3), consultant: cons, sections,
      content: {
        _punchSort: "priority",
        summary: { text: "Monthly visit. Two recommendations from last month are still waiting on approval." },
        punch: { items: [
          { ...item("b1", "Remove the declining Aleppo pine by the back wall", { tier: "p1", approval: "yes", approver: "Jane Smith", note: "Estimate: $1,450. Roots are lifting the wall footing.", due: later(10) }), from: "a1", carried: ago(35) },
          { ...item("b2", "Thin the mesquite canopy by about 15 percent", { approval: "yes", approver: "Jane Smith", note: "Estimate: $380." }), from: "a2", carried: ago(35) },
          item("b3", "Add 2 to 3 inches of mulch in the east bed", { date: ago(3), tier: "p2", due: later(14), approval: "yes", approver: "Jane Smith", note: "About 3 cubic yards, $240 installed." }),
          item("b4", "Re-edge the front bed and add steel edging", { date: ago(3), tier: "p4", assigned: "Landscaper", due: later(30) }),
          item("b5", "Deadhead the roses along the main walk", { date: ago(3), tier: "p5", status: "done", done_by: "Landscaper", done_on: ago(2) }),
        ] },
        followup: { text: "We'll check the pine again on the next visit. Approve here and we'll schedule the crew." },
      },
    };
    const site = {
      id: "demo-site", type_name: "Site Visit Photo Report", client_name: "Smith Residence", property: "Smith Residence", report_date: ago(64), consultant: cons,
      sections: [{ key: "summary", title: "Visit Summary", kind: "notes" }, { key: "photos", title: "Site Photos", kind: "photos" }],
      content: { summary: { text: "Quick check of the new plantings after the storm. No damage found." }, photos: { items: [{ id: "c1", note: "New lantana border is establishing well.", tier: "" }] } },
    };
    const all = [nov, oct, site];
    const approvals = [];
    return {
      async session() { return { demo: true }; },
      async me() { return [{ email: "jane@example.com", full_name: "Jane Smith", client_id: 1, client_name: "Smith Residence" }]; },
      async reports() { return all.map((r) => ({ id: r.id, client_id: 1, client_name: r.client_name, property: r.property, community: "", type_name: r.type_name, report_date: r.report_date, sent_at: r.report_date + "T17:00:00Z", version: 1, share_token: r.id })); },
      async approvals() { return approvals.slice(); },
      async report(rep) { return JSON.parse(JSON.stringify(all.find((r) => r.id === rep.id))); },
      async pdfUrl() { return ""; },
      async opened() {},
      async decide(rep, it, decision, note) {
        const key = R.approvalKey(it);
        const i = approvals.findIndex((a) => a.item_id === key);
        if (i >= 0) approvals.splice(i, 1);
        if (decision) approvals.push({ report_id: rep.id, item_id: key, decision, note: note || "", decided_name: "Jane Smith", decided_at: new Date().toISOString() });
      },
      async sendLink() {},
      async signOut() { location.href = "portal.html?demo"; },
    };
  })();
  const D = DEMO ? demo : live;

  // -------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------
  const firstLine = (it) => String(it.text || it.note || "").split("\n").map((l) => l.replace(/^\s*[-•*]\s+/, "").replace(/\*\*/g, "").trim()).find(Boolean) || "";
  const fmtDate = (d) => (d ? R.niceDate(String(d).slice(0, 10)) : "");
  const approvalMap = () => new Map(state.approvals.map((a) => [a.item_id, a]));
  const shownReports = () => state.reports.filter((r) => !state.filter || String(r.client_id) === state.filter);
  async function getData(rep) {
    if (!state.data.has(rep.id)) state.data.set(rep.id, D.report(rep));
    return state.data.get(rep.id);
  }
  const itemsOf = (r) => (r.sections || []).flatMap((s) => (((r.content || {})[s.key] || {}).items || []));

  // Everything still waiting for this client's answer, across all their
  // reports. An item carried from month to month appears once, from the
  // newest report; it leaves the list once it's answered or complete.
  async function computeWaiting() {
    const answers = approvalMap();
    const seen = new Set(), out = [];
    const list = state.reports.slice(0, 24);
    const loaded = await Promise.all(list.map((rep) => getData(rep).then((d) => [rep, d]).catch(() => [rep, null])));
    for (const [rep, r] of loaded) {
      if (!r) continue;
      for (const it of itemsOf(r)) {
        const key = R.approvalKey(it);
        if (seen.has(key)) continue;
        seen.add(key);
        if (it.approval === "yes" && it.status !== "done" && !it.owner_decision && !answers.has(key) && firstLine(it)) out.push({ rep, it });
      }
    }
    state.waiting = out;
    return out;
  }

  // -------------------------------------------------------------------
  // Screens
  // -------------------------------------------------------------------
  function renderSignIn(msg) {
    who.innerHTML = "";
    body.innerHTML = `<div class="pcard psignin">
      <p class="eyebrow">Client portal</p>
      <h1>Your property reports</h1>
      <p>Every report we send you, in one place. Enter your email and we'll send you a link to sign in. No password needed.</p>
      ${msg ? `<p class="pnote">${esc(msg)}</p>` : ""}
      <form id="linkForm" novalidate>
        <div class="field"><label for="pEmail">Email</label><input id="pEmail" type="email" autocomplete="email" required></div>
        <div id="pErr" class="error-text" role="alert"></div>
        <button class="primary" type="submit">Email me a sign-in link</button>
      </form>
      <p class="small muted">Don't have access yet? Reply to any report email from us and we'll set you up.</p>
    </div>`;
    $("#linkForm").onsubmit = async (e) => {
      e.preventDefault();
      const email = $("#pEmail").value.trim();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { $("#pErr").textContent = "Enter your email address."; return; }
      const b = e.submitter || $("#linkForm button"); b.disabled = true; b.textContent = "Sending…";
      try { await D.sendLink(email); renderSignIn(`If ${email} has access, a sign-in link is on its way. It works once, within a day. Check your spam folder if it doesn't arrive in a few minutes.`); }
      catch (err) { $("#pErr").textContent = err.message; b.disabled = false; b.textContent = "Email me a sign-in link"; }
    };
  }

  function renderWho() {
    if (state.preview) {
      who.innerHTML = `<a class="btn ghost small" href="portal.html">Preview another client</a><a class="btn ghost small" href="index.html">Back to the team app</a>`;
      if (!$("#pPreviewBar")) body.insertAdjacentHTML("beforebegin", `<div id="pPreviewBar" class="ppreview no-print"><b>Preview:</b> this is what ${esc(state.preview.name)} sees in their portal. Approve and Decline are turned off here.</div>`);
      return;
    }
    const name = (state.me.find((m) => m.full_name) || state.me[0] || {}).full_name || (state.me[0] || {}).email || "";
    who.innerHTML = `<span class="small">${esc(name)}</span><button type="button" class="ghost small" id="pOut">Sign out</button>`;
    $("#pOut").onclick = async () => { await D.signOut(); location.href = "portal.html"; };
  }

  async function renderHome() {
    renderWho();
    const clients = [...new Map(state.me.map((m) => [m.client_id, m.client_name])).entries()];
    const reps = shownReports();
    const first = (state.me.find((m) => m.full_name) || {}).full_name || "";
    body.innerHTML = `
      <div class="phead"><p class="eyebrow">Client portal</p><h1>${first ? `Welcome, ${esc(first.split(/\s+/)[0])}` : "Your property reports"}</h1>
        ${clients.length > 1 ? `<div class="pchips" role="group" aria-label="Property"><button type="button" class="${state.filter ? "secondary" : ""} small" data-f="">All properties</button>${clients.map(([id, n]) => `<button type="button" class="${state.filter === String(id) ? "" : "secondary"} small" data-f="${esc(id)}">${esc(n)}</button>`).join("")}</div>` : clients.length ? `<p class="muted">${esc(clients[0][1])}</p>` : ""}</div>
      <section class="pcard pwait" id="pWait"><h2>Waiting for your approval</h2><p class="small muted">Checking…</p></section>
      <section class="pcard"><h2>Your reports</h2>
        ${reps.length ? `<div class="plist">${reps.map((r) => `<a class="prep" href="#/r/${esc(r.id)}">
          <span class="prep-type">${esc(r.type_name)}</span>
          <span class="prep-prop">${esc(r.property || r.client_name)}</span>
          <span class="prep-date">${esc(fmtDate(r.report_date))}</span>
          <span class="prep-open" aria-hidden="true">Open ›</span></a>`).join("")}</div>`
          : `<p class="muted">No reports yet. Reports show up here as soon as we send them.</p>`}
      </section>`;
    $$("[data-f]").forEach((b) => (b.onclick = () => { state.filter = b.dataset.f; renderHome(); }));
    drawWaiting(await computeWaiting());
  }

  function drawWaiting(list) {
    const box = $("#pWait");
    if (!box) return;
    const mine = list.filter(({ rep }) => !state.filter || String(rep.client_id) === state.filter);
    if (!mine.length) { box.innerHTML = `<h2>Waiting for your approval</h2><p class="small muted">Nothing is waiting for you. Thank you!</p>`; box.classList.add("is-clear"); return; }
    box.classList.remove("is-clear");
    box.innerHTML = `<h2>Waiting for your approval <span class="pcount">${mine.length}</span></h2>
      <p class="small muted">Our recommendations that need your OK before we schedule the work. They stay here until you answer.</p>
      <div class="pwlist">${mine.map(({ rep, it }, i) => `<div class="pwitem">
        <div class="pw-text"><b>${esc(firstLine(it))}</b>
          ${String(it.note || "").trim() && it.text ? `<div class="small">${R.richHtml(it.note)}</div>` : ""}
          <div class="small muted">${esc([R.tierShort(it.tier), it.due ? `Due ${R.dueLabel(it)}` : "", it.carried ? `Recommended ${R.shortDate(it.carried)}` : `From the ${fmtDate(rep.report_date)} ${rep.type_name}`].filter(Boolean).join(" · "))}</div>
          <a class="small" href="#/r/${esc(rep.id)}">See it in the report</a></div>
        <div class="pw-btns"><button type="button" class="rp-approve-yes" data-wyes="${i}">Approve</button><button type="button" class="rp-approve-no" data-wno="${i}">Decline</button></div>
      </div>`).join("")}</div>`;
    $$("[data-wyes]", box).forEach((b) => (b.onclick = () => answer(mine[+b.dataset.wyes], "approved", b)));
    $$("[data-wno]", box).forEach((b) => (b.onclick = () => askDecline(mine[+b.dataset.wno], b)));
  }

  async function answer({ rep, it }, decision, btn, note) {
    if (state.preview) { toast("This is a preview. Only the client can approve or decline.", true); return; }
    if (btn) btn.disabled = true;
    try {
      await D.decide(rep, it, decision, note);
      state.approvals = await D.approvals(state.reports.map((r) => r.id));
      toast(decision === "approved" ? "Approved. Thank you! We'll schedule it." : decision === "declined" ? "Got it. We've let your consultant know." : "Answer taken back.");
      await route();
    } catch (e) { toast(e.message, true); if (btn) btn.disabled = false; }
  }
  // Decline: an optional note for the consultant (why, or what instead)
  function askDecline(x, btn) {
    if (state.preview) { toast("This is a preview. Only the client can approve or decline.", true); return; }
    const host = btn.closest(".pwitem, .rp-approve");
    if (!host || host.querySelector(".pdecline")) return;
    host.insertAdjacentHTML("beforeend", `<form class="pdecline"><label class="small" for="dn_${esc(x.it.id)}">Anything we should know? (optional)</label>
      <textarea id="dn_${esc(x.it.id)}" rows="2" maxlength="1000" placeholder="For example: not this year, or please call me first"></textarea>
      <div class="btn-row"><button type="submit" class="rp-approve-no">Decline</button><button type="button" class="ghost small" data-cancel>Cancel</button></div></form>`);
    const f = host.querySelector(".pdecline");
    f.querySelector("textarea").focus();
    f.querySelector("[data-cancel]").onclick = () => f.remove();
    f.onsubmit = (e) => { e.preventDefault(); answer(x, "declined", f.querySelector("button[type=submit]"), f.querySelector("textarea").value.trim()); };
  }

  async function renderReport(id) {
    renderWho();
    const rep = state.reports.find((r) => r.id === id);
    if (!rep) { location.hash = ""; return; }
    body.innerHTML = `<p class="muted" style="text-align:center;margin-top:40px">Opening your report…</p>`;
    let r;
    try { r = await getData(rep); } catch (e) { state.data.delete(rep.id); body.innerHTML = `<div class="pcard"><h1>Report not available</h1><p>${esc(e.message)}</p><p><a href="#">Back to your reports</a></p></div>`; return; }
    document.title = `${r.type_name} · ${r.property || r.client_name} · Harmony Horticulture`;
    const pdf = await D.pdfUrl(rep).catch(() => "");
    body.innerHTML = `<div class="ptools no-print"><a href="#" class="ghost small pback">‹ All reports</a>
        <div class="btn-row">${pdf ? `<a class="btn secondary small" href="${esc(pdf)}" download="${esc(R.fileBase(r))}.pdf" target="_blank" rel="noopener">Download PDF</a>` : ""}<button type="button" class="secondary small" id="pPrint">Print</button></div></div>
      <div class="preport">${R.reportHtml(r, (p) => p.dataUrl || "")}</div>`;
    $("#pPrint").onclick = () => window.print();
    const items = R.addApprovals(body, r, state.approvals.filter((a) => true), true);
    const byKey = new Map([...items.values()].map((it) => [R.approvalKey(it), it]));
    $$("[data-yes]", body).forEach((b) => (b.onclick = () => answer({ rep, it: byKey.get(b.dataset.yes) }, "approved", b)));
    $$("[data-no]", body).forEach((b) => (b.onclick = () => askDecline({ rep, it: byKey.get(b.dataset.no) }, b)));
    $$("[data-undo]", body).forEach((b) => (b.onclick = () => answer({ rep, it: byKey.get(b.dataset.undo) }, "", b)));
    if (!state.preview) D.opened(rep).catch(() => {});
    window.scrollTo(0, 0);
  }

  // -------------------------------------------------------------------
  // Admin preview: an admin who opens the portal sees it as a client
  // would (portal.html?preview=<client id>), read-only. Admins can
  // already read every report, so this uses their own access.
  // -------------------------------------------------------------------
  const REP_COLS = "id, client_id, client_name, property, community, type_name, report_date, sent_at, version, share_token";
  async function startPreview() {
    const id = params.get("preview");
    if (!id) return renderPreviewPicker();
    const { data: c } = await sb.from("clients").select("id, name").eq("id", id).maybeSingle();
    if (!c) return renderPreviewPicker();
    state.preview = c;
    state.me = [{ client_id: c.id, client_name: c.name, full_name: "" }];
    const { data: reps, error } = await sb.from("reports").select(REP_COLS).eq("client_id", c.id).not("share_token", "is", null).not("sent_at", "is", null)
      .order("report_date", { ascending: false }).order("sent_at", { ascending: false });
    if (error) throw error;
    state.reports = reps || [];
    state.approvals = await D.approvals(state.reports.map((r) => r.id));
    document.title = `Preview: ${c.name} · Client portal`;
    await route();
  }
  async function renderPreviewPicker() {
    who.innerHTML = `<a class="btn ghost small" href="index.html">Back to the team app</a>`;
    const [{ data: reps }, { data: logins }] = await Promise.all([
      sb.from("reports").select("client_id, client_name").not("share_token", "is", null).not("sent_at", "is", null),
      sb.from("client_logins").select("client_id"),
    ]);
    const counts = new Map();
    (reps || []).forEach((r) => { if (r.client_id) counts.set(r.client_id, { name: r.client_name, n: ((counts.get(r.client_id) || {}).n || 0) + 1 }); });
    const withLogin = new Set((logins || []).map((l) => l.client_id));
    const list = [...counts.entries()].sort((a, b) => a[1].name.localeCompare(b[1].name));
    body.innerHTML = `<div class="pcard"><p class="eyebrow">Client portal</p><h1>Preview the portal</h1>
      <p>You're signed in as a team admin, so you get a preview here instead of a client's own page. Pick a client to see exactly what they see. Approve and Decline are turned off in the preview.</p>
      ${list.length ? `<div class="plist">${list.map(([id, x]) => `<a class="prep" href="portal.html?preview=${esc(id)}">
        <span class="prep-type">${esc(x.name)}</span><span class="prep-prop">${x.n} sent report${x.n === 1 ? "" : "s"}${withLogin.has(id) ? " · has a login" : ""}</span>
        <span class="prep-date"></span><span class="prep-open" aria-hidden="true">Preview ›</span></a>`).join("")}</div>`
        : `<p class="muted">No client has a sent report yet. Send a report, then come back to preview it.</p>`}
      <p class="small muted">Clients sign in at this same page with their email. To give one a login, use Admin > Client logins in the team app.</p></div>`;
  }

  async function route() {
    const m = /^#\/r\/(.+)$/.exec(location.hash);
    if (m) return renderReport(decodeURIComponent(m[1]));
    document.title = "Your Property Reports · Harmony Horticulture";
    return renderHome();
  }

  async function boot() {
    try {
      const session = await D.session();
      // A "Sign in to approve" link opens a report (#/r/<id>). Remember it
      // through sign-in, since the emailed sign-in link lands on the start page.
      const NEXT = "hh_portal_next";
      if (!session) {
        if (/^#\/r\//.test(location.hash)) { try { localStorage.setItem(NEXT, location.hash); } catch (e) { /* private browsing */ } return renderSignIn("Sign in to open this report and approve or decline items."); }
        return renderSignIn();
      }
      try { const next = localStorage.getItem(NEXT); if (next) { localStorage.removeItem(NEXT); if (!location.hash) history.replaceState(null, "", "portal.html" + next); } } catch (e) { /* private browsing */ }
      state.me = await D.me();
      if (!state.me.length) {
        // Signed in, but not as a client: team members go to the team app
        if (!DEMO) {
          const { data } = await sb.from("profiles").select("id, role, active").eq("id", session.user.id).maybeSingle();
          if (data && data.role === "admin" && data.active) return startPreview();
          if (data) { location.replace("index.html"); return; }
          await D.signOut();
        }
        return renderSignIn("This email doesn't have access to any reports right now. Please contact Harmony Horticulture.");
      }
      state.reports = await D.reports();
      state.approvals = await D.approvals(state.reports.map((r) => r.id));
      await route();
    } catch (e) {
      console.error(e);
      body.innerHTML = `<div class="pcard"><h1>Something went wrong</h1><p>Please refresh the page. If it keeps happening, reply to any report email from us.</p></div>`;
    }
  }

  window.addEventListener("hashchange", () => { if (state.me.length) route(); });
  if (sb) sb.auth.onAuthStateChange((event) => { if (event === "SIGNED_IN" && !state.me.length) boot(); if (event === "SIGNED_OUT") renderSignIn(); });
  boot();
})();
