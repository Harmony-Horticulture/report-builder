// =====================================================================
// Harmony Leads: the lead pipeline for Krista and Kasey.
//
// A board with New, Intake form, Inspection booked, Quoted, Won and Lost,
// Every open lead has a next step and a due date (overdue first), a
// call log so no one calls the same person twice, and the client list,
// QuickBooks and invoice steps follow how we work. Adding or moving a
// lead emails the other admin (supabase/functions/lead-alert).
//
// Uses the same login and the same leads tables as the Leads page
// (../leads.html). New leads from the website, the intake form and the
// hourly check land on the board on their own. Admins only.
// Database: supabase/12_leads_pipeline.sql. Try it with ?demo.
// =====================================================================
(function () {
  const cfg = window.HH_CONFIG || {};
  const params = new URLSearchParams(location.search);
  const LIVE = !!(cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY) && !params.has("demo");
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const pad = (n) => String(n).padStart(2, "0");
  const isoDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const today = () => isoDate(new Date());
  const addDays = (iso, n) => { const d = new Date(iso + "T12:00:00"); d.setDate(d.getDate() + n); return isoDate(d); };
  const daysBetween = (a, b) => Math.round((new Date(b + "T12:00:00") - new Date(a + "T12:00:00")) / 864e5);
  const rootUrl = () => location.origin + location.pathname.replace(/leads-app\/[^/]*$/, "");
  const Q = LIVE ? "" : "?demo";

  // The columns follow how we work: a lead comes in, fills in the intake
  // form, we book the inspection, send the report and QuickBooks estimate
  // (Quoted), they approve the estimate (Won) and we turn it into an
  // invoice. The Leads page keeps finer stages; the board groups them so
  // both pages keep working on the same leads.
  const COLUMNS = [
    { key: "new", label: "New", stages: ["new", "contacted"], set: "new" },
    { key: "intake", label: "Intake form", stages: ["intake_sent", "intake_received"], set: "intake_sent" },
    { key: "visit", label: "Inspection booked", stages: ["scheduled"], set: "scheduled" },
    { key: "quoted", label: "Quoted", stages: ["proposal_sent"], set: "proposal_sent" },
    { key: "won", label: "Won", stages: ["won"], set: "won" },
    { key: "lost", label: "Lost", stages: ["lost"], set: "lost" },
  ];
  const colOf = (stage) => COLUMNS.find((c) => c.stages.includes(stage)) || COLUMNS[0];
  const SUBSTAGE = { contacted: "Called", intake_received: "Intake form back", intake_sent: "Intake form sent" };
  const OPEN = (l) => l.stage !== "won" && l.stage !== "lost";
  const CHANNEL = { phone: "Phone call", text: "Text", email: "Email", website: "Website form", intake_form: "Intake form", referral: "Referral", other: "Other" };
  // Quick outcomes for the call log. "move" is the column a first call suggests.
  const OUTCOMES = [
    { key: "voicemail", label: "Left voicemail", next: "Call again", days: 2 },
    { key: "no_answer", label: "No answer", next: "Call again", days: 1 },
    { key: "texted", label: "Texted them", next: "Check for a reply", days: 1 },
    { key: "spoke_intake", label: "Spoke: sending the intake form", next: "Check the intake form came back", days: 3, move: "intake" },
    { key: "spoke_visit", label: "Spoke: booking the inspection", next: "Send the follow-up email with the inspection date", days: 0, move: "visit" },
    { key: "spoke_quote", label: "Spoke: about the estimate", next: "Follow up on the estimate", days: 5 },
    { key: "spoke_other", label: "Spoke: other", next: "", days: 3 },
    { key: "wrong", label: "Wrong number", next: "Find another way to reach them", days: 1 },
  ];
  const OUTCOME = Object.fromEntries(OUTCOMES.map((o) => [o.key, o]));
  const LOST_REASONS = ["Went with someone else", "Too expensive", "Outside our area", "Not a fit for our services", "Never heard back", "Other"];
  const QB_STEP = "Add to QuickBooks as a customer";
  const EST_STEP = "Send the report and the QuickBooks estimate";
  const FOLLOW_STEP = "Follow up on the estimate";
  const INVOICE_STEP = "Turn the estimate into an invoice in QuickBooks";
  // QuickBooks and payment ticks. "In QuickBooks" is leads.in_quickbooks;
  // the rest live in leads.details.money, set by hand here or by the
  // weekday morning check that reads QuickBooks and the accounting inbox.
  const MONEY = [
    ["qb", "In QB"], ["est_sent", "Estimate sent"], ["est_approved", "Approved"], ["inv_sent", "Invoice sent"], ["paid", "Paid"],
  ];
  const PAID_VIA = ["QuickBooks", "Zelle", "Check", "Other"];
  const money = (l) => ({ ...((l.details && l.details.money) || {}), qb: !!l.in_quickbooks });
  const showMoney = (l) => ["scheduled", "proposal_sent", "won"].includes(l.stage) || MONEY.some(([k]) => k !== "qb" && money(l)[k]);
  const moneyRow = (l) => {
    const m = money(l);
    return `<div class="hl-money">${MONEY.map(([k, lab]) => `<span class="hl-m ${m[k] ? "on" : ""}" title="${esc(lab)}${m[k] ? ": yes" : ": not yet"}">${m[k] ? "✓ " : ""}${esc(k === "paid" && m.paid && m.paid_via ? `Paid (${m.paid_via})` : lab)}</span>`).join("")}</div>`;
  };

  // Older leads: came in more than 6 months ago and nothing is scheduled.
  // They leave the board (nothing is deleted) and live under Older leads.
  // Giving one a next step with a date brings it back.
  const OLD_DAYS = 182;
  const isOld = (l) => !l.next_step_due && String(l.lead_date || l.created_at || "").slice(0, 10) < addDays(today(), -OLD_DAYS);
  // Open leads, plus won leads that still have a step (the invoice)
  const ACTIVE = (l) => OPEN(l) || (l.stage === "won" && !!l.next_step_due);

  // -------------------------------------------------------------------
  // Data: Supabase when connected, otherwise a demo copy in this browser
  // -------------------------------------------------------------------
  function liveStore() {
    const sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    });
    const ok = (res) => { if (res.error) throw new Error(friendly(res.error)); return res.data; };
    let me = null;
    return {
      mode: "live",
      async me() {
        const { data } = await sb.auth.getSession();
        if (!data.session) return null;
        me = ok(await sb.from("profiles").select("id, email, full_name, role, active").eq("id", data.session.user.id).single());
        return me;
      },
      async signIn(email, password) { ok(await sb.auth.signInWithPassword({ email, password })); },
      async signOut() { await sb.auth.signOut(); },
      async resetPassword(email) { ok(await sb.auth.resetPasswordForEmail(email, { redirectTo: rootUrl() + "index.html" })); },
      async leads() { return ok(await sb.from("leads").select("*").order("created_at", { ascending: false })); },
      // Calls and notes for every lead, newest first (small: a few per lead)
      async allNotes() {
        return ok(await sb.from("lead_notes").select("id, lead_id, created_at, author_name, body, automatic, kind, call_outcome").order("created_at", { ascending: false }).limit(5000));
      },
      async update(id, patch) { return ok(await sb.from("leads").update(patch).eq("id", id).select("*").single()); },
      async add(row) { return ok(await sb.from("leads").insert({ ...row, created_by: me && me.id }).select("*").single()); },
      async addNote(lead_id, body, kind = "note", call_outcome = "") {
        return ok(await sb.from("lead_notes").insert({ lead_id, body, kind, call_outcome, author_id: me.id, author_name: me.full_name || me.email }).select("*").single());
      },
      async toClient(lead_id, name) { return ok(await sb.rpc("lead_to_client", { p_lead: lead_id, p_name: name })); },
      async clientName(id) { const r = ok(await sb.from("clients").select("name").eq("id", id).maybeSingle()); return r ? r.name : ""; },
      // Slack message for a lead added by hand, the same as the Leads page
      async notify(lead_id) {
        const { data, error } = await sb.functions.invoke("leads-inbox", { body: { notify_lead_id: lead_id, app_url: rootUrl() } });
        if (error) throw new Error(error.message);
        return data;
      },
      // Email the other admin (Krista <-> Kasey) about a new or moved lead
      async alert(lead_id, event) {
        const { data, error } = await sb.functions.invoke("lead-alert", { body: { lead_id, event, app_url: rootUrl() } });
        if (error) throw new Error(error.message);
        return data;
      },
      onChange(fn) {
        sb.channel("hl-leads").on("postgres_changes", { event: "*", schema: "public", table: "leads" }, fn).subscribe();
      },
    };
  }

  function demoStore() {
    const KEY = "hh-leads-app-demo-v2";
    const now = Date.now();
    const day = 864e5;
    const d = (n) => isoDate(new Date(now + n * day));
    const ts = (n) => new Date(now + n * day).toISOString();
    const seed = () => {
      const L = (id, n, o) => ({
        id, lead_date: d(n), created_at: ts(n), updated_at: ts(n), project_name: "", contact_name: "", company: "", email: "", phone: "",
        address: "", property_type: "", service: "", request: "", goals: "", budget: "", channel: "phone", heard_about: "", stage: "new",
        next_steps: "", next_step_due: null, zone_quote: null, site_notes: "", in_quickbooks: false, closed_reason: "", client_id: null, won_at: null, details: {}, ...o,
      });
      return {
        clients: [],
        leads: [
          L("d1", 0, { project_name: "Marigold Residence", contact_name: "Jamie Marigold", email: "jamie@example.com", phone: "480-555-0101", address: "100 E Example Rd, Scottsdale, AZ 85260", channel: "website", request: "Citrus grove looks stressed after the summer. Limes dropping leaves.", next_steps: "Call back", next_step_due: d(0) }),
          L("d2", -1, { project_name: "Saguaro Heights HOA", contact_name: "Pat Rivera", company: "Saguaro Heights HOA", email: "pat@example.org", phone: "602-555-0144", channel: "intake_form", stage: "intake_received", request: "Common area plants failing near the entrance." }),
          L("d3", -4, { project_name: "Ocotillo Residence", contact_name: "Chris Ocotillo", phone: "480-555-0177", stage: "contacted", request: "Two palms dying in the back yard.", next_steps: "Call again", next_step_due: d(-2) }),
          L("d4", -8, { project_name: "Agave Residence", contact_name: "Sam Agave", email: "sam@example.net", phone: "602-555-0122", channel: "text", stage: "scheduled", request: "Roses keep dying, wants a diagnosis.", next_steps: "Inspection", in_quickbooks: false, next_step_due: d(2), zone_quote: 350 }),
          L("d5", -12, { project_name: "Cholla Estate", contact_name: "Morgan Cholla", email: "morgan@example.com", phone: "480-555-0155", channel: "referral", stage: "proposal_sent", request: "Monthly oversight for a 3-acre estate.", next_steps: "Follow up on the proposal", next_step_due: d(-1) }),
          L("d6", -20, { project_name: "Palo Verde Residence", contact_name: "Alex Verde", email: "alex@example.com", phone: "480-555-0199", stage: "won", won_at: ts(-2), request: "Monthly oversight of the estate grounds.", in_quickbooks: true }),
          L("d8", -300, { project_name: "Yucca Residence", contact_name: "Lee Yucca", phone: "480-555-0166", channel: "intake_form", stage: "intake_received", request: "Irrigation check before summer." }),
          L("d7", -25, { project_name: "Mesquite Residence", contact_name: "Robin Mesquite", phone: "602-555-0133", stage: "lost", closed_reason: "Went with someone else", request: "Lemon tree dying." }),
        ],
        notes: [
          { id: 1, lead_id: "d3", created_at: ts(-3), author_name: "Kasey", automatic: false, kind: "call", call_outcome: "voicemail", body: "Left voicemail" },
          { id: 2, lead_id: "d4", created_at: ts(-6), author_name: "Krista", automatic: false, kind: "call", call_outcome: "spoke_visit", body: "Spoke: booking the inspection. Gate code is on the intake." },
        ],
      };
    };
    const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || seed(); } catch (e) { return seed(); } };
    let db = load();
    const save = () => { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { /* private mode */ } };
    const me = { id: "demo-admin", email: "demo@harmonyhorticulture.com", full_name: "Demo Admin", role: "admin", active: true };
    const note = (lead_id, body, o = {}) => { const n = { id: Date.now() + Math.random(), lead_id, body, created_at: new Date().toISOString(), author_name: me.full_name, automatic: false, kind: "note", call_outcome: "", ...o }; db.notes.push(n); return n; };
    return {
      mode: "demo",
      async me() { return me; },
      async signIn() {}, async signOut() { localStorage.removeItem(KEY); db = seed(); },
      async resetPassword() {},
      async leads() { return db.leads.map((l) => ({ ...l })); },
      async allNotes() { return db.notes.slice().sort((a, b) => b.created_at.localeCompare(a.created_at)); },
      async update(id, patch) {
        const l = db.leads.find((x) => x.id === id);
        if (patch.stage && patch.stage !== l.stage) {
          note(id, "Stage changed to " + colOf(patch.stage).label, { automatic: true });
          l.won_at = patch.stage === "won" ? new Date().toISOString() : null;
        }
        Object.assign(l, patch, { updated_at: new Date().toISOString() });
        save();
        return { ...l };
      },
      async add(row) {
        const l = { id: "d" + Date.now(), created_at: new Date().toISOString(), updated_at: new Date().toISOString(), lead_date: today(), project_name: "", contact_name: "",
          company: "", email: "", phone: "", address: "", request: "", channel: "phone", stage: "new", next_steps: "", next_step_due: null, in_quickbooks: false,
          closed_reason: "", client_id: null, details: {}, ...row };
        db.leads.push(l); save(); return { ...l };
      },
      async addNote(lead_id, body, kind = "note", call_outcome = "") { const n = note(lead_id, body, { kind, call_outcome }); save(); return n; },
      async toClient(lead_id, name) {
        const l = db.leads.find((x) => x.id === lead_id);
        let c = db.clients.find((x) => x.name.toLowerCase() === name.toLowerCase());
        if (!c) { c = { id: db.clients.length + 1, name }; db.clients.push(c); }
        l.client_id = c.id;
        note(lead_id, `Added to the client list as "${name}" (Time Tracker and reports)`, { automatic: true });
        save();
        return c.id;
      },
      async clientName(id) { const c = db.clients.find((x) => x.id === id); return c ? c.name : ""; },
      async notify() { return { slack: "demo" }; },
      async alert() { return { ok: true, sent: 0 }; },
      onChange() {},
    };
  }

  function friendly(err) {
    const msg = (err && (err.message || String(err))) || "Something went wrong.";
    if (/row-level security|permission denied/i.test(msg)) return "You don't have permission to do that.";
    if (/Invalid login credentials/i.test(msg)) return "That email and password don't match.";
    if (/next_step_due|call_outcome|lead_to_client|column .*kind/i.test(msg)) return "Harmony Leads isn't set up in Supabase yet. Run supabase/12_leads_pipeline.sql once.";
    if (/Failed to fetch|NetworkError/i.test(msg)) return "Can't reach the server. Check your connection and try again.";
    return msg;
  }

  const S = LIVE ? liveStore() : demoStore();
  const state = { me: null, leads: [], notes: [], q: "", showOldClosed: false, openId: null };

  // -------------------------------------------------------------------
  // Small helpers
  // -------------------------------------------------------------------
  let toastTimer = null;
  function toast(msg, isError) {
    const t = $("#toast");
    t.textContent = msg;
    t.className = "toast" + (isError ? " error" : "");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.add("hidden"), isError ? 6000 : 2600);
  }
  const fail = (e) => { console.error(e); toast(friendly(e), true); };
  function modal(html, cls = "") {
    const root = $("#modalRoot");
    root.innerHTML = `<div class="modal-back"><div class="modal ${cls}" role="dialog" aria-modal="true">${html}</div></div>`;
    const m = $(".modal", root);
    const close = () => { if ($(".modal", root) === m) { root.innerHTML = ""; state.openId = null; } };
    $(".modal-back", root).addEventListener("click", (e) => { if (e.target.classList.contains("modal-back")) close(); });
    $$("[data-close]", m).forEach((b) => (b.onclick = close));
    return { m, close };
  }
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); }
    catch (e) { const ta = document.createElement("textarea"); ta.value = text; document.body.appendChild(ta); ta.select(); document.execCommand("copy"); ta.remove(); }
    toast("Copied");
  }
  const name = (l) => l.project_name || l.company || l.contact_name || l.email || l.phone || "Unnamed lead";
  const niceDate = (iso) => { if (!iso) return ""; const d = new Date(String(iso).length <= 10 ? iso + "T12:00:00" : iso); return d.toLocaleDateString("en-US", { month: "short", day: "numeric" }); };
  function ago(iso) {
    const n = daysBetween(isoDate(new Date(iso)), today());
    return n <= 0 ? "today" : n === 1 ? "yesterday" : `${n} days ago`;
  }
  // "Dec 9, 2026": the day the lead came in
  const cameIn = (l) => { const v = String(l.lead_date || l.created_at || "").slice(0, 10); return v ? new Date(v + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : ""; };
  const notesFor = (id) => state.notes.filter((n) => n.lead_id === id);
  const callsFor = (id) => notesFor(id).filter((n) => n.kind === "call");
  // How a due date reads, and how urgent it is
  function due(l) {
    if (!ACTIVE(l)) return null;
    if (!l.next_step_due) return { cls: "none", text: l.next_steps ? "No date" : "No next step" };
    const n = daysBetween(today(), l.next_step_due);
    if (n < 0) return { cls: "over", text: n === -1 ? "Overdue 1 day" : `Overdue ${-n} days` };
    if (n === 0) return { cls: "today", text: "Due today" };
    if (n === 1) return { cls: "soon", text: "Tomorrow" };
    return { cls: "later", text: niceDate(l.next_step_due) };
  }
  // Overdue first, then soonest due, then no date, then newest
  function byUrgency(a, b) {
    const da = a.next_step_due || "9999", db = b.next_step_due || "9999";
    return da.localeCompare(db) || String(b.created_at).localeCompare(String(a.created_at));
  }
  const matches = (l) => {
    if (!state.q) return true;
    const hay = [name(l), l.contact_name, l.company, l.email, l.phone, l.address, l.request, l.next_steps].join(" ").toLowerCase();
    return state.q.toLowerCase().split(/\s+/).every((w) => hay.includes(w));
  };

  // -------------------------------------------------------------------
  // Sign in (admins only)
  // -------------------------------------------------------------------
  function showAuth(msg) {
    $("#loading").classList.add("hidden");
    $("#appView").classList.add("hidden");
    $("#authView").classList.remove("hidden");
    $("#authContent").innerHTML = `
      <h1>Sign in</h1>
      ${msg ? `<p class="error-text" style="text-align:center">${esc(msg)}</p>` : ""}
      <form id="signInForm">
        <div class="field"><label for="em">Email</label><input id="em" type="email" autocomplete="username" required></div>
        <div class="field"><label for="pw">Password</label><input id="pw" type="password" autocomplete="current-password" required></div>
        <button type="submit" style="width:100%">Sign in</button>
      </form>
      <p class="small muted" style="text-align:center;margin-top:14px">Same email and password as the Reports app and the Time Tracker.
        <a href="#" id="forgot">Forgot it?</a></p>`;
    $("#signInForm").onsubmit = async (e) => {
      e.preventDefault();
      try { await S.signIn($("#em").value.trim(), $("#pw").value); await start(); } catch (err) { showAuth(friendly(err)); }
    };
    $("#forgot").onclick = async (e) => {
      e.preventDefault();
      const em = $("#em").value.trim();
      if (!em) return toast("Type your email first, then tap Forgot it?", true);
      try { await S.resetPassword(em); toast("Check your email for a link to set a new password."); } catch (err) { fail(err); }
    };
  }

  async function start() {
    try {
      state.me = await S.me();
      if (!state.me) return showAuth();
      if (!state.me.active) return showAuth("Your account is switched off.");
      if (state.me.role !== "admin") return showAuth("Harmony Leads is only open to Krista and Kasey.");
      renderShell();
      await reload();
      S.onChange(() => { clearTimeout(state.rt); state.rt = setTimeout(() => reload().catch(() => {}), 800); });
      const m = location.hash.match(/lead=([\w-]+)/);
      if (m) openLead(m[1]);
      if (location.hash === "#add") openAdd();
    } catch (e) {
      showAuth(friendly(e));
    }
  }

  function renderShell() {
    $("#loading").classList.add("hidden");
    $("#authView").classList.add("hidden");
    $("#appView").classList.remove("hidden");
    $("#demoBanner").classList.toggle("hidden", S.mode !== "demo");
    $("#whoName").textContent = state.me.full_name || state.me.email;
    $("#homeLink").href = "../home.html" + Q;
    $("#fullLeadsLink").href = "../leads.html" + Q;
    $("#dashLink").href = "../dashboard.html" + Q;
    $("#sopsLink").href = "../sops.html" + Q;
    $("#ttLink").href = cfg.TIME_TRACKER_URL || "https://harmony-horticulture.github.io/time-tracker/";
    const menu = $("#menu");
    $("#menuBtn").onclick = (e) => { e.stopPropagation(); menu.classList.toggle("hidden"); };
    document.addEventListener("click", (e) => { if (!menu.contains(e.target)) menu.classList.add("hidden"); });
    $("#addBtn").onclick = () => openAdd();
    $("#signOutBtn").onclick = async () => { await S.signOut(); location.reload(); };
    setupInstall();
  }

  async function reload() {
    const [leads, notes] = await Promise.all([S.leads(), S.allNotes()]);
    state.leads = leads;
    state.notes = notes;
    renderBoard();
  }

  // -------------------------------------------------------------------
  // The board
  // -------------------------------------------------------------------
  function renderBoard() {
    const t = today();
    const open = state.leads.filter(ACTIVE);
    const overdue = open.filter((l) => l.next_step_due && l.next_step_due < t);
    const dueToday = open.filter((l) => l.next_step_due === t);
    const noStep = state.leads.filter((l) => OPEN(l) && !l.next_step_due && !isOld(l));
    const older = state.leads.filter(isOld);
    const focus = overdue.concat(dueToday).sort(byUrgency);
    const cutoff = addDays(t, -90);
    const scrollers = Object.fromEntries($$(".hl-col-body").map((el) => [el.dataset.col, el.scrollTop]));
    const boardScroll = $(".hl-board") ? $(".hl-board").scrollLeft : 0;

    $("#view").innerHTML = `
      <section class="hl-focus">
        <div class="hl-focus-head">
          <div>
            <p class="eyebrow">Today</p>
            <h1>${focus.length ? `${focus.length} to do` : "All caught up"}</h1>
          </div>
          <div class="hl-stats">
            <span class="hl-stat over">${overdue.length} overdue</span>
            <span class="hl-stat today">${dueToday.length} due today</span>
            <button type="button" class="hl-stat none" id="noStepBtn" ${noStep.length ? "" : "disabled"}>${noStep.length} with no due date</button>
          </div>
        </div>
        ${focus.length ? `<div class="hl-focus-list">${focus.map(focusRow).join("")}</div>`
          : `<p class="muted small">Nothing overdue or due today. New leads from the website, the intake form and calls show up in New.</p>`}
      </section>

      <div class="hl-tools">
        <input id="search" type="search" placeholder="Search name, phone, email, address…" value="${esc(state.q)}" aria-label="Search leads">
        <label class="check small"><input type="checkbox" id="oldClosed" ${state.showOldClosed ? "checked" : ""}> Show Won and Lost older than 90 days</label>
        <button type="button" class="secondary small" id="olderBtn">Older leads (${older.length})</button>
      </div>

      <nav class="hl-jump" aria-label="Go to a column">${COLUMNS.map((c) => `<button type="button" data-jump="${c.key}">${esc(c.label)}</button>`).join("")}</nav>
      <div class="hl-board" id="board">
        ${COLUMNS.map((c) => {
          let rows = state.leads.filter((l) => c.stages.includes(l.stage) && matches(l) && !isOld(l));
          let hidden = 0;
          if ((c.key === "won" || c.key === "lost") && !state.showOldClosed) {
            const keep = rows.filter((l) => (l.won_at || l.updated_at || "").slice(0, 10) >= cutoff || ACTIVE(l));
            hidden = rows.length - keep.length;
            rows = keep;
          }
          rows.sort(c.key === "won" || c.key === "lost" ? (a, b) => String(b.won_at || b.updated_at).localeCompare(String(a.won_at || a.updated_at)) : byUrgency);
          return `<section class="hl-col" data-col="${c.key}">
            <header class="hl-col-head"><span>${esc(c.label)}</span><span class="hl-count">${rows.length}</span></header>
            <div class="hl-col-body" data-col="${c.key}">
              ${rows.map(card).join("") || `<p class="hl-empty">No leads here</p>`}
              ${hidden ? `<p class="hl-empty">${hidden} older not shown</p>` : ""}
            </div>
          </section>`;
        }).join("")}
      </div>`;

    $$(".hl-col-body").forEach((el) => { if (scrollers[el.dataset.col]) el.scrollTop = scrollers[el.dataset.col]; });
    if (boardScroll) $(".hl-board").scrollLeft = boardScroll;
    $("#search").oninput = (e) => { state.q = e.target.value; const pos = e.target.selectionStart; renderBoard(); const s = $("#search"); s.focus(); s.setSelectionRange(pos, pos); };
    $("#oldClosed").onchange = (e) => { state.showOldClosed = e.target.checked; renderBoard(); };
    $("#olderBtn").onclick = () => showOlder();
    $$("[data-jump]").forEach((b) => (b.onclick = () => {
      const col = $(`.hl-col[data-col="${b.dataset.jump}"]`);
      $(".hl-board").scrollTo({ left: col.offsetLeft - $(".hl-board").offsetLeft, behavior: "smooth" });
    }));
    $("#noStepBtn").onclick = () => showNoStep(noStep);
    $$("[data-open]").forEach((el) => (el.onclick = (e) => { if (e.target.closest("a")) return; openLead(el.dataset.open); }));
    setupDrag();
  }

  function focusRow(l) {
    const d = due(l);
    return `<button type="button" class="hl-focus-row" data-open="${esc(l.id)}">
      <span class="hl-due ${d.cls}">${esc(d.text)}</span>
      <span class="hl-focus-name">${esc(name(l))}</span>
      <span class="hl-focus-step">${esc(l.next_steps || "Next step not written")}</span>
      <span class="hl-focus-col">${esc(colOf(l.stage).label)}</span>
    </button>`;
  }

  function card(l) {
    const d = due(l);
    const calls = callsFor(l.id);
    const last = calls[0];
    const sub = SUBSTAGE[l.stage];
    const invTodo = l.stage === "won" && l.next_steps === INVOICE_STEP;
    return `<article class="hl-card ${d && d.cls === "over" ? "is-over" : ""}" draggable="true" data-id="${esc(l.id)}" data-open="${esc(l.id)}" tabindex="0">
      <div class="hl-card-name">${esc(name(l))}</div>
      ${l.contact_name && l.contact_name !== name(l) ? `<div class="hl-card-sub">${esc(l.contact_name)}</div>` : ""}
      <div class="hl-card-came">Came in ${esc(cameIn(l))}</div>
      ${l.request ? `<div class="hl-card-ask">${esc(l.request)}</div>` : ""}
      ${sub ? `<div class="hl-tag">${esc(sub)}</div>` : ""}
      ${d ? `<div class="hl-card-next"><span class="hl-due ${d.cls}">${esc(d.text)}</span> ${esc(l.next_steps || "")}</div>` : ""}
      ${l.stage === "lost" && l.closed_reason ? `<div class="hl-card-sub">${esc(l.closed_reason)}</div>` : ""}
      ${l.stage === "won" ? `<div class="hl-card-sub">${l.client_id ? "✓ On the client list" : "Not on the client list yet"}${invTodo ? ` · <strong class="hl-pink">Invoice to make</strong>` : ""}</div>` : ""}
      ${l.stage === "proposal_sent" && !l.in_quickbooks ? `<div class="hl-card-sub"><strong class="hl-pink">Not in QuickBooks yet</strong></div>` : ""}
      ${showMoney(l) ? moneyRow(l) : ""}
      <div class="hl-card-foot">
        <span>${last ? `📞 ${esc((OUTCOME[last.call_outcome] || {}).label || "Called")} · ${esc(ago(last.created_at))}` : OPEN(l) ? "Not called yet" : ""}</span>
        ${l.phone && OPEN(l) ? `<a class="hl-call" href="tel:${esc(l.phone.replace(/[^\d+]/g, ""))}" aria-label="Call ${esc(name(l))}">Call</a>` : ""}
      </div>
    </article>`;
  }

  // Older leads: everything over 6 months old with nothing scheduled
  function showOlder() {
    const list = state.leads.filter(isOld).sort((a, b) => String(b.lead_date || b.created_at).localeCompare(String(a.lead_date || a.created_at)));
    const { m } = modal(`<p class="eyebrow">Off the board, not deleted</p><h2>Older leads (${list.length})</h2>
      <p class="small muted">Leads that came in more than 6 months ago with nothing scheduled. To bring one back to the board, open it and give it a next step with a date.</p>
      <div class="field"><input id="olderQ" type="search" placeholder="Search older leads"></div>
      <div id="olderList"></div>
      <div class="btn-row" style="margin-top:16px"><button type="button" class="secondary" data-close>Close</button></div>`, "wide");
    const draw = () => {
      const q = $("#olderQ", m).value.toLowerCase().trim();
      const rows = list.filter((l) => !q || [name(l), l.contact_name, l.email, l.phone, l.address, l.request].join(" ").toLowerCase().includes(q));
      $("#olderList", m).innerHTML = COLUMNS.map((c) => {
        const r = rows.filter((l) => c.stages.includes(l.stage));
        return r.length ? `<h3 style="margin-top:14px">${esc(c.label)} <span class="muted small">(${r.length})</span></h3><div class="hl-focus-list">${r.map((l) =>
          `<button type="button" class="hl-focus-row" data-pick="${esc(l.id)}"><span class="hl-due later">${esc(niceDate(l.lead_date || l.created_at))}, ${esc(String(l.lead_date || l.created_at).slice(0, 4))}</span><span class="hl-focus-name">${esc(name(l))}</span><span class="hl-focus-step">${esc(l.request || l.next_steps || "")}</span><span class="hl-focus-col">${esc(SUBSTAGE[l.stage] || c.label)}</span></button>`).join("")}</div>` : "";
      }).join("") || `<p class="muted">No older leads${q ? " match" : ""}.</p>`;
      $$("[data-pick]", m).forEach((b) => (b.onclick = () => openLead(b.dataset.pick)));
    };
    $("#olderQ", m).oninput = draw;
    draw();
  }

  function showNoStep(list) {
    const { m } = modal(`<h2>No due date yet</h2>
      <p class="small muted">Open leads without a next step date. Give each one a next step so it shows up when it's due.</p>
      <div class="hl-focus-list">${list.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))).map((l) =>
        `<button type="button" class="hl-focus-row" data-pick="${esc(l.id)}"><span class="hl-due none">${esc(niceDate(l.lead_date || l.created_at))}</span><span class="hl-focus-name">${esc(name(l))}</span><span class="hl-focus-step">${esc(l.next_steps || l.request || "")}</span><span class="hl-focus-col">${esc(colOf(l.stage).label)}</span></button>`).join("")}</div>
      <div class="btn-row" style="margin-top:16px"><button type="button" class="secondary" data-close>Close</button></div>`, "wide");
    $$("[data-pick]", m).forEach((b) => (b.onclick = () => openLead(b.dataset.pick)));
  }

  // Drag a card to another column (mouse or trackpad). On a phone, open
  // the lead and tap the column under "Move to".
  function setupDrag() {
    let dragId = null;
    $$(".hl-card").forEach((c) => {
      c.addEventListener("dragstart", (e) => { dragId = c.dataset.id; c.classList.add("dragging"); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", dragId); });
      c.addEventListener("dragend", () => { c.classList.remove("dragging"); $$(".hl-col").forEach((x) => x.classList.remove("drop")); });
      c.addEventListener("keydown", (e) => { if (e.key === "Enter") openLead(c.dataset.id); });
    });
    $$(".hl-col").forEach((col) => {
      col.addEventListener("dragover", (e) => { if (!dragId) return; e.preventDefault(); col.classList.add("drop"); });
      col.addEventListener("dragleave", (e) => { if (!col.contains(e.relatedTarget)) col.classList.remove("drop"); });
      col.addEventListener("drop", (e) => {
        e.preventDefault();
        col.classList.remove("drop");
        const id = dragId || e.dataTransfer.getData("text/plain");
        dragId = null;
        if (id) moveTo(id, col.dataset.col);
      });
    });
  }

  // -------------------------------------------------------------------
  // Moving a lead between columns
  // -------------------------------------------------------------------
  async function moveTo(id, colKey, after) {
    const l = state.leads.find((x) => x.id === id);
    const col = COLUMNS.find((c) => c.key === colKey);
    if (!l || !col || col.stages.includes(l.stage)) return;
    if (colKey === "won") return wonFlow(l, after);
    if (colKey === "lost") return lostFlow(l, after);
    if (colKey === "visit") return visitFlow(l, after);
    if (colKey === "quoted") return quotedFlow(l, after);
    try {
      const patch = { stage: col.set };
      if (colKey === "intake" && !l.next_steps) { patch.next_steps = "Check the intake form came back"; patch.next_step_due = addDays(today(), 3); }
      await saveLead(l, patch);
      toast(`${name(l)} moved to ${col.label}`);
      if (after) after();
    } catch (e) { fail(e); }
  }

  async function saveLead(l, patch) {
    const before = l.stage;
    const row = await S.update(l.id, patch);
    Object.assign(l, row);
    if (patch.stage && patch.stage !== before) emailOther(l.id, "moved");
    if (patch.stage) state.notes = await S.allNotes();
    renderBoard();
    return l;
  }

  // Add to the client list the Time Tracker and reports share
  async function ensureClient(l, nm) {
    if (l.client_id) return;
    await S.toClient(l.id, nm || name(l));
    Object.assign(l, (await S.leads()).find((x) => x.id === l.id) || {});
  }
  const clientField = (l) => l.client_id ? "" : `
    <label class="check"><input type="checkbox" id="addCl" checked> Add them to the client list (Time Tracker and reports)</label>
    <div class="field" style="margin-top:8px"><label for="clientName">Client name</label><input id="clientName" value="${esc(name(l))}">
      <div class="hint">Use the name you'll use in QuickBooks. If a client already has this name, the lead is linked to it.</div></div>`;
  const readClient = (m) => ($("#addCl", m) && $("#addCl", m).checked ? ($("#clientName", m).value.trim() || null) : null);

  // Inspection booked: the date goes in as the next step, and the client
  // goes on the client list so the inspection time can be logged.
  function visitFlow(l, after) {
    const { m, close } = modal(`<p class="eyebrow">Inspection booked</p><h2>${esc(name(l))}</h2>
      <div class="field"><label for="inspDate">Inspection date</label><input type="date" id="inspDate" value="${esc(l.next_step_due && l.next_step_due >= today() ? l.next_step_due : addDays(today(), 1))}"></div>
      <label class="check"><input type="checkbox" id="followSent"> The follow-up email with the inspection details is sent</label>
      <div style="margin-top:12px">${clientField(l)}</div>
      <div class="btn-row" style="margin-top:12px"><button type="button" id="visitSave">Save</button><button type="button" class="secondary" data-close>Cancel</button></div>`);
    $("#visitSave", m).onclick = async () => {
      const d = $("#inspDate", m).value;
      if (!d) return toast("Pick the inspection date", true);
      const nm = readClient(m);
      const btn = $("#visitSave", m);
      btn.disabled = true;
      try {
        const emailed = $("#followSent", m).checked;
        await saveLead(l, { stage: "scheduled", next_steps: emailed ? "Inspection" : "Send the follow-up email with the inspection details", next_step_due: emailed ? d : today() });
        if (emailed) await S.addNote(l.id, `Follow-up email sent. Inspection on ${niceDate(d)}`);
        if (nm) await ensureClient(l, nm);
        await reload();
        close();
        toast(`${name(l)}: inspection booked for ${niceDate(d)}`);
        if (after) after();
      } catch (e) { btn.disabled = false; fail(e); }
    };
  }

  // Quoted: QuickBooks needs them as a customer before the estimate
  function quotedFlow(l, after) {
    const { m, close } = modal(`<p class="eyebrow">Quoted</p><h2>${esc(name(l))}</h2>
      <p class="small">QuickBooks needs them as a customer before you can make the estimate.</p>
      ${l.in_quickbooks ? `<p>✓ Already in QuickBooks</p>` : `<pre class="hl-qb">${esc(qbBlock(l))}</pre>
      <div class="btn-row" style="margin-bottom:10px"><button type="button" class="secondary small" id="qbCopy">Copy for QuickBooks</button></div>
      <label class="check"><input type="checkbox" id="inQbNow"> They're in QuickBooks as a customer</label>`}
      <label class="check" style="margin-top:8px"><input type="checkbox" id="estSent"> The inspection report and estimate are sent</label>
      <div style="margin-top:12px">${clientField(l)}</div>
      <div class="btn-row" style="margin-top:12px"><button type="button" id="qSave">Move to Quoted</button><button type="button" class="secondary" data-close>Cancel</button></div>`);
    if ($("#qbCopy", m)) $("#qbCopy", m).onclick = () => copy(qbBlock(l));
    $("#qSave", m).onclick = async () => {
      const inQb = l.in_quickbooks || ($("#inQbNow", m) && $("#inQbNow", m).checked);
      const sent = $("#estSent", m).checked;
      const nm = readClient(m);
      const btn = $("#qSave", m);
      btn.disabled = true;
      try {
        const patch = { stage: "proposal_sent", in_quickbooks: !!inQb };
        if (!inQb) { patch.next_steps = QB_STEP; patch.next_step_due = today(); }
        else if (!sent) { patch.next_steps = EST_STEP; patch.next_step_due = today(); }
        else { patch.next_steps = FOLLOW_STEP; patch.next_step_due = addDays(today(), 5); }
        await saveLead(l, patch);
        if (inQb && !l.in_quickbooks) await S.addNote(l.id, "Added in QuickBooks");
        if (sent) await S.addNote(l.id, "Inspection report and estimate sent");
        if (nm) await ensureClient(l, nm);
        await reload();
        close();
        toast(`${name(l)} moved to Quoted · next: ${patch.next_steps}`);
        if (after) after();
      } catch (e) { btn.disabled = false; fail(e); }
    };
  }

  function lostFlow(l, after) {
    const { m, close } = modal(`<p class="eyebrow">Lost</p><h2>${esc(name(l))}</h2>
      <div class="field"><label>Why didn't it go ahead?</label>
        <div class="hl-chips">${LOST_REASONS.map((r) => `<button type="button" class="hl-chip ${l.closed_reason === r ? "on" : ""}" data-r="${esc(r)}">${esc(r)}</button>`).join("")}</div></div>
      <div class="field"><label for="lostNote">Anything to remember (optional)</label><input id="lostNote" value=""></div>
      <div class="btn-row"><button type="button" id="lostSave">Mark lost</button><button type="button" class="secondary" data-close>Cancel</button></div>`);
    let reason = l.closed_reason || "";
    $$("[data-r]", m).forEach((b) => (b.onclick = () => { reason = b.dataset.r; $$("[data-r]", m).forEach((x) => x.classList.toggle("on", x === b)); }));
    $("#lostSave", m).onclick = async () => {
      if (!reason) return toast("Pick a reason", true);
      const extra = $("#lostNote", m).value.trim();
      try {
        await saveLead(l, { stage: "lost", closed_reason: extra ? `${reason}: ${extra}` : reason, next_steps: "", next_step_due: null });
        close();
        toast(`${name(l)} marked lost`);
        if (after) after();
      } catch (e) { fail(e); }
    };
  }

  // Won = they approved the estimate. Make sure they're on the client
  // list, then the next step is turning the estimate into an invoice.
  function wonFlow(l, after) {
    const { m, close } = modal(`<p class="eyebrow">Won: estimate approved</p><h2>${esc(name(l))}</h2>
      <p class="small">Next step: <strong>${esc(INVOICE_STEP)}</strong>. It stays on your Today list until you tap <strong>Invoice made</strong>.</p>
      <label class="check"><input type="checkbox" id="invDone"> I've already turned the estimate into an invoice</label>
      <div style="margin-top:12px">${clientField(l)}</div>
      <div class="btn-row" style="margin-top:12px"><button type="button" id="wonSave">Mark won</button><button type="button" class="secondary" data-close>Cancel</button></div>`);
    $("#wonSave", m).onclick = async () => {
      const nm = readClient(m);
      const done = $("#invDone", m).checked;
      const btn = $("#wonSave", m);
      btn.disabled = true;
      try {
        await saveLead(l, { stage: "won", in_quickbooks: true, next_steps: done ? "" : INVOICE_STEP, next_step_due: done ? null : today() });
        if (done) await S.addNote(l.id, "Estimate turned into an invoice");
        if (nm) await ensureClient(l, nm);
        await reload();
        close();
        toast(`${name(l)} marked won`);
        if (after) after();
      } catch (e) { btn.disabled = false; fail(e); }
    };
  }

  // Never holds up the save: a failed email shows a note and that's all
  function emailOther(id, event) {
    S.alert(id, event).catch(() => toast("Saved, but the email to the other admin couldn't be sent.", true));
  }

  function qbBlock(l) {
    return [
      name(l), l.contact_name && `Contact: ${l.contact_name}`, l.company && `Company: ${l.company}`,
      l.email && `Email: ${l.email}`, l.phone && `Phone: ${l.phone}`, l.address && `Address: ${l.address}`,
    ].filter(Boolean).join("\n");
  }

  // Finishing one of the QuickBooks steps sets up the next one
  async function finishStep(l) {
    const step = l.next_steps;
    const patch = { next_steps: "", next_step_due: null };
    if (step === QB_STEP) { patch.in_quickbooks = true; patch.next_steps = EST_STEP; patch.next_step_due = today(); }
    else if (step === EST_STEP) { patch.next_steps = FOLLOW_STEP; patch.next_step_due = addDays(today(), 5); }
    const note = { [QB_STEP]: "Added in QuickBooks", [EST_STEP]: "Inspection report and estimate sent", [INVOICE_STEP]: "Estimate turned into an invoice" }[step] || (step ? "Done: " + step : "");
    if (note) await S.addNote(l.id, note);
    await saveLead(l, patch);
    state.notes = await S.allNotes();
    renderBoard();
    return patch.next_steps;
  }

  // -------------------------------------------------------------------
  // One lead: contact, next step, call log, move, history
  // -------------------------------------------------------------------
  async function openLead(id) {
    const l = state.leads.find((x) => x.id === id);
    if (!l) return toast("That lead isn't here any more.", true);
    state.openId = id;
    const col = colOf(l.stage);
    const t = today();
    const calls = callsFor(id);
    const hist = notesFor(id);
    const clientName = l.client_id ? await S.clientName(l.client_id).catch(() => "") : "";
    const tel = (l.phone || "").replace(/[^\d+]/g, "");
    const quick = [["Today", t], ["Tomorrow", addDays(t, 1)], ["In 3 days", addDays(t, 3)], ["Next week", addDays(t, 7)]];

    const { m, close } = modal(`
      <div class="hl-lead-head">
        <div><p class="eyebrow">${esc(col.label)}${SUBSTAGE[l.stage] ? " · " + esc(SUBSTAGE[l.stage]) : ""}</p><h2>${esc(name(l))}</h2>
          <div class="small muted">${esc(CHANNEL[l.channel] || l.channel || "")} · came in ${esc(niceDate(l.lead_date || l.created_at))}</div></div>
        <button type="button" class="ghost hl-x" data-close aria-label="Close">✕</button>
      </div>

      ${isOld(l) ? `<p class="hl-old-note">This lead is under <strong>Older leads</strong>. Give it a next step with a date to bring it back to the board.</p>` : ""}
      <div class="hl-contact">
        ${l.contact_name ? `<div><strong>${esc(l.contact_name)}</strong>${l.company ? " · " + esc(l.company) : ""}</div>` : ""}
        <div class="btn-row">
          ${tel ? `<a class="btn" href="tel:${esc(tel)}">Call ${esc(l.phone)}</a><a class="btn secondary-btn" href="sms:${esc(tel)}">Text</a>` : ""}
          ${l.email ? `<a class="btn secondary-btn" href="mailto:${esc(l.email)}">Email</a>` : ""}
        </div>
        ${l.address ? `<div class="small">${esc(l.address)}</div>` : ""}
        ${l.request ? `<div class="hl-ask"><span class="eyebrow">What they asked for</span><div>${esc(l.request)}</div></div>` : ""}
      </div>

      ${["scheduled", "proposal_sent", "won"].includes(l.stage) ? `<div class="hl-won-box">
        <div>${l.client_id ? `✓ On the client list as <strong>${esc(clientName || "a client")}</strong>` : `Not on the client list yet <button type="button" class="small" id="addClient">Add to the client list</button>`}</div>
        <div>${l.in_quickbooks ? "✓ In QuickBooks" : `Not in QuickBooks yet <button type="button" class="small secondary" id="copyQb">Copy for QuickBooks</button> <button type="button" class="small" id="qbNow">They're in QuickBooks</button>`}</div>
        ${l.stage === "won" && l.next_steps === INVOICE_STEP ? `<div><button type="button" class="small" id="invMade">Invoice made</button></div>` : ""}
      </div>` : ""}

      <div class="hl-block">
        <h3>QuickBooks and payment</h3>
        <div class="hl-money-edit">${MONEY.map(([k, lab]) => `<label class="check"><input type="checkbox" data-money="${k}" ${money(l)[k] ? "checked" : ""}> ${esc(lab === "In QB" ? "In QuickBooks" : lab)}</label>`).join("")}
          <select id="paidVia" aria-label="Paid by" ${money(l).paid ? "" : "disabled"}><option value="">Paid by…</option>${PAID_VIA.map((v) => `<option ${money(l).paid_via === v ? "selected" : ""}>${v}</option>`).join("")}</select></div>
        ${money(l).checked_at ? `<div class="hint">Last checked against QuickBooks and email ${esc(niceDate(money(l).checked_at))}${money(l).note ? `: ${esc(money(l).note)}` : ""}</div>` : ""}
      </div>

      <div class="hl-block">
        <h3>Next step</h3>
        <div class="field"><input id="nextStep" placeholder="e.g. Call back about the inspection" value="${esc(l.next_steps || "")}"></div>
        <div class="hl-due-pick">
          ${quick.map(([lab, v]) => `<button type="button" class="hl-chip ${l.next_step_due === v ? "on" : ""}" data-due="${v}">${lab}</button>`).join("")}
          <input type="date" id="nextDue" value="${esc(l.next_step_due || "")}" aria-label="Due date">
        </div>
        <div class="btn-row" style="margin-top:10px"><button type="button" id="saveNext">Save next step</button>
          ${l.next_steps || l.next_step_due ? `<button type="button" class="ghost" id="clearNext">Done, clear it</button>` : ""}</div>
      </div>

      ${OPEN(l) ? `<div class="hl-block">
        <h3>Log a call</h3>
        <div class="hl-chips">${OUTCOMES.map((o) => `<button type="button" class="hl-chip" data-out="${o.key}">${esc(o.label)}</button>`).join("")}</div>
        <div class="field" style="margin-top:10px"><input id="callNote" placeholder="Note (optional): what was said, best time to call…"></div>
        <label class="check small"><input type="checkbox" id="callNext" checked> Set the next step from the call</label>
        <div class="btn-row" style="margin-top:8px"><button type="button" id="saveCall" disabled>Save call</button></div>
      </div>` : ""}

      <div class="hl-block">
        <h3>Move to</h3>
        <div class="hl-chips">${COLUMNS.map((c) => `<button type="button" class="hl-chip ${c.key === col.key ? "on" : ""}" data-move="${c.key}">${esc(c.label)}</button>`).join("")}</div>
      </div>

      <div class="hl-block">
        <h3>Calls and notes <span class="muted small">(${calls.length} call${calls.length === 1 ? "" : "s"})</span></h3>
        <div class="field hl-note-add"><input id="noteText" placeholder="Add a note"><button type="button" class="secondary small" id="saveNote">Add</button></div>
        <ul class="hl-hist">${hist.map((n) => `<li class="${n.kind === "call" ? "call" : n.automatic ? "auto" : ""}">
            <span class="hl-hist-when">${esc(niceDate(n.created_at))} · ${esc(n.author_name || "")}</span>
            <span>${n.kind === "call" ? "📞 " : ""}${esc(n.body)}</span></li>`).join("") || `<li class="auto">Nothing yet</li>`}</ul>
      </div>

      <div class="btn-row hl-lead-foot">
        <a class="btn secondary-btn" href="../leads.html${Q}#lead=${encodeURIComponent(l.id)}">Full details, intake answers and photos ↗</a>
      </div>`, "hl-lead-modal");

    const reopen = () => { if (state.openId === id) openLead(id); };
    // Next step
    let pickedDue = l.next_step_due || "";
    $$("[data-due]", m).forEach((b) => (b.onclick = () => { pickedDue = b.dataset.due; $("#nextDue", m).value = pickedDue; $$("[data-due]", m).forEach((x) => x.classList.toggle("on", x === b)); }));
    $("#nextDue", m).onchange = (e) => { pickedDue = e.target.value; $$("[data-due]", m).forEach((x) => x.classList.toggle("on", x.dataset.due === pickedDue)); };
    $("#saveNext", m).onclick = async () => {
      const step = $("#nextStep", m).value.trim();
      if (!step) return toast("Write the next step", true);
      if (!pickedDue) return toast("Pick when it's due", true);
      try { await saveLead(l, { next_steps: step, next_step_due: pickedDue }); toast("Next step saved"); reopen(); } catch (e) { fail(e); }
    };
    if ($("#clearNext", m)) $("#clearNext", m).onclick = async () => {
      try {
        const nextOne = await finishStep(l);
        toast(nextOne ? `Done. Next: ${nextOne}` : "Cleared. Add the next one when you know it."); reopen();
      } catch (e) { fail(e); }
    };

    // Call log
    let outcome = null;
    $$("[data-out]", m).forEach((b) => (b.onclick = () => {
      outcome = b.dataset.out;
      $$("[data-out]", m).forEach((x) => x.classList.toggle("on", x === b));
      $("#saveCall", m).disabled = false;
    }));
    if ($("#saveCall", m)) $("#saveCall", m).onclick = async () => {
      const o = OUTCOME[outcome];
      if (!o) return;
      const extra = $("#callNote", m).value.trim();
      const btn = $("#saveCall", m);
      btn.disabled = true;
      try {
        await S.addNote(l.id, extra ? `${o.label}. ${extra}` : o.label, "call", o.key);
        const patch = {};
        // First call on a new lead marks it Called (still in New); talking
        // about the intake form or the inspection moves it along
        if (l.stage === "new") patch.stage = "contacted";
        if (o.move === "intake" && colOf(l.stage).key === "new") patch.stage = "intake_sent";
        if (o.move === "visit" && ["new", "intake"].includes(colOf(l.stage).key)) patch.stage = "scheduled";
        if ($("#callNext", m).checked && o.next) { patch.next_steps = o.next; patch.next_step_due = addDays(today(), o.days); }
        if (Object.keys(patch).length) await saveLead(l, patch);
        state.notes = await S.allNotes();
        renderBoard();
        toast("Call saved" + (patch.stage ? ` and moved to ${colOf(patch.stage).label}` : ""));
        reopen();
      } catch (e) { btn.disabled = false; fail(e); }
    };

    // Notes
    $("#saveNote", m).onclick = async () => {
      const body = $("#noteText", m).value.trim();
      if (!body) return;
      try { await S.addNote(l.id, body); state.notes = await S.allNotes(); renderBoard(); reopen(); } catch (e) { fail(e); }
    };
    $("#noteText", m).onkeydown = (e) => { if (e.key === "Enter") $("#saveNote", m).click(); };

    // Move
    $$("[data-move]", m).forEach((b) => (b.onclick = () => {
      if (b.dataset.move === col.key) return;
      if (b.dataset.move === "won" || b.dataset.move === "lost") { close(); moveTo(id, b.dataset.move); return; }
      moveTo(id, b.dataset.move, reopen);
    }));

    // QuickBooks and payment ticks
    const saveMoney = async (patchMoney) => {
      const cur = (l.details && l.details.money) || {};
      const next = { ...cur, ...patchMoney, set_by: state.me.full_name || state.me.email, set_at: new Date().toISOString() };
      await saveLead(l, { details: { ...(l.details || {}), money: next } });
    };
    $$("[data-money]", m).forEach((cb) => (cb.onchange = async () => {
      const k = cb.dataset.money, on = cb.checked;
      try {
        if (k === "qb") {
          if (on && l.next_steps === QB_STEP) await finishStep(l);
          else await saveLead(l, { in_quickbooks: on });
        } else {
          await saveMoney({ [k]: on, ...(k === "paid" && !on ? { paid_via: "" } : {}) });
        }
        const lab = (MONEY.find((x) => x[0] === k) || [])[1];
        await S.addNote(l.id, `${on ? "" : "Unticked: "}${lab === "In QB" ? "In QuickBooks" : lab}`);
        state.notes = await S.allNotes();
        renderBoard();
        reopen();
      } catch (e) { fail(e); }
    }));
    if ($("#paidVia", m)) $("#paidVia", m).onchange = async (e) => { try { await saveMoney({ paid_via: e.target.value }); reopen(); } catch (err) { fail(err); } };

    // Client list, QuickBooks and invoice
    if ($("#addClient", m)) $("#addClient", m).onclick = () => {
      const c = modal(`<h2>Add to the client list</h2>${clientField(l)}
        <div class="btn-row" style="margin-top:12px"><button type="button" id="clSave">Add</button><button type="button" class="secondary" data-close>Cancel</button></div>`);
      $("#addCl", c.m).closest("label").classList.add("hidden");
      $("#clSave", c.m).onclick = async () => {
        const nm = $("#clientName", c.m).value.trim();
        if (!nm) return toast("Give the client a name", true);
        try { await ensureClient(l, nm); await reload(); toast("Added to the client list"); openLead(id); } catch (e) { fail(e); }
      };
    };
    if ($("#copyQb", m)) $("#copyQb", m).onclick = () => copy(qbBlock(l));
    if ($("#qbNow", m)) $("#qbNow", m).onclick = async () => {
      try {
        if (l.next_steps === QB_STEP) await finishStep(l);
        else { await saveLead(l, { in_quickbooks: true }); await S.addNote(l.id, "Added in QuickBooks"); state.notes = await S.allNotes(); }
        toast("Marked as in QuickBooks"); reopen();
      } catch (e) { fail(e); }
    };
    if ($("#invMade", m)) $("#invMade", m).onclick = async () => { try { await finishStep(l); toast("Invoice made. Nice work."); reopen(); } catch (e) { fail(e); } };
  }

  // -------------------------------------------------------------------
  // Add a lead (calls, texts, emails, referrals)
  // -------------------------------------------------------------------
  function openAdd() {
    if (location.hash === "#add") history.replaceState(null, "", location.pathname + location.search);
    const t = today();
    const { m, close } = modal(`<p class="eyebrow">New lead</p><h2>Add a lead</h2>
      <div class="grid2">
        <div class="field"><label for="aName">Name or project <span class="req">*</span></label><input id="aName" placeholder="e.g. Behrens Residence"></div>
        <div class="field"><label for="aContact">Contact person</label><input id="aContact"></div>
        <div class="field"><label for="aPhone">Phone</label><input id="aPhone" type="tel" inputmode="tel"></div>
        <div class="field"><label for="aEmail">Email</label><input id="aEmail" type="email" inputmode="email"></div>
      </div>
      <div class="field"><label for="aAddr">Property address</label><input id="aAddr"></div>
      <div class="field"><label for="aChannel">Came in by</label><select id="aChannel">${Object.entries(CHANNEL).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join("")}</select></div>
      <div class="field"><label for="aAsk">What they asked for</label><textarea id="aAsk" rows="3"></textarea></div>
      <div class="grid2">
        <div class="field"><label for="aNext">Next step</label><input id="aNext" value="Call back"></div>
        <div class="field"><label for="aDue">Due</label><input id="aDue" type="date" value="${t}"></div>
      </div>
      <div class="btn-row"><button type="button" id="aSave">Add the lead</button><button type="button" class="secondary" data-close>Cancel</button></div>`);
    $("#aName", m).focus();
    $("#aSave", m).onclick = async () => {
      const v = (s) => $(s, m).value.trim();
      if (!v("#aName") && !v("#aContact")) return toast("Give the lead a name", true);
      const email = v("#aEmail");
      if (email && !/^[^\s@]+@[^\s@.]+(\.[^\s@.]+)*\.[a-z]{2,}$/i.test(email)) return toast("That email doesn't look complete.", true);
      const btn = $("#aSave", m);
      btn.disabled = true;
      try {
        const lead = await S.add({
          project_name: v("#aName"), contact_name: v("#aContact"), phone: v("#aPhone"), email, address: v("#aAddr"),
          channel: v("#aChannel"), request: v("#aAsk"), next_steps: v("#aNext"), next_step_due: v("#aDue") || null, stage: "new",
        });
        S.notify(lead.id).catch(() => toast("Lead saved, but Slack couldn't be reached.", true));
        emailOther(lead.id, "added");
        close();
        await reload();
        toast("Lead added");
      } catch (e) { btn.disabled = false; fail(e); }
    };
  }

  // -------------------------------------------------------------------
  // Put it on a phone's home screen
  // -------------------------------------------------------------------
  function setupInstall() {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
    const link = $("#installLink");
    const standalone = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone;
    if (standalone) return;
    let prompt = null;
    window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); prompt = e; link.classList.remove("hidden"); });
    if (/iphone|ipad/i.test(navigator.userAgent)) link.classList.remove("hidden");
    link.onclick = async (e) => {
      e.preventDefault();
      if (prompt) { prompt.prompt(); prompt = null; return; }
      modal(`<h2>Put Harmony Leads on your phone</h2>
        <ol><li>In Safari, tap the <strong>Share</strong> button (the square with the arrow).</li>
        <li>Tap <strong>Add to Home Screen</strong>, then <strong>Add</strong>.</li>
        <li>Open <strong>Leads</strong> from your home screen. It opens full screen with the Harmony icon.</li></ol>
        <div class="btn-row"><button type="button" data-close>Got it</button></div>`);
    };
  }

  window.addEventListener("hashchange", () => {
    const mm = location.hash.match(/lead=([\w-]+)/);
    if (mm && state.me) openLead(mm[1]);
  });
  start();
})();
