// =====================================================================
// Client programs (admins): what each client gets from us, all year.
//   #due            Who's due where: overdue, this week, next week
//   #clients        Every client with services and their monthly budget
//   #client=ID      One client's services: add, change, stop
//   #reviews        Annual Program Reviews (March to February)
//   #estimates      Vendor estimates board, Needed to Scheduled
//   #projects       Redo projects (Redo Project reports)
//   #sales          Yearly reminders and opportunities
// Tables: supabase/18_service_schedule.sql. Sample: programs.html?demo
// The due-date math is in js/schedule.js (the dashboard uses it too).
// =====================================================================
(function () {
  const cfg = window.HH_CONFIG || {};
  const params = new URLSearchParams(location.search);
  const DEMO = params.has("demo") || !(cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY);
  const TT = cfg.TIME_TRACKER_URL || "https://harmony-horticulture.github.io/time-tracker/";
  const H = window.HHSchedule;
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const money0 = (n) => "$" + Math.round(n || 0).toLocaleString("en-US");
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const today = H.iso(new Date());
  const nice = (iso) => {
    if (!iso) return "";
    const [y, m, d] = String(iso).slice(0, 10).split("-").map(Number);
    const dt = new Date(y, m - 1, d);
    return dt.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(y !== new Date().getFullYear() ? { year: "numeric" } : {}) });
  };
  const ago = (iso) => {
    if (!iso) return "No visit logged";
    const days = Math.round((new Date(today) - new Date(iso)) / 864e5);
    return days <= 0 ? "Today" : days === 1 ? "Yesterday" : `${days} days ago`;
  };
  const hrs = (n) => { const v = Math.round(Number(n || 0) * 10) / 10; return `${v} hr${v === 1 ? "" : "s"}`; };
  let toastTimer;
  function toast(msg, isError) {
    const t = $("#toast");
    t.textContent = msg;
    t.className = "toast" + (isError ? " error" : "");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.add("hidden"), isError ? 7000 : 3000);
  }
  function friendly(e) {
    const msg = (e && (e.message || String(e))) || "Something went wrong.";
    if (/client_services/.test(msg) && /does not exist|Could not find/.test(msg)) return "Client programs aren't set up in Supabase yet. Run supabase/18_service_schedule.sql.";
    if (/vendor_estimates|estimate-files/.test(msg) && /does not exist|Could not find|not found/i.test(msg)) return "Vendor estimates aren't set up in Supabase yet. Run supabase/20_estimates_and_redo.sql.";
    if (/yearly_reminders|client_opportunities/.test(msg) && /does not exist|Could not find/i.test(msg)) return "Yearly reminders aren't set up in Supabase yet. Run supabase/21_sales_reminders.sql.";
    if (/client_reviews/.test(msg) && /does not exist|Could not find/.test(msg)) return "Annual reviews aren't set up in Supabase yet. Run supabase/19_annual_reviews.sql.";
    if (/row-level security|permission denied/i.test(msg)) return "You don't have permission to do that.";
    if (/Failed to fetch|NetworkError/i.test(msg)) return "Can't reach the server. Check your connection and try again.";
    return msg;
  }
  const fail = (e) => { console.warn(e); toast(friendly(e), true); };

  // =====================================================================
  // Data
  // =====================================================================
  const COLS = ["id", "client_id", "name", "category", "assigned_to", "user_id", "cadence", "months", "hours_per_visit", "summer_hours", "rate", "next_date", "start_date", "end_date", "billable", "vendor", "notes", "active"];
  const toRow = (s) => Object.fromEntries(COLS.map((k) => [k, s[k] === "" && !["name", "category", "assigned_to", "vendor", "notes"].includes(k) ? null : s[k]]));

  function liveStore() {
    const sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true } });
    const ok = (res) => { if (res.error) throw new Error(res.error.message); return res.data; };
    const since = H.addDays(today, -400);
    return {
      async me() {
        const { data } = await sb.auth.getSession();
        if (!data.session) return null;
        return ok(await sb.from("profiles").select("*").eq("id", data.session.user.id).single());
      },
      async signIn(email, password) { ok(await sb.auth.signInWithPassword({ email, password })); },
      async signOut() { await sb.auth.signOut(); },
      async load() {
        const soft = (q) => q.then((r) => (r.error ? [] : r.data || []));
        const [clients, people, services, visits, reviews, serviceTypes, estRes, projects, remRes, opportunities, entries, receipts] = await Promise.all([
          sb.from("clients").select("*").order("name").then(ok),
          sb.from("profiles").select("id, full_name, email, role, active").then(ok),
          sb.from("client_services").select("*").order("name").then(ok),
          sb.from("time_entries").select("client_id, user_id, entry_date").gte("entry_date", since).then(ok),
          soft(sb.from("client_reviews").select("*")),
          soft(sb.from("service_types").select("id, name, rate, billable")),
          sb.from("vendor_estimates").select("*").then((r) => r),
          soft(sb.from("reports").select("id, client_id, client_name, property, report_date, status, type_name, sections, content").eq("type_name", "Redo Project")),
          sb.from("yearly_reminders").select("*").then((r) => r),
          soft(sb.from("client_opportunities").select("*")),
          soft(sb.from("time_entries").select("client_id, entry_date, hours, service_type_id, description").gte("entry_date", H.addDays(today, -460))),
          soft(sb.from("receipts").select("client_id, vendor, amount, purchase_date, notes").is("duplicate_of", null).gte("purchase_date", H.addDays(today, -460))),
        ]);
        const estimatesMissing = !!estRes.error;
        return { clients, people, services, visits, reviews, serviceTypes, estimates: estRes.data || [], estimatesMissing, projects,
          reminders: remRes.data || [], salesMissing: !!remRes.error, opportunities, activity: { entries, receipts } };
      },
      // One client's program year: time (with materials) and billable receipts
      async clientYear(clientId, from, to) {
        const [entries, receipts] = await Promise.all([
          sb.from("time_entries").select("hours, service_type_id, description, site_minimum_amount, entry_date, entry_materials(name, quantity, unit_price)").eq("client_id", clientId).gte("entry_date", from).lte("entry_date", to).then(ok),
          sb.from("receipts").select("vendor, amount, purchase_date, notes, kind, cost_type, duplicate_of").eq("client_id", clientId).eq("cost_type", "billable").is("duplicate_of", null).gte("purchase_date", from).lte("purchase_date", to).then((r) => (r.error ? [] : r.data)),
        ]);
        return { entries, receipts };
      },
      async saveReview(r, by) {
        const row = { id: r.id, client_id: r.client_id, year_start: r.year_start, status: r.status, data: r.data, sent_at: r.sent_at || null, updated_at: new Date().toISOString(), updated_by_name: by };
        ok(await sb.from("client_reviews").upsert(row, { onConflict: "client_id,year_start" }));
      },
      async save(s, by) { ok(await sb.from("client_services").upsert({ ...toRow(s), updated_at: new Date().toISOString(), updated_by_name: by })); },
      async remove(id) { ok(await sb.from("client_services").delete().eq("id", id)); },
      async saveEstimate(e, by) {
        const keep = ["id", "client_id", "report_id", "item_key", "title", "vendor", "stage", "stage_dates", "amount", "billing", "consultant", "scheduled_for", "file_path", "file_name", "notes"];
        const row = Object.fromEntries(keep.filter((k) => k in e).map((k) => [k, e[k] === undefined ? null : e[k]]));
        ok(await sb.from("vendor_estimates").upsert({ ...row, updated_at: new Date().toISOString(), updated_by_name: by }));
      },
      async removeEstimate(id) { ok(await sb.from("vendor_estimates").delete().eq("id", id)); },
      async saveReminder(r, by) { ok(await sb.from("yearly_reminders").upsert({ id: r.id, title: r.title, month: r.month, offering: r.offering, vendor: r.vendor, notes: r.notes, active: r.active !== false, updated_at: new Date().toISOString(), updated_by_name: by })); },
      async removeReminder(id) { ok(await sb.from("yearly_reminders").delete().eq("id", id)); },
      async saveOpp(o, by) { ok(await sb.from("client_opportunities").upsert({ id: o.id, client_id: o.client_id, key: o.key, year: o.year || 0, status: o.status, notes: o.notes || "", updated_at: new Date().toISOString(), updated_by_name: by })); },
      async removeOpp(id) { ok(await sb.from("client_opportunities").delete().eq("id", id)); },
      async uploadEstimateFile(id, file) {
        const ext = (String(file.name).match(/\.(\w+)$/) || [, "pdf"])[1].toLowerCase();
        const path = `${id}/${Date.now()}.${ext}`;
        ok(await sb.storage.from("estimate-files").upload(path, file, { contentType: file.type || "application/pdf", upsert: false }));
        return { path };
      },
      async estimateFileUrl(path) { return ok(await sb.storage.from("estimate-files").createSignedUrl(path, 600)).signedUrl; },
    };
  }

  function demoStore() {
    const KEY = "hh-programs-demo-v1";
    const day = (n) => H.addDays(today, -n);
    const people = [{ id: "u1", full_name: "Kasey Harman", role: "admin", active: true }, { id: "u3", full_name: "Stephanie Lara", role: "technician", active: true }, { id: "u2", full_name: "Robbie Stephens", role: "consultant", active: true }];
    const clients = ["Marigold Residence", "Palo Verde Estate", "Ocotillo Residence", "Agave Residence", "Saguaro Heights HOA", "Desert Bloom Residence"].map((name, i) => ({ id: i + 1, name, active: true }));
    const S = (client_id, name, category, who, user_id, cadence, hours, rate, o = {}) => ({ id: uid(), client_id, name, category, assigned_to: who, user_id, cadence, months: o.months || null, hours_per_visit: hours, summer_hours: o.summer ?? null, rate, next_date: o.next || null, start_date: null, end_date: null, billable: o.billable ?? true, vendor: o.vendor || "", notes: o.notes || "", active: true });
    let db;
    try { db = JSON.parse(localStorage.getItem(KEY) || "null"); } catch (e) { db = null; }
    if (!db) db = { services: [
      S(1, "Flower maintenance", "Flowers", "Stephanie Lara", "u3", "weekly", 3, 85, { summer: 2, notes: "Deadhead, fertilize, check irrigation." }),
      S(1, "Site visit", "Consulting", "Kasey Harman", "u1", "monthly", 1.5, 200),
      S(1, "EZ-FLO refill", "Nutrition", "Stephanie Lara", "u3", "every_2_months", 0.5, 85),
      S(2, "Flower maintenance", "Flowers", "Stephanie Lara", "u3", "weekly", 1.5, 85, { months: [1, 2, 3, 4, 5, 10, 11, 12] }),
      S(2, "Tree pruning", "Tree care", "Heartwood Tree Care", null, "yearly", 0, null, { vendor: "Heartwood Tree Care", next: H.addDays(today, 9), billable: true, notes: "Get the bid in March." }),
      S(3, "Site visit", "Consulting", "Robbie Stephens", "u2", "twice_a_month", 1.5, 200),
      S(4, "Punch list", "Consulting", "Kasey Harman", "u1", "monthly", 1, 150),
      S(5, "Landscape oversight", "Landscape services", "", null, "monthly", 2, 150, { notes: "Needs someone assigned." }),
      S(6, "Holiday lights", "Seasonal decor and events", "Landscaper", null, "yearly", 0, null, { next: H.addDays(today, 300), vendor: "Landscaper" }),
    ] };
    const serviceTypes = [{ id: "t1", name: "Horticultural Consulting Kasey Harman", rate: 200, billable: true }, { id: "t2", name: "Flower Services", rate: 85, billable: true }, { id: "t3", name: "Horticultural Technician", rate: 85, billable: true }];
    const visits = [
      { client_id: 1, user_id: "u3", entry_date: day(12) }, { client_id: 1, user_id: "u1", entry_date: day(20) }, { client_id: 1, user_id: "u3", entry_date: day(70) },
      { client_id: 2, user_id: "u3", entry_date: day(5) }, { client_id: 3, user_id: "u2", entry_date: day(9) }, { client_id: 4, user_id: "u1", entry_date: day(33) },
    ];
    const E = (client_id, title, vendor, stage, since, o = {}) => ({ id: uid(), client_id, report_id: o.report || null, title, vendor, stage, stage_dates: { needed: day(since + 2), [stage]: day(since) }, amount: o.amount ?? null, billing: o.billing || "billable", consultant: o.who || "Kasey Harman", scheduled_for: o.sched || null, file_path: null, file_name: null, notes: o.notes || "", created_at: day(since + 2) });
    if (!db.estimates) db.estimates = [
      E(2, "Prune the two mesquites at the front entry", "Heartwood Tree Care", "needed", 1, { report: "p1" }),
      E(2, "Replace the drip line to the courtyard pots", "Sprinkler World", "asked", 11, { report: "p1" }),
      E(1, "Winter pruning: ficus hedge and palms", "Heartwood Tree Care", "asked", 2),
      E(3, "Root rot treatment on the olive", "American Tree & Plant Solutions", "received", 1, { amount: 640 }),
      E(4, "Low-voltage path lights", "Landscaper", "to_client", 9, { amount: 2380, notes: "Sent to the owner with photos." }),
      E(1, "Remove the dead Texas ranger and replant", "Landscaper", "approved", 3, { amount: 910 }),
      E(5, "Gravel top-up at the entry", "Landscaper", "scheduled", 4, { amount: 1450, sched: H.addDays(today, 6) }),
      E(6, "Herb garden boxes", "Landscaper", "done", 20, { amount: 780 }),
    ];
    const mo = (n) => ((Number(today.slice(5, 7)) - 1 + n) % 12) + 1;
    if (!db.reminders) db.reminders = [
      { id: uid(), title: "Holiday decor and lights", month: mo(0), offering: "decor", vendor: "Landscaper", notes: "Book lights and decor for the install.", active: true },
      { id: uid(), title: "Winter pruning", month: mo(1), offering: "trees", vendor: "Heartwood Tree Care", notes: "Brittany at Heartwood.", active: true },
      { id: uid(), title: "Ask for tree pruning bids", month: 3, offering: "trees", vendor: "Heartwood Tree Care", notes: "Last spring's pruning was billed in late April.", active: true },
      { id: uid(), title: "Fall flower change", month: 9, offering: "flowers", vendor: "", notes: "Plant in October.", active: true },
    ];
    const activity = {
      entries: [{ client_id: 1, entry_date: day(40), hours: 2, service_type_id: "t2", description: "Flower change" }, { client_id: 3, entry_date: day(120), hours: 1, service_type_id: "t3", description: "Irrigation check, drip repair" }],
      receipts: [{ client_id: 2, vendor: "Heartwood Tree Care", amount: 1122.95, purchase_date: day(240), notes: "Tree pruning" }, { client_id: 1, vendor: "Heartwood Tree Care", amount: 860, purchase_date: day(390), notes: "Winter pruning" },
        { client_id: 6, vendor: "Landscaper", amount: 1450, purchase_date: day(380), notes: "Holiday lights" }, { client_id: 4, vendor: "Christmas Decor", amount: 2100, purchase_date: day(370), notes: "Holiday decor" }],
    };
    const pic = (t) => ({ id: uid(), text: t });
    const PI = (text, o) => ({ id: uid(), photo: null, text, note: "", tier: o.tier || "p2", assigned: o.who || "", due: o.due ? H.addDays(today, o.due) : "", date: day(o.seen || 6), status: o.st || "open", bill: o.bill || "billable", est_vendor: o.vendor || "" });
    const projects = [{ id: "p1", client_id: 2, client_name: "Palo Verde Estate", property: "Front entry", report_date: day(6), status: "draft", type_name: "Redo Project",
      sections: [{ key: "items", kind: "punchlist" }], content: { items: { items: [
        PI("Prune the two mesquites at the front entry", { tier: "p1", who: "Heartwood Tree Care", due: 14, vendor: "Heartwood Tree Care" }),
        PI("Replace the drip line to the courtyard pots", { who: "Landscaper", due: 21, vendor: "Sprinkler World" }),
        PI("Plant new lantana along the walk", { who: "Stephanie Lara", due: 10, st: "progress" }),
        PI("Remove the old pots and clean the entry", { who: "Landscaper", due: -2, st: "done", bill: "nb" }),
        PI("Consider uplights on the saguaro", { who: "Kasey Harman", bill: "rec", tier: "p3" }),
      ] } } }];
    void pic;
    const save = () => { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { /* private mode */ } };
    return {
      async me() { return { id: "u1", full_name: "Kasey Demo", role: "admin", active: true }; },
      async signIn() {}, async signOut() { localStorage.removeItem(KEY); },
      async load() { return { clients, people, services: clone(db.services), visits, reviews: clone(db.reviews || []), serviceTypes, estimates: clone(db.estimates), projects, reminders: clone(db.reminders), opportunities: clone(db.opps || []), activity }; },
      async clientYear(clientId) {
        const e = (d, hours, st, mats) => ({ entry_date: day(d), hours, service_type_id: st, description: "", site_minimum_amount: null, entry_materials: mats || [] });
        if (String(clientId) !== "1") return { entries: [e(40, 2, "t1"), e(90, 1.5, "t1")], receipts: [] };
        return { entries: [...Array(36)].map((_, i) => e(7 * i + 3, 2.5, "t2")).concat([...Array(9)].map((_, i) => e(30 * i + 10, 1.75, "t1")), [e(60, 1, "t3", [{ name: "Mitogrow fertilizer", quantity: 2, unit_price: 90 }])]),
          receipts: [{ vendor: "Armstrong Growers", amount: 1240, notes: "Winter flowers" }, { vendor: "Sprinkler World", amount: 180, notes: "Drip parts" }] };
      },
      async saveReview(r) { db.reviews = (db.reviews || []).filter((x) => !(String(x.client_id) === String(r.client_id) && x.year_start === r.year_start)).concat([clone({ ...r, updated_by_name: "Kasey Demo" })]); save(); },
      async save(s) { const i = db.services.findIndex((x) => x.id === s.id); if (i >= 0) db.services[i] = clone(s); else db.services.push(clone(s)); save(); },
      async remove(id) { db.services = db.services.filter((x) => x.id !== id); save(); },
      async saveEstimate(e) { const i = db.estimates.findIndex((x) => x.id === e.id); if (i >= 0) db.estimates[i] = clone(e); else db.estimates.push(clone(e)); save(); },
      async removeEstimate(id) { db.estimates = db.estimates.filter((x) => x.id !== id); save(); },
      async saveReminder(r) { db.reminders = db.reminders.filter((x) => x.id !== r.id).concat([clone(r)]); save(); },
      async removeReminder(id) { db.reminders = db.reminders.filter((x) => x.id !== id); save(); },
      async saveOpp(o) { db.opps = (db.opps || []).filter((x) => x.id !== o.id).concat([clone(o)]); save(); },
      async removeOpp(id) { db.opps = (db.opps || []).filter((x) => x.id !== id); save(); },
      async uploadEstimateFile(id, file) { return { path: "demo/" + file.name }; },
      async estimateFileUrl() { return "about:blank"; },
    };
  }

  const S = DEMO ? demoStore() : liveStore();
  const state = { me: null, clients: [], people: [], services: [], visits: [], reviews: [], serviceTypes: [], estimates: [], projects: [], reminders: [], opportunities: [], activity: { entries: [], receipts: [] }, who: sessionStorage.getItem("hh-programs-who") || "" };
  const myName = () => (state.me && (state.me.full_name || state.me.email)) || "";
  const clientName = (id) => (state.clients.find((c) => String(c.id) === String(id)) || {}).name || "Client";
  const q = DEMO ? "?demo" : "";

  // =====================================================================
  // Sign in and the shell
  // =====================================================================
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
        <button class="primary" type="submit">Sign in</button>
      </form>
      <p class="small muted" style="text-align:center;margin-top:14px">Same email and password as the Reports app and the Time Tracker.</p>`;
    $("#signInForm").onsubmit = async (e) => {
      e.preventDefault();
      try { await S.signIn($("#em").value.trim(), $("#pw").value); start(); }
      catch (err) { showAuth(/Invalid login/i.test(err.message) ? "That email and password don't match." : err.message); }
    };
  }

  async function load() {
    const d = await S.load();
    Object.assign(state, d);
  }

  async function start() {
    try {
      state.me = await S.me();
      if (!state.me) return showAuth();
      if (!state.me.active) return showAuth("Your account is switched off. Ask an admin.");
      if (state.me.role !== "admin") return showAuth("Client programs are for admins.");
      await load();
    } catch (e) {
      $("#loading").classList.add("hidden");
      return showAuth(friendly(e));
    }
    $("#loading").classList.add("hidden");
    $("#authView").classList.add("hidden");
    $("#appView").classList.remove("hidden");
    $("#demoBanner").classList.toggle("hidden", !DEMO);
    $("#whoName").textContent = myName();
    $("#whoRole").textContent = "Admin";
    $("#sideNav").innerHTML = `<a class="nav-link" href="home.html${q}">All apps</a>
      <a class="nav-link" href="dashboard.html${q}">Dashboard</a>
      <a class="nav-link" data-page="due" href="programs.html${q}#due">Who's due</a>
      <a class="nav-link" data-page="clients" href="programs.html${q}#clients">Client programs</a>
      <a class="nav-link nav-sub" data-page="reviews" href="programs.html${q}#reviews">Annual reviews</a>
      <a class="nav-link" data-page="estimates" href="programs.html${q}#estimates">Vendor estimates</a>
      <a class="nav-link nav-sub" data-page="projects" href="programs.html${q}#projects">Redo projects</a>
      <a class="nav-link" data-page="sales" href="programs.html${q}#sales">Sales and reminders</a>
      <a class="nav-link" href="leads.html${q}">Leads</a>
      <a class="nav-link" href="flowers.html${q}">Flower and garden planner</a>
      <a class="nav-link" href="index.html${q}">Reports</a>
      <a class="nav-link" href="sops.html${q}">SOPs</a>
      <a class="nav-link" href="${esc(TT)}">Time Tracker</a>`;
    $("#bottomNav").innerHTML = `<a class="nav-link" href="dashboard.html${q}">Dashboard</a><a class="nav-link" data-page="due" href="programs.html${q}#due">Who's due</a><a class="nav-link" data-page="clients" href="programs.html${q}#clients">Clients</a><a class="nav-link" data-page="estimates" href="programs.html${q}#estimates">Estimates</a><a class="nav-link" href="index.html${q}">Reports</a><a class="nav-link" href="home.html${q}">All apps</a>`;
    const out = async () => { await S.signOut(); location.reload(); };
    $("#signOutBtn").onclick = out;
    $("#signOutBtnMobile").onclick = out;
    route();
  }
  window.addEventListener("hashchange", () => route());

  function route() {
    window.scrollTo(0, 0);
    const h = location.hash;
    const page = /^#client=/.test(h) || h === "#clients" ? "clients" : /^#review/.test(h) ? "reviews" : h === "#estimates" ? "estimates" : h === "#projects" ? "projects" : h === "#sales" ? "sales" : "due";
    $$("[data-page]").forEach((a) => a.classList.toggle("active", a.dataset.page === page));
    const m = h.match(/^#client=([\w-]+)/);
    if (m) return renderClient(m[1]);
    const r = h.match(/^#review=([\w-]+)/);
    if (r) return renderReview(r[1]);
    if (h === "#reviews") return renderReviews();
    if (h === "#estimates") return renderEstimates();
    if (h === "#projects") return renderProjects();
    if (h === "#sales") return renderSales();
    if (h === "#clients") return renderClients();
    return renderDue();
  }

  // =====================================================================
  // Who's due
  // =====================================================================
  const STATUS = { overdue: ["Overdue", "pink"], week: ["Due this week", "brown"], soon: ["Next week", "green"], later: ["Later", "gray"], off: ["Off season", "gray"], done: ["Finished", "gray"] };
  const rows = () => state.services.filter((s) => s.active !== false).map((s) => ({ s, d: H.due(s, state.visits, today) }));
  const whoOf = (s) => s.assigned_to || "Not assigned";

  function renderDue() {
    const all = rows();
    const people = [...new Set(all.map((r) => whoOf(r.s)))].sort((a, b) => (a === "Not assigned") - (b === "Not assigned") || a.localeCompare(b));
    if (state.who && !people.includes(state.who)) state.who = "";
    const list = all.filter((r) => !state.who || whoOf(r.s) === state.who);
    const groups = ["overdue", "week", "soon"].map((k) => ({ k, items: list.filter((r) => r.d.status === k).sort((a, b) => a.d.next.localeCompare(b.d.next)) }));
    const unassigned = all.filter((r) => !r.s.assigned_to).length;
    $("#view").innerHTML = `
      <div class="page-head"><div><p class="eyebrow">Client programs</p><h1>Who's due</h1></div>
        <div class="btn-row"><a class="btn secondary" href="#clients">All client programs</a></div></div>
      <p class="muted pg-intro">Every recurring service, worked out from how often it runs and the last visit logged in the Time Tracker. A visit counts when the assigned person logs time at that client.</p>
      <div class="stat-row">
        <div class="stat pg-pink"><div class="label">Overdue</div><div class="num">${groups[0].items.length}</div></div>
        <div class="stat"><div class="label">Due this week</div><div class="num">${groups[1].items.length}</div></div>
        <div class="stat"><div class="label">Next week</div><div class="num">${groups[2].items.length}</div></div>
        <div class="stat"><div class="label">Services</div><div class="num">${all.length}</div></div>
      </div>
      ${unassigned ? `<div class="notice pg-notice">${unassigned} ${unassigned === 1 ? "service has" : "services have"} nobody assigned. Open the client to pick who does it.</div>` : ""}
      <div class="tabs pg-who">${["", ...people].map((p) => `<button type="button" class="${p === state.who ? "active" : ""}" data-who="${esc(p)}">${esc(p || "Everyone")}</button>`).join("")}</div>
      ${groups.map((g) => `
        <h2 class="pg-h">${STATUS[g.k][0]} <span class="muted small">${g.items.length}</span></h2>
        ${g.items.length ? `<div class="pg-list">${g.items.map(dueRow).join("")}</div>` : `<p class="muted small">${g.k === "overdue" ? "Nothing overdue." : "Nothing here."}</p>`}`).join("")}
      ${state.services.length ? "" : emptyHelp()}`;
    $$("[data-who]").forEach((b) => (b.onclick = () => { state.who = b.dataset.who; sessionStorage.setItem("hh-programs-who", state.who); renderDue(); }));
  }

  // Hours a visit this month (June to September can differ)
  const visitHours = (s) => ([6, 7, 8, 9].includes(new Date().getMonth() + 1) && s.summer_hours != null && s.summer_hours !== "" ? Number(s.summer_hours) : Number(s.hours_per_visit || 0));
  function dueRow({ s, d }) {
    const [label, tone] = STATUS[d.status];
    return `<a class="pg-row ${tone}" href="#client=${esc(s.client_id)}">
      <span class="pg-main"><strong>${esc(clientName(s.client_id))}</strong><span>${esc(s.name)} · ${esc(H.label(s.cadence))}${visitHours(s) ? " · " + hrs(visitHours(s)) : ""}</span></span>
      <span class="pg-who-cell">${esc(whoOf(s))}</span>
      <span class="pg-when"><b>${d.status === "overdue" ? "Was due " : "Due "}${esc(nice(d.next))}</b><span>Last visit: ${esc(d.last ? nice(d.last) + " (" + ago(d.last) + ")" : "none logged")}</span></span>
      <span class="pg-tag ${tone}">${esc(label)}</span></a>`;
  }

  const emptyHelp = () => `<div class="card pg-empty"><h2>No services yet</h2><p>Open <a href="#clients">Client programs</a>, pick a client and tap <b>+ Add a service</b>. Each service says who does it, how often and which months, and this page works out who's due.</p></div>`;

  // =====================================================================
  // All clients
  // =====================================================================
  function renderClients() {
    const month = new Date().getMonth() + 1;
    const by = {};
    state.services.filter((s) => s.active !== false).forEach((s) => { (by[s.client_id] = by[s.client_id] || []).push(s); });
    const withServices = state.clients.filter((c) => by[c.id]).sort((a, b) => a.name.localeCompare(b.name));
    const total = withServices.reduce((t, c) => t + by[c.id].reduce((x, s) => x + H.month(s, month).amount, 0), 0);
    $("#view").innerHTML = `
      <div class="page-head"><div><p class="eyebrow">Client programs</p><h1>Clients</h1></div>
        <div class="btn-row"><a class="btn secondary" href="#due">Who's due</a></div></div>
      <p class="muted pg-intro">Each client's recurring services and what they come to this month at our rates (materials and vendor work on top).</p>
      <div class="field pg-find"><label for="pgFind">Open a client</label><input id="pgFind" list="pgClients" placeholder="Type a client name" autocomplete="off">
        <datalist id="pgClients">${state.clients.filter((c) => c.active !== false && !/^Admin - /.test(c.name)).map((c) => `<option value="${esc(c.name)}">`).join("")}</datalist></div>
      <div class="table-wrap"><table class="pg-table">
        <thead><tr><th>Client</th><th>Services</th><th>Who</th><th class="num">${H.MONTHS[month - 1]} budget</th><th>Next due</th></tr></thead>
        <tbody>${withServices.map((c) => {
          const list = by[c.id];
          const ds = list.map((s) => H.due(s, state.visits, today)).filter((d) => d.next && d.status !== "done").sort((a, b) => a.next.localeCompare(b.next));
          const amt = list.reduce((x, s) => x + H.month(s, month).amount, 0);
          return `<tr data-open="${esc(c.id)}"><td><a href="#client=${esc(c.id)}"><strong>${esc(c.name)}</strong></a></td>
            <td>${esc(list.map((s) => s.name).join(", "))}</td>
            <td>${esc([...new Set(list.map(whoOf))].join(", "))}</td>
            <td class="num">${money0(amt)}</td>
            <td>${ds[0] ? `<span class="pg-tag ${STATUS[ds[0].status][1]}">${esc(nice(ds[0].next))}</span>` : ""}</td></tr>`;
        }).join("") || `<tr><td colspan="5" class="muted">No client has services yet. Type a client name above to start.</td></tr>`}</tbody>
        ${withServices.length ? `<tfoot><tr><td colspan="3"><strong>${withServices.length} clients</strong></td><td class="num"><strong>${money0(total)}</strong></td><td></td></tr></tfoot>` : ""}
      </table></div>`;
    const find = $("#pgFind");
    find.onchange = find.oninput = () => {
      const c = state.clients.find((x) => x.name.toLowerCase() === find.value.trim().toLowerCase());
      if (c) location.hash = "#client=" + c.id;
    };
  }

  // =====================================================================
  // One client
  // =====================================================================
  function renderClient(id) {
    const c = state.clients.find((x) => String(x.id) === String(id));
    if (!c) { $("#view").innerHTML = `<p class="muted">That client isn't on the list. <a href="#clients">Back to clients</a></p>`; return; }
    const list = state.services.filter((s) => String(s.client_id) === String(c.id)).sort((a, b) => (a.active === false) - (b.active === false) || a.name.localeCompare(b.name));
    const year = H.MONTHS.map((_, i) => list.reduce((t, s) => t + H.month(s, i + 1).amount, 0));
    const hoursYear = H.MONTHS.map((_, i) => list.reduce((t, s) => t + H.month(s, i + 1).hours, 0));
    const max = Math.max(1, ...year);
    const ests = state.estimates.filter((e) => String(e.client_id) === String(c.id) && e.stage !== "not_needed").sort((a, b) => H.estOpen(b) - H.estOpen(a));
    $("#view").innerHTML = `
      <p class="small"><a href="#clients">‹ All clients</a></p>
      <div class="page-head"><div><p class="eyebrow">Client program</p><h1>${esc(c.name)}</h1></div>
        <div class="btn-row">${c.drive_folder_url ? `<a class="btn secondary" href="${esc(c.drive_folder_url)}" target="_blank" rel="noopener">Drive folder ↗</a>` : ""}<a class="btn secondary" href="#review=${esc(c.id)}">Annual review</a><button type="button" id="addSvc">+ Add a service</button></div></div>
      ${list.length ? `<div class="pg-cards">${list.map((s) => svcCard(s)).join("")}</div>` : `<div class="card pg-empty"><p>No services yet. Tap <b>+ Add a service</b> for each thing we do here on a schedule: site visits, flower maintenance, EZ-FLO refills, tree pruning, holiday lights.</p></div>`}
      ${list.length ? `<h2 class="pg-h">The year at our rates <span class="muted small">${money0(year.reduce((a, b) => a + b, 0))} · ${hrs(hoursYear.reduce((a, b) => a + b, 0))}, plus materials and vendor work</span></h2>
      <div class="pg-year">${year.map((v, i) => `<div class="pg-mo" title="${H.MONTHS[i]}: ${money0(v)}, ${hrs(hoursYear[i])}"><i style="--h:${(v / max) * 100}%"></i><b>${v ? "$" + Math.round(v / 100) / 10 + "k" : ""}</b><span>${H.MONTHS[i]}</span></div>`).join("")}</div>` : ""}
      ${couldAlso(c)}
      ${ests.length ? `<h2 class="pg-h">Vendor estimates <a class="small" href="#estimates">Open the board</a></h2><div class="es-row">${ests.map(estCard).join("")}</div>` : ""}`;
    bindEstCards();
    $("#addSvc").onclick = () => openService({ id: uid(), client_id: c.id, name: "", category: "Maintenance", assigned_to: "", user_id: null, cadence: "monthly", months: null, hours_per_visit: null, summer_hours: null, rate: null, next_date: null, start_date: null, end_date: null, billable: true, vendor: "", notes: "", active: true }, true);
    $$("[data-edit]").forEach((b) => (b.onclick = () => openService(clone(state.services.find((s) => s.id === b.dataset.edit)))));
  }

  function svcCard(s) {
    const d = H.due(s, state.visits, today);
    const [label, tone] = STATUS[d.status];
    const months = s.months && s.months.length && s.months.length < 12 ? s.months.map((m) => H.MONTHS[m - 1]).join(", ") : "All year";
    const m = H.month(s, new Date().getMonth() + 1);
    return `<div class="card pg-card ${s.active === false ? "stopped" : ""}">
      <div class="pg-card-head"><div><strong>${esc(s.name)}</strong> <span class="pg-cat">${esc(s.category)}</span></div>
        <button type="button" class="ghost small" data-edit="${esc(s.id)}">Edit</button></div>
      <div class="pg-facts">
        <span><b>Who</b>${esc(whoOf(s))}</span>
        <span><b>How often</b>${esc(H.label(s.cadence))}${s.cadence !== "one_time" ? " · " + esc(months) : ""}</span>
        <span><b>Time</b>${s.hours_per_visit ? hrs(s.hours_per_visit) + " a visit" + (s.summer_hours != null && s.summer_hours !== "" ? `, ${hrs(s.summer_hours)} Jun to Sep` : "") : "Not set"}</span>
        <span><b>Rate</b>${s.rate ? money0(s.rate) + "/hr" : s.billable === false ? "Not billed" : "Not set"}${m.amount ? ` · about ${money0(m.amount)} this month` : ""}</span>
        ${s.vendor ? `<span><b>Vendor</b>${esc(s.vendor)}</span>` : ""}
      </div>
      ${s.active === false ? `<p class="small muted">Stopped</p>` : `<p class="pg-next"><span class="pg-tag ${tone}">${esc(label)}</span> ${d.next ? `Next ${esc(nice(d.next))}` : ""} · Last visit ${esc(d.last ? nice(d.last) : "none logged")}</p>`}
      ${s.notes ? `<p class="small muted pg-notes">${esc(s.notes)}</p>` : ""}
    </div>`;
  }

  // =====================================================================
  // Add or change a service
  // =====================================================================
  function modal(html) {
    const root = $("#modalRoot");
    root.innerHTML = `<div class="modal-back"><div class="modal wide" role="dialog" aria-modal="true">${html}</div></div>`;
    const close = () => { root.innerHTML = ""; };
    $(".modal-back", root).addEventListener("click", (e) => { if (e.target.classList.contains("modal-back")) close(); });
    $$("[data-close]", root).forEach((b) => (b.onclick = close));
    return { m: $(".modal", root), close };
  }

  function openService(s, isNew) {
    const team = state.people.filter((p) => p.active !== false).map((p) => p.full_name || p.email).filter(Boolean).sort();
    const known = ["Site visit", "Punch list", "Flower maintenance", "Flower oversight", "EZ-FLO refill", "Tree pruning", "Plant health treatment", "Irrigation check", "Holiday lights", "Seasonal decor", "Herb garden maintenance", "Vegetable garden maintenance", "Reporting"];
    const allMonths = !s.months || !s.months.length;
    const v = (x) => (x == null ? "" : esc(x));
    const { m, close } = modal(`
      <h2>${isNew ? "Add a service" : "Change this service"}</h2>
      <p class="small muted">${esc(clientName(s.client_id))}</p>
      <div class="grid2">
        <div class="field"><label for="fName">Service</label><input id="fName" list="fNames" value="${v(s.name)}" placeholder="Flower maintenance"><datalist id="fNames">${known.map((k) => `<option value="${esc(k)}">`).join("")}</datalist></div>
        <div class="field"><label for="fCat">Budget category</label><select id="fCat">${H.CATEGORIES.map((k) => `<option ${k === s.category ? "selected" : ""}>${esc(k)}</option>`).join("")}</select></div>
        <div class="field"><label for="fWho">Who does it</label><input id="fWho" list="fTeam" value="${v(s.assigned_to)}" placeholder="A teammate, Landscaper or a vendor"><datalist id="fTeam">${team.concat(["Landscaper"]).map((k) => `<option value="${esc(k)}">`).join("")}</datalist>
          <p class="hint">Pick a teammate and their Time Tracker visits here count as the last visit.</p></div>
        <div class="field"><label for="fCad">How often</label><select id="fCad">${H.CADENCES.map(([k, label]) => `<option value="${k}" ${k === s.cadence ? "selected" : ""}>${esc(label)}</option>`).join("")}</select></div>
        <div class="field"><label for="fHrs">Hours a visit</label><input id="fHrs" type="number" step="0.25" min="0" value="${v(s.hours_per_visit)}"></div>
        <div class="field"><label for="fSum">Hours a visit, June to September <span class="muted">(if different)</span></label><input id="fSum" type="number" step="0.25" min="0" value="${v(s.summer_hours)}" placeholder="Same"></div>
        <div class="field"><label for="fRate">Rate ($ an hour)</label><input id="fRate" type="number" step="1" min="0" value="${v(s.rate)}"></div>
        <div class="field"><label for="fNext">Next visit <span class="muted">(one-time and yearly, or to set it by hand)</span></label><input id="fNext" type="date" value="${v(s.next_date)}"></div>
        <div class="field"><label for="fVendor">Outside vendor <span class="muted">(if a vendor does it)</span></label><input id="fVendor" value="${v(s.vendor)}"></div>
        <div class="field"><label for="fEnd">Ends on <span class="muted">(leave empty if ongoing)</span></label><input id="fEnd" type="date" value="${v(s.end_date)}"></div>
      </div>
      <div class="field"><label>Months it runs</label>
        <label class="check"><input type="checkbox" id="fAll" ${allMonths ? "checked" : ""}> All year</label>
        <div class="pg-months ${allMonths ? "hidden" : ""}" id="fMonths">${H.MONTHS.map((mo, i) => `<label class="check"><input type="checkbox" value="${i + 1}" ${!allMonths && s.months.map(Number).includes(i + 1) ? "checked" : ""}> ${mo}</label>`).join("")}</div></div>
      <label class="check"><input type="checkbox" id="fBill" ${s.billable !== false ? "checked" : ""}> Billable</label>
      <div class="field"><label for="fNotes">Notes</label><textarea id="fNotes" rows="2">${esc(s.notes || "")}</textarea></div>
      <div class="btn-row pg-modal-acts">
        <button type="button" id="fSave">Save</button>
        <button type="button" class="secondary" data-close>Cancel</button>
        ${isNew ? "" : `<span class="pg-spacer"></span>${s.active === false ? `<button type="button" class="secondary" id="fRestart">Start again</button>` : `<button type="button" class="secondary" id="fStop">Stop this service</button>`}<button type="button" class="danger" id="fDel">Delete</button>`}
      </div>`);
    $("#fAll", m).onchange = () => $("#fMonths", m).classList.toggle("hidden", $("#fAll", m).checked);
    const num = (id) => { const x = $(id, m).value; return x === "" ? null : Number(x); };
    const collect = () => {
      const who = $("#fWho", m).value.trim();
      const person = state.people.find((p) => (p.full_name || p.email) === who);
      const months = $("#fAll", m).checked ? null : $$("#fMonths input:checked", m).map((x) => Number(x.value));
      return { ...s, name: $("#fName", m).value.trim(), category: $("#fCat", m).value, assigned_to: who, user_id: person ? person.id : null, cadence: $("#fCad", m).value,
        months: months && months.length ? months : null, hours_per_visit: num("#fHrs"), summer_hours: num("#fSum"), rate: num("#fRate"),
        next_date: $("#fNext", m).value || null, end_date: $("#fEnd", m).value || null, vendor: $("#fVendor", m).value.trim(), billable: $("#fBill", m).checked, notes: $("#fNotes", m).value.trim() };
    };
    const put = async (next, msg) => {
      try {
        await S.save(next, myName());
        const i = state.services.findIndex((x) => x.id === next.id);
        if (i >= 0) state.services[i] = next; else state.services.push(next);
        close(); toast(msg); route();
      } catch (e) { fail(e); }
    };
    $("#fSave", m).onclick = () => {
      const next = collect();
      if (!next.name) { toast("Give the service a name.", true); return; }
      put(next, "Saved.");
    };
    if ($("#fStop", m)) $("#fStop", m).onclick = () => put({ ...collect(), active: false, end_date: collect().end_date || today }, "Stopped. It stays on the client's page.");
    if ($("#fRestart", m)) $("#fRestart", m).onclick = () => put({ ...collect(), active: true, end_date: null }, "Started again.");
    if ($("#fDel", m)) $("#fDel", m).onclick = async () => {
      if (!$("#fDel", m).dataset.sure) { $("#fDel", m).dataset.sure = "1"; $("#fDel", m).textContent = "Tap again to delete"; return; }
      try { await S.remove(s.id); state.services = state.services.filter((x) => x.id !== s.id); close(); toast("Deleted."); route(); } catch (e) { fail(e); }
    };
  }


  // =====================================================================
  // Vendor estimates board and redo projects
  //   #estimates     Every vendor estimate from Needed to Scheduled, with
  //                  the ones sitting too long flagged
  //   #projects      Redo Project reports: items, who, billable, estimates
  // Table: supabase/20_estimates_and_redo.sql. A punch list item with a
  // vendor under "Vendor estimate" lands here on its own.
  // =====================================================================
  const STAGES = H.EST_STAGES, CLOSED = H.EST_CLOSED;
  const stageOf = (k) => STAGES.concat(CLOSED).find((x) => x.k === k) || STAGES[0];
  const BILLING = [["", "Not set"], ["billable", "Billable"], ["nb", "No charge"], ["rec", "Recommendation only"]];
  const billLabel = (k) => (BILLING.find((b) => b[0] === (k || "")) || BILLING[0])[1];
  const daysIn = (e) => H.estDays(e, today);
  const late = (e) => H.estLate(e, today);
  const openEstimates = () => state.estimates.filter((e) => STAGES.some((s) => s.k === e.stage));

  function renderEstimates() {
    const open = openEstimates();
    const lateN = open.filter(late).length;
    const closed = state.estimates.filter((e) => !STAGES.some((s) => s.k === e.stage)).sort((a, b) => String(b.updated_at || "").localeCompare(String(a.updated_at || ""))).slice(0, 30);
    $("#view").innerHTML = `
      <div class="page-head"><div><p class="eyebrow">Office</p><h1>Vendor estimates</h1></div>
        <div class="btn-row"><button type="button" id="addEst">+ Add an estimate</button></div></div>
      <p class="pg-intro muted">Every estimate we need from a vendor, from asking to scheduled. A report item with a vendor under <b>Vendor estimate</b> shows up under Needed on its own. Tap a card to move it along, add the amount or attach the estimate.${lateN ? ` <b class="pg-over">${lateN} ${lateN === 1 ? "is" : "are"} sitting too long.</b>` : ""}</p>
      ${state.estimatesMissing ? `<div class="notice pg-notice">Vendor estimates aren't set up in Supabase yet. Run <code>supabase/20_estimates_and_redo.sql</code>.</div>` : ""}
      <div class="es-board">${STAGES.map((st) => {
        const list = open.filter((e) => e.stage === st.k).sort((a, b) => late(b) - late(a) || daysIn(b) - daysIn(a));
        return `<section class="es-col"><h2>${esc(st.label)} <span>${list.length || ""}</span></h2><p class="es-tip">${esc(st.tip)}</p>
          ${list.map(estCard).join("") || `<p class="es-none">Nothing here</p>`}</section>`;
      }).join("")}</div>
      ${closed.length ? `<details class="es-closed"><summary>Done and closed (${closed.length})</summary><div class="es-closed-list">${closed.map(estCard).join("")}</div></details>` : ""}`;
    $("#addEst").onclick = () => openEstimate({ id: uid(), client_id: null, title: "", vendor: "", stage: "needed", stage_dates: { needed: today }, amount: null, billing: "", consultant: "", scheduled_for: null, notes: "" }, true);
    bindEstCards();
  }

  function estCard(e) {
    const st = stageOf(e.stage);
    const d = daysIn(e);
    const isLate = STAGES.some((s) => s.k === e.stage) && late(e);
    return `<button type="button" class="es-card ${isLate ? "late" : ""}" data-est="${esc(e.id)}">
      <strong>${esc(e.title || "Untitled")}</strong>
      <span class="es-client">${esc(e.client_id ? clientName(e.client_id) : "No client")}</span>
      <span class="es-meta">${esc([e.vendor, e.amount != null && e.amount !== "" ? money0(e.amount) : "", e.billing ? billLabel(e.billing) : ""].filter(Boolean).join(" · "))}</span>
      <span class="es-when">${e.stage === "scheduled" && e.scheduled_for ? `Scheduled ${esc(nice(e.scheduled_for))}${isLate ? " · date passed" : ""}` : STAGES.some((s) => s.k === e.stage) ? `${esc(st.label)} ${d === 0 ? "today" : `${d} day${d === 1 ? "" : "s"}`}${isLate ? " · too long" : ""}` : esc(st.label)}${e.file_path ? " · 📎" : ""}</span>
    </button>`;
  }
  const bindEstCards = () => $$("[data-est]").forEach((b) => (b.onclick = () => openEstimate(clone(state.estimates.find((x) => x.id === b.dataset.est)))));

  function openEstimate(e, isNew) {
    const v = (x) => (x == null ? "" : esc(x));
    const team = state.people.filter((p) => p.active !== false).map((p) => p.full_name || p.email).filter(Boolean).sort();
    const vendors = [...new Set(state.estimates.map((x) => x.vendor).concat(state.services.map((s) => s.vendor), ["Heartwood Tree Care", "American Tree & Plant Solutions", "Landscaper"]).filter(Boolean))].sort();
    const st = stageOf(e.stage);
    const idx = STAGES.findIndex((s) => s.k === e.stage);
    const hist = STAGES.concat(CLOSED).filter((s) => e.stage_dates && e.stage_dates[s.k]).map((s) => `<li><b>${esc(s.label)}</b> ${esc(nice(e.stage_dates[s.k]))}</li>`).join("");
    const { m, close } = modal(`
      <h2>${isNew ? "Add a vendor estimate" : esc(e.title || "Vendor estimate")}</h2>
      ${isNew ? "" : `<p class="small muted">${esc(e.client_id ? clientName(e.client_id) : "")}${e.report_id ? ` · <a href="index.html${q}#/report/${esc(e.report_id)}">Open the report</a>` : ""}</p>`}
      ${!isNew && idx >= 0 && idx < STAGES.length - 1 ? `<div class="es-step"><span class="pg-tag ${late(e) ? "pink" : "green"}">${esc(st.label)} · ${daysIn(e)} day${daysIn(e) === 1 ? "" : "s"}</span><button type="button" id="eNext">${esc(st.next)} →</button></div>` : ""}
      ${!isNew && e.stage === "scheduled" ? `<div class="es-step"><span class="pg-tag green">Scheduled</span><button type="button" id="eNext">Work is done ✓</button></div>` : ""}
      <div class="grid2">
        <div class="field"><label for="eClient">Client</label><select id="eClient"><option value="">Pick a client</option>${state.clients.filter((c) => c.active !== false || String(c.id) === String(e.client_id)).map((c) => `<option value="${esc(c.id)}" ${String(c.id) === String(e.client_id) ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select></div>
        <div class="field"><label for="eTitle">What it's for</label><input id="eTitle" value="${v(e.title)}" placeholder="Prune the two mesquites at the front entry"></div>
        <div class="field"><label for="eVendor">Vendor</label><input id="eVendor" list="eVendors" value="${v(e.vendor)}"><datalist id="eVendors">${vendors.map((x) => `<option value="${esc(x)}">`).join("")}</datalist></div>
        <div class="field"><label for="eStage">Step</label><select id="eStage">${STAGES.concat(CLOSED).map((s) => `<option value="${s.k}" ${s.k === e.stage ? "selected" : ""}>${esc(s.label)}</option>`).join("")}</select></div>
        <div class="field"><label for="eAmt">Amount ($)</label><input id="eAmt" type="number" step="0.01" min="0" value="${v(e.amount)}"></div>
        <div class="field"><label for="eBill">Billing</label><select id="eBill">${BILLING.map(([k, l]) => `<option value="${k}" ${k === (e.billing || "") ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></div>
        <div class="field"><label for="eCons">Consultant</label><input id="eCons" list="eTeam" value="${v(e.consultant)}"><datalist id="eTeam">${team.map((x) => `<option value="${esc(x)}">`).join("")}</datalist></div>
        <div class="field"><label for="eSched">Scheduled for</label><input id="eSched" type="date" value="${v(e.scheduled_for)}"></div>
      </div>
      <div class="field"><label>Estimate file</label>
        <div class="es-file">${e.file_path ? `<button type="button" class="ghost small" id="eOpen">📎 ${esc(e.file_name || "Open the estimate")}</button>` : `<span class="small muted">No file yet</span>`}
          <label class="btn secondary small">${e.file_path ? "Replace" : "Attach the estimate"}<input type="file" id="eFile" accept="application/pdf,image/*" hidden></label></div></div>
      <div class="field"><label for="eNotes">Notes</label><textarea id="eNotes" rows="2">${esc(e.notes || "")}</textarea></div>
      ${hist ? `<ul class="es-hist">${hist}</ul>` : ""}
      <div class="btn-row pg-modal-acts">
        <button type="button" id="eSave">Save</button>
        <button type="button" class="secondary" data-close>Cancel</button>
        ${isNew ? "" : `<span class="pg-spacer"></span><button type="button" class="danger" id="eDel">Delete</button>`}
      </div>`);
    let file = null;
    $("#eFile", m).onchange = (ev) => { file = ev.target.files[0] || null; if (file) toast(`${file.name} will be attached when you save.`); };
    if ($("#eOpen", m)) $("#eOpen", m).onclick = async () => { try { window.open(await S.estimateFileUrl(e.file_path), "_blank", "noopener"); } catch (err) { fail(err); } };
    const collect = (stage) => {
      const next = { ...e, client_id: $("#eClient", m).value ? Number($("#eClient", m).value) || $("#eClient", m).value : null, title: $("#eTitle", m).value.trim(), vendor: $("#eVendor", m).value.trim(),
        stage: stage || $("#eStage", m).value, amount: $("#eAmt", m).value === "" ? null : Number($("#eAmt", m).value), billing: $("#eBill", m).value,
        consultant: $("#eCons", m).value.trim(), scheduled_for: $("#eSched", m).value || null, notes: $("#eNotes", m).value.trim(), stage_dates: { ...(e.stage_dates || {}) } };
      if (next.stage !== e.stage || !next.stage_dates[next.stage]) next.stage_dates[next.stage] = today;
      return next;
    };
    const put = async (next, msg) => {
      if (!next.title) { toast("Say what the estimate is for.", true); return; }
      try {
        if (file) { const f = await S.uploadEstimateFile(next.id, file); next.file_path = f.path; next.file_name = file.name; }
        await S.saveEstimate(next, myName());
        const i = state.estimates.findIndex((x) => x.id === next.id);
        if (i >= 0) state.estimates[i] = next; else state.estimates.push(next);
        close(); toast(msg); route();
      } catch (err) { fail(err); }
    };
    $("#eSave", m).onclick = () => put(collect(), "Saved.");
    if ($("#eNext", m)) $("#eNext", m).onclick = () => {
      const to = e.stage === "scheduled" ? "done" : STAGES[idx + 1].k;
      if (to === "scheduled" && !$("#eSched", m).value) { toast("Add the date it's scheduled for first.", true); $("#eSched", m).focus(); return; }
      put(collect(to), `Moved to ${stageOf(to).label}.`);
    };
    if ($("#eDel", m)) $("#eDel", m).onclick = async () => {
      if (!$("#eDel", m).dataset.sure) { $("#eDel", m).dataset.sure = "1"; $("#eDel", m).textContent = "Tap again to delete"; return; }
      try { await S.removeEstimate(e.id); state.estimates = state.estimates.filter((x) => x.id !== e.id); close(); toast("Deleted."); route(); } catch (err) { fail(err); }
    };
  }

  // Redo projects: each Redo Project report with its items, people and estimates
  function projectItems(r) {
    const out = [];
    for (const sec of r.sections || []) if (sec.kind === "punchlist") for (const it of (((r.content || {})[sec.key] || {}).items || [])) if (it.photo || String(it.text || "").trim()) out.push(it);
    return out;
  }
  function renderProjects() {
    const list = state.projects.slice().sort((a, b) => String(b.report_date || "").localeCompare(String(a.report_date || "")));
    $("#view").innerHTML = `
      <div class="page-head"><div><p class="eyebrow">Office</p><h1>Redo projects</h1></div>
        <div class="btn-row"><a class="btn" href="index.html${q}#/new">+ Start a redo project</a></div></div>
      <p class="pg-intro muted">A redo project is one report for the whole job, like the Casa Feliz front entry: a photo, the timing and the task for each item, who does it, and whether it's billable. Start a report in Reports as usual, add the items, and on the next step pick <b>Redo Project</b> as the kind of report. Items with a vendor under <b>Vendor estimate</b> go on the <a href="#estimates">estimates board</a>.</p>
      ${list.length ? `<div class="pg-cards">${list.map((r) => {
        const items = projectItems(r);
        const n = (k) => items.filter((it) => (it.status || "open") === k).length;
        const people = [...new Set(items.map((it) => it.assigned).filter(Boolean))];
        const bill = items.filter((it) => it.bill === "billable").length;
        const ests = state.estimates.filter((e) => e.report_id === r.id && e.stage !== "not_needed");
        const pct = items.length ? Math.round((n("done") / items.length) * 100) : 0;
        const dates = items.map((it) => it.due || it.date).filter(Boolean).sort();
        return `<a class="card pg-card es-proj" href="index.html${q}#/report/${esc(r.id)}">
          <div class="pg-card-head"><div><strong>${esc(r.client_name || "Client")}</strong> <span class="pg-cat">${esc(r.property || "")}</span></div><span class="pg-tag ${pct === 100 ? "green" : "brown"}">${pct}% done</span></div>
          <div class="es-bar"><i style="width:${pct}%"></i></div>
          <div class="pg-facts">
            <span><b>Items</b>${items.length} · ${n("open")} open, ${n("progress")} in progress, ${n("done")} done</span>
            <span><b>Timing</b>${dates.length ? `${esc(nice(dates[0]))} to ${esc(nice(dates[dates.length - 1]))}` : "Not set"}</span>
            <span><b>Who</b>${esc(people.join(", ") || "Not assigned")}</span>
            <span><b>Billable</b>${bill} of ${items.length} item${items.length === 1 ? "" : "s"}</span>
            ${ests.length ? `<span><b>Vendor estimates</b>${ests.map((e) => `${esc(e.vendor)}: ${esc(stageOf(e.stage).label)}`).join(", ")}</span>` : ""}
          </div></a>`;
      }).join("")}</div>` : `<div class="card pg-empty"><p>No redo projects yet. In Reports, start a new report, add the items and pick <b>Redo Project</b> as the kind of report.</p></div>`}`;
  }

  // =====================================================================
  // Sales: yearly reminders and opportunities
  //   #sales     This month's and next month's yearly reminders (with what
  //              each client had last year and a Get a bid button), and
  //              the services each client doesn't have yet
  // Tables: supabase/21_sales_reminders.sql. Offerings: js/schedule.js.
  // =====================================================================
  const OFF = H.OFFERINGS;
  const offLabel = (k) => (OFF.find((o) => o.k === k) || { label: k }).label;
  const thisYear = Number(today.slice(0, 4));
  const thisMonth = Number(today.slice(5, 7));
  // Last 15 months of work per client per offering, from time and receipts
  function pastWork() {
    if (state._past) return state._past;
    const st = Object.fromEntries((state.serviceTypes || []).map((t) => [String(t.id), t]));
    const out = {};
    const add = (client, off, date, amount, what) => {
      if (!client || !off) return;
      const k = `${client}|${off}`;
      const o = (out[k] = out[k] || { last: "", amount: 0, what: new Set() });
      if (String(date) > o.last) o.last = String(date).slice(0, 10);
      o.amount += Number(amount || 0);
      if (what) o.what.add(what);
    };
    for (const e of state.activity.entries || []) {
      const t = st[String(e.service_type_id)] || {};
      add(e.client_id, H.offeringFor(`${t.name || ""} ${e.description || ""}`), e.entry_date, Number(e.hours || 0) * Number(t.rate || 0), t.name);
    }
    for (const r of state.activity.receipts || []) add(r.client_id, H.offeringFor(`${r.vendor || ""} ${r.notes || ""}`), r.purchase_date, r.amount, r.vendor);
    return (state._past = out);
  }
  // Does the client already get this offering (an active service, or work in the last 15 months)?
  function hasOffering(clientId, k) {
    const svc = state.services.some((s) => String(s.client_id) === String(clientId) && s.active !== false && H.offeringFor(`${s.name} ${s.category} ${s.vendor}`) === k);
    return svc || !!pastWork()[`${clientId}|${k}`];
  }
  const oppOf = (clientId, key, year = 0) => state.opportunities.find((o) => String(o.client_id) === String(clientId) && o.key === key && Number(o.year || 0) === year);
  // Clients we work with: anyone with services or time in the last 15 months
  function programClients() {
    const ids = new Set(state.services.filter((s) => s.active !== false).map((s) => String(s.client_id)));
    for (const e of state.activity.entries || []) if (e.client_id) ids.add(String(e.client_id));
    return state.clients.filter((c) => ids.has(String(c.id)) && c.active !== false && !/^admin\b/i.test(c.name)).sort((a, b) => a.name.localeCompare(b.name));
  }
  const OPP = { pitched: ["Offered", "brown"], booked: ["Booked", "green"], not_fit: ["Not a fit", "gray"], skipped: ["Not this year", "gray"] };

  function renderSales() {
    const months = [thisMonth, (thisMonth % 12) + 1];
    const rems = state.reminders.filter((r) => r.active !== false).sort((a, b) => ((a.month - thisMonth + 12) % 12) - ((b.month - thisMonth + 12) % 12) || a.title.localeCompare(b.title));
    const soon = rems.filter((r) => months.includes(Number(r.month)));
    const later = rems.filter((r) => !months.includes(Number(r.month)));
    const clients = programClients();
    $("#view").innerHTML = `
      <div class="page-head"><div><p class="eyebrow">Office</p><h1>Sales and yearly reminders</h1></div>
        <div class="btn-row"><button type="button" id="addRem">+ Add a reminder</button></div></div>
      <p class="pg-intro muted">Work that comes back every year, in the month to start on it, with what each client had last year. <b>Get a bid</b> puts it on the <a href="#estimates">vendor estimates board</a>. Below that, the services each client doesn't have yet.</p>
      ${state.salesMissing ? `<div class="notice pg-notice">Yearly reminders aren't set up in Supabase yet. Run <code>supabase/21_sales_reminders.sql</code>.</div>` : ""}
      ${soon.length ? soon.map((r) => remCard(r, clients)).join("") : `<div class="card pg-empty"><p>Nothing due this month or next.</p></div>`}
      ${later.length ? `<h2 class="pg-h">Later in the year</h2><div class="sl-later">${later.map((r) => `<button type="button" class="es-card" data-rem="${esc(r.id)}"><strong>${esc(r.title)}</strong><span class="es-meta">${esc(H.MONTHS[r.month - 1])}${r.vendor ? " · " + esc(r.vendor) : ""}</span></button>`).join("")}</div>` : ""}
      <h2 class="pg-h">Opportunities <span class="muted small">What each client doesn't have from us yet</span></h2>
      ${clients.length ? `<div class="pg-scroll"><table class="pg-table sl-matrix"><thead><tr><th>Client</th>${OFF.map((o) => `<th title="${esc(o.label)}">${esc(o.short)}</th>`).join("")}</tr></thead><tbody>
        ${clients.map((c) => `<tr><td><a href="#client=${esc(c.id)}">${esc(c.name)}</a></td>${OFF.map((o) => oppCell(c, o)).join("")}</tr>`).join("")}
      </tbody></table></div>
      <p class="small muted">✓ they get it now or had it in the last 15 months. Tap an open box to mark it Offered, Booked or Not a fit.</p>` : `<p class="muted">No clients with services yet.</p>`}`;
    $("#addRem").onclick = () => openReminder({ id: uid(), title: "", month: thisMonth, offering: "trees", vendor: "", notes: "", active: true }, true);
    $$("[data-rem]").forEach((b) => (b.onclick = () => openReminder(clone(state.reminders.find((r) => r.id === b.dataset.rem)))));
    bindSales();
  }

  function oppCell(c, o) {
    if (hasOffering(c.id, o.k)) return `<td class="sl-has" title="${esc(o.label)}: they have it">✓</td>`;
    const op = oppOf(c.id, o.k);
    const [label, tone] = op ? OPP[op.status] : ["Open", ""];
    return `<td><button type="button" class="sl-cell ${tone}" data-opp="${esc(c.id)}|${esc(o.k)}|0" title="${esc(o.label)}">${esc(label)}</button></td>`;
  }

  // One reminder: the clients it fits, with last year's work
  function remCard(r, clients) {
    const fits = clients.filter((c) => hasOffering(c.id, r.offering) || oppOf(c.id, `reminder:${r.id}`, thisYear));
    const others = clients.filter((c) => !fits.includes(c));
    const row = (c) => {
      const p = pastWork()[`${c.id}|${r.offering}`];
      const op = oppOf(c.id, `reminder:${r.id}`, thisYear);
      const est = state.estimates.find((e) => String(e.client_id) === String(c.id) && e.title === `${r.title} (${thisYear})`);
      return `<tr><td><a href="#client=${esc(c.id)}">${esc(c.name)}</a></td>
        <td>${p ? `${esc(nice(p.last))} · ${money0(p.amount)}${p.what.size ? ` · ${esc([...p.what].slice(0, 2).join(", "))}` : ""}` : `<span class="muted">Nothing last year</span>`}</td>
        <td class="sl-acts">${est ? `<a class="pg-tag green" href="#estimates">Estimate: ${esc(H.EST_STAGES.concat(H.EST_CLOSED).find((s) => s.k === est.stage).label)}</a>`
          : op ? `<span class="pg-tag ${OPP[op.status][1]}">${esc(OPP[op.status][0])}</span> <button type="button" class="ghost small" data-undo="${esc(op.id)}">Undo</button>`
          : `${r.vendor ? `<button type="button" class="small" data-bid="${esc(r.id)}|${esc(c.id)}">Get a bid</button>` : `<button type="button" class="small" data-mark="${esc(c.id)}|reminder:${esc(r.id)}|${thisYear}|pitched">Offered</button>`}
             <button type="button" class="ghost small" data-mark="${esc(c.id)}|reminder:${esc(r.id)}|${thisYear}|skipped">Not this year</button>`}</td></tr>`;
    };
    return `<div class="card sl-rem">
      <div class="pg-card-head"><div><p class="eyebrow">${esc(H.MONTHS[r.month - 1])}${Number(r.month) === thisMonth ? " · this month" : " · next month"}</p><h2>${esc(r.title)}</h2>
        <p class="small muted">${esc([offLabel(r.offering), r.vendor].filter(Boolean).join(" · "))}${r.notes ? ` · ${esc(r.notes)}` : ""}</p></div>
        <button type="button" class="ghost small" data-rem="${esc(r.id)}">Edit</button></div>
      ${fits.length ? `<table class="pg-table"><thead><tr><th>Client</th><th>Last 15 months</th><th></th></tr></thead><tbody>${fits.map(row).join("")}</tbody></table>` : `<p class="small muted">No client had this in the last 15 months.</p>`}
      ${others.length ? `<details class="sl-more"><summary>Offer it to another client (${others.length})</summary><table class="pg-table"><tbody>${others.map(row).join("")}</tbody></table></details>` : ""}
    </div>`;
  }

  function bindSales() {
    $$("[data-mark]").forEach((b) => (b.onclick = () => { const [cid, key, year, status] = b.dataset.mark.split("|"); setOpp(cid, key, Number(year), status); }));
    $$("[data-undo]").forEach((b) => (b.onclick = async () => { try { await S.removeOpp(b.dataset.undo); state.opportunities = state.opportunities.filter((o) => o.id !== b.dataset.undo); route(); } catch (e) { fail(e); } }));
    $$("[data-opp]").forEach((b) => (b.onclick = () => {
      const [cid, key] = b.dataset.opp.split("|");
      const cur = oppOf(cid, key);
      const order = [null, "pitched", "booked", "not_fit"];
      const next = order[(order.indexOf(cur ? cur.status : null) + 1) % order.length];
      if (!next) { S.removeOpp(cur.id).then(() => { state.opportunities = state.opportunities.filter((o) => o.id !== cur.id); route(); }, fail); return; }
      setOpp(cid, key, 0, next);
    }));
    $$("[data-bid]").forEach((b) => (b.onclick = async () => {
      const [rid, cid] = b.dataset.bid.split("|");
      const r = state.reminders.find((x) => x.id === rid);
      const e = { id: uid(), client_id: Number(cid) || cid, report_id: null, title: `${r.title} (${thisYear})`, vendor: r.vendor, stage: "needed", stage_dates: { needed: today }, amount: null, billing: "billable", consultant: myName(), scheduled_for: null, notes: r.notes || "" };
      try { await S.saveEstimate(e, myName()); state.estimates.push(e); await setOpp(cid, `reminder:${rid}`, thisYear, "pitched", true); toast(`On the estimates board under Needed.`); route(); } catch (err) { fail(err); }
    }));
  }

  async function setOpp(clientId, key, year, status, quiet) {
    const cur = oppOf(clientId, key, year);
    const o = { ...(cur || { id: uid(), client_id: Number(clientId) || clientId, key, year, notes: "" }), status };
    try {
      await S.saveOpp(o, myName());
      state.opportunities = state.opportunities.filter((x) => x.id !== o.id).concat([o]);
      if (!quiet) route();
    } catch (e) { fail(e); }
  }

  function openReminder(r, isNew) {
    const v = (x) => (x == null ? "" : esc(x));
    const { m, close } = modal(`
      <h2>${isNew ? "Add a yearly reminder" : "Change this reminder"}</h2>
      <div class="grid2">
        <div class="field"><label for="rTitle">What to do</label><input id="rTitle" value="${v(r.title)}" placeholder="Ask for tree pruning bids"></div>
        <div class="field"><label for="rMonth">Month to start on it</label><select id="rMonth">${H.MONTHS.map((mo, i) => `<option value="${i + 1}" ${i + 1 === Number(r.month) ? "selected" : ""}>${mo}</option>`).join("")}</select></div>
        <div class="field"><label for="rOff">Service</label><select id="rOff">${OFF.map((o) => `<option value="${o.k}" ${o.k === r.offering ? "selected" : ""}>${esc(o.label)}</option>`).join("")}</select></div>
        <div class="field"><label for="rVendor">Vendor <span class="muted">(adds a Get a bid button)</span></label><input id="rVendor" value="${v(r.vendor)}"></div>
      </div>
      <div class="field"><label for="rNotes">Notes</label><textarea id="rNotes" rows="2">${esc(r.notes || "")}</textarea></div>
      <div class="btn-row pg-modal-acts"><button type="button" id="rSave">Save</button><button type="button" class="secondary" data-close>Cancel</button>
        ${isNew ? "" : `<span class="pg-spacer"></span><button type="button" class="danger" id="rDel">Delete</button>`}</div>`);
    $("#rSave", m).onclick = async () => {
      const next = { ...r, title: $("#rTitle", m).value.trim(), month: Number($("#rMonth", m).value), offering: $("#rOff", m).value, vendor: $("#rVendor", m).value.trim(), notes: $("#rNotes", m).value.trim() };
      if (!next.title) { toast("Say what to do.", true); return; }
      try { await S.saveReminder(next, myName()); state.reminders = state.reminders.filter((x) => x.id !== next.id).concat([next]); close(); toast("Saved."); route(); } catch (e) { fail(e); }
    };
    if ($("#rDel", m)) $("#rDel", m).onclick = async () => {
      if (!$("#rDel", m).dataset.sure) { $("#rDel", m).dataset.sure = "1"; $("#rDel", m).textContent = "Tap again to delete"; return; }
      try { await S.removeReminder(r.id); state.reminders = state.reminders.filter((x) => x.id !== r.id); close(); toast("Deleted."); route(); } catch (e) { fail(e); }
    };
  }

  // On a client's page: what they could also use
  function couldAlso(c) {
    const open = OFF.filter((o) => !hasOffering(c.id, o.k) && !(oppOf(c.id, o.k) && ["booked", "not_fit"].includes(oppOf(c.id, o.k).status)));
    return open.length ? `<h2 class="pg-h">Could also use <a class="small" href="#sales">Sales</a></h2><div class="sl-chips">${open.map((o) => `<span class="pg-tag ${oppOf(c.id, o.k) ? "brown" : ""}">${esc(o.label)}${oppOf(c.id, o.k) ? " · offered" : ""}</span>`).join("")}</div>` : "";
  }

  // =====================================================================
  // Annual Program Review and Budget (March to February)
  //   #reviews          Every client with a program: this year's review
  //   #review=ID        One client: last year by category, next year's
  //                     budget with reasons, the check-in, and the Word file
  // =====================================================================
  const CATS = H.CATEGORIES;
  // The program year being reviewed: March to February. In March 2027 we
  // review Mar 2026 to Feb 2027 and budget Mar 2027 to Feb 2028.
  function programYear(ref) {
    const d = ref ? new Date(ref) : new Date();
    const y = d.getMonth() + 1 >= 3 ? d.getFullYear() : d.getFullYear() - 1;
    return { start: `${y}-03-01`, end: `${y + 1}-02-28`, label: `March ${y} to February ${y + 1}`, next: `March ${y + 1} to February ${y + 2}`, y };
  }
  const PY_MONTHS = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2];
  const blankReview = (clientId, py) => ({ id: uid(), client_id: clientId, year_start: py.start, status: "draft", data: { outside: [], qb: [], next: {}, checkin: {} } });
  const reviewFor = (clientId, py) => state.reviews.find((r) => String(r.client_id) === String(clientId) && r.year_start === py.start);
  const STATUS_R = { draft: ["Draft", "brown"], ready: ["Ready to send", "green"], sent: ["Sent", "gray"] };

  // Budget by category: the client's services at our rates, month by month
  function budgetByCat(clientId) {
    const out = Object.fromEntries(CATS.map((c) => [c, { amount: 0, hours: 0 }]));
    state.services.filter((s) => String(s.client_id) === String(clientId) && s.billable !== false).forEach((s) => {
      const cat = CATS.includes(s.category) ? s.category : "Maintenance";
      PY_MONTHS.forEach((m) => { const x = H.month(s, m); out[cat].amount += x.amount; out[cat].hours += x.hours; });
    });
    return out;
  }

  // Actuals by category, through us: QuickBooks invoice lines when they've
  // been brought in, otherwise Time Tracker hours at list rates plus
  // billable receipts and materials
  function actualByCat(clientId, rv, year) {
    const out = Object.fromEntries(CATS.map((c) => [c, { amount: 0, hours: 0, from: "" }]));
    const qb = (rv.data.qb || []);
    if (qb.length) {
      qb.forEach((l) => { const c = CATS.includes(l.category) ? l.category : "Maintenance"; out[c].amount += Number(l.amount || 0); out[c].from = "QuickBooks"; });
    } else if (year) {
      const svc = Object.fromEntries(state.serviceTypes.map((s) => [s.id, s]));
      (year.entries || []).forEach((e) => {
        const s = svc[e.service_type_id] || {};
        const c = H.categoryFor(s.name || e.description);
        const labor = s.billable !== false && s.rate ? Number(e.hours || 0) * Number(s.rate) : 0;
        const mats = (e.entry_materials || []).reduce((t, m) => t + Number(m.quantity || 0) * Number(m.unit_price || 0), 0);
        out[c].amount += Math.max(labor, Number(e.site_minimum_amount || 0));
        out[c].hours += Number(e.hours || 0);
        if (mats) out[H.categoryFor((e.entry_materials || []).map((m) => m.name).join(" ")) || c].amount += mats;
        out[c].from = "Time Tracker";
      });
      (year.receipts || []).forEach((r) => { const c = H.categoryFor(`${r.vendor} ${r.notes || ""}`); out[c].amount += Number(r.amount || 0); out[c].from = out[c].from || "Receipts"; });
    }
    return out;
  }
  const outsideByCat = (rv) => {
    const out = Object.fromEntries(CATS.map((c) => [c, 0]));
    (rv.data.outside || []).forEach((l) => { out[CATS.includes(l.category) ? l.category : "Maintenance"] += Number(l.amount || 0); });
    return out;
  };
  // Next year's line for a category: what was typed, or a starting
  // suggestion (the larger of budget and actual, rounded to $50)
  function nextLine(rv, cat, budget, actual) {
    const n = (rv.data.next || {})[cat];
    if (n && n.amount !== undefined && n.amount !== null && n.amount !== "") return { amount: Number(n.amount), change: n.change || "", reason: n.reason || "", typed: true };
    const base = Math.max(budget, actual);
    return { amount: base ? Math.ceil(base / 50) * 50 : 0, change: "", reason: "", typed: false };
  }
  const changeOf = (line, budget) => line.change || (!budget && line.amount ? "new" : !line.amount && budget ? "less" : line.amount > budget * 1.05 ? "more" : line.amount < budget * 0.95 ? "less" : "keep");
  const CHANGE = { keep: "Keep as is", more: "More time", less: "Less time", new: "New", stop: "Stop" };

  function renderReviews() {
    const py = programYear();
    const ids = [...new Set(state.services.map((s) => String(s.client_id)))];
    const list = state.clients.filter((c) => ids.includes(String(c.id))).sort((a, b) => a.name.localeCompare(b.name));
    const counts = { draft: 0, ready: 0, sent: 0, none: 0 };
    list.forEach((c) => { const r = reviewFor(c.id, py); counts[r ? r.status : "none"]++; });
    $("#view").innerHTML = `
      <div class="page-head"><div><p class="eyebrow">Annual Program Review and Budget</p><h1>Annual reviews</h1></div>
        <div class="btn-row"><a class="btn secondary" href="#clients">Client programs</a></div></div>
      <p class="muted pg-intro">Each March every client gets an overview of ${esc(py.label)}: what they spent with us and other vendors by category, how it compared with the budget, and next year's budget (${esc(py.next)}) with the reason for each change. January to March is when we put these together.</p>
      <div class="stat-row">
        <div class="stat pg-pink"><div class="label">Not started</div><div class="num">${counts.none}</div></div>
        <div class="stat"><div class="label">Drafts</div><div class="num">${counts.draft}</div></div>
        <div class="stat"><div class="label">Ready to send</div><div class="num">${counts.ready}</div></div>
        <div class="stat"><div class="label">Sent</div><div class="num">${counts.sent}</div></div>
      </div>
      <div class="table-wrap"><table class="pg-table">
        <thead><tr><th>Client</th><th class="num">This year's budget</th><th class="num">Next year</th><th>Status</th><th></th></tr></thead>
        <tbody>${list.map((c) => {
          const r = reviewFor(c.id, py);
          const b = budgetByCat(c.id);
          const bt = CATS.reduce((t, k) => t + b[k].amount, 0);
          const nt = r ? CATS.reduce((t, k) => t + Number(((r.data.next || {})[k] || {}).amount || 0), 0) : 0;
          const [label, tone] = r ? STATUS_R[r.status] : ["Not started", "pink"];
          return `<tr><td><a href="#review=${esc(c.id)}"><strong>${esc(c.name)}</strong></a></td><td class="num">${money0(bt)}</td><td class="num">${nt ? money0(nt) : ""}</td>
            <td><span class="pg-tag ${tone}">${esc(label)}</span></td><td><a href="#review=${esc(c.id)}">${r ? "Open" : "Start"} ›</a></td></tr>`;
        }).join("") || `<tr><td colspan="5" class="muted">Add services to a client first (Client programs); every client with services gets a review.</td></tr>`}</tbody></table></div>`;
  }

  const yearCache = {};
  async function renderReview(id) {
    const c = state.clients.find((x) => String(x.id) === String(id));
    if (!c) { $("#view").innerHTML = `<p class="muted">That client isn't on the list. <a href="#reviews">Back</a></p>`; return; }
    const py = programYear();
    let rv = reviewFor(c.id, py);
    if (!rv) rv = blankReview(c.id, py);
    const key = c.id + py.start;
    if (!yearCache[key]) {
      $("#view").innerHTML = `<p class="muted">Adding up ${esc(c.name)}'s year…</p>`;
      try { yearCache[key] = await S.clientYear(c.id, py.start, py.end); } catch (e) { yearCache[key] = { entries: [], receipts: [] }; fail(e); }
    }
    drawReview(c, py, rv, yearCache[key]);
  }

  function drawReview(c, py, rv, year) {
    const budget = budgetByCat(c.id), actual = actualByCat(c.id, rv, year), outside = outsideByCat(rv);
    const shown = CATS.filter((k) => budget[k].amount || actual[k].amount || outside[k] || ((rv.data.next || {})[k] || {}).amount);
    const sum = (f) => shown.reduce((t, k) => t + f(k), 0);
    const lines = Object.fromEntries(shown.map((k) => [k, nextLine(rv, k, budget[k].amount, actual[k].amount)]));
    const [label, tone] = STATUS_R[rv.status] || STATUS_R.draft;
    const qbCount = (rv.data.qb || []).length;
    const diff = (a, b) => { const d = a - b; return d ? `<span class="${d > 0 ? "pg-over" : "pg-under"}">${d > 0 ? "+" : "−"}${money0(Math.abs(d))}</span>` : "—"; };
    const ci = rv.data.checkin || {};
    $("#view").innerHTML = `
      <p class="small"><a href="#reviews">‹ All annual reviews</a> · <a href="#client=${esc(c.id)}">${esc(c.name)}'s services</a></p>
      <div class="page-head"><div><p class="eyebrow">Annual Program Review · ${esc(py.label)}</p><h1>${esc(c.name)}</h1></div>
        <div class="btn-row"><span class="pg-tag ${tone}">${esc(label)}</span><button type="button" id="rvWord">Download Word</button></div></div>

      <h2 class="pg-h">1. Last year by category <span class="muted small">${esc(py.label)}</span></h2>
      <p class="small muted">Budget: the client's services at our rates. Through us: ${qbCount ? `${qbCount} QuickBooks invoice lines` : "Time Tracker hours at list rates, materials and billable receipts so far"}. Other vendors: what the client paid other companies directly.</p>
      <div class="table-wrap"><table class="pg-table pg-rv">
        <thead><tr><th>Category</th><th class="num">Budget</th><th class="num">Through us</th><th class="num">Over / under</th><th class="num">Hours (budget / logged)</th><th class="num">Other vendors</th><th class="num">Total spend</th></tr></thead>
        <tbody>${shown.map((k) => `<tr><td>${esc(k)}</td><td class="num">${money0(budget[k].amount)}</td><td class="num">${money0(actual[k].amount)}</td><td class="num">${diff(actual[k].amount, budget[k].amount)}</td>
          <td class="num">${budget[k].hours || actual[k].hours ? `${Math.round(budget[k].hours)} / ${Math.round(actual[k].hours)}` : ""}</td><td class="num">${outside[k] ? money0(outside[k]) : ""}</td><td class="num"><strong>${money0(actual[k].amount + outside[k])}</strong></td></tr>`).join("") || `<tr><td colspan="7" class="muted">No services, time or spend yet for this year.</td></tr>`}</tbody>
        ${shown.length ? `<tfoot><tr><td><strong>Total</strong></td><td class="num"><strong>${money0(sum((k) => budget[k].amount))}</strong></td><td class="num"><strong>${money0(sum((k) => actual[k].amount))}</strong></td><td class="num">${diff(sum((k) => actual[k].amount), sum((k) => budget[k].amount))}</td><td></td><td class="num"><strong>${money0(sum((k) => outside[k]))}</strong></td><td class="num"><strong>${money0(sum((k) => actual[k].amount + outside[k]))}</strong></td></tr></tfoot>` : ""}
      </table></div>
      <div class="btn-row pg-rv-acts">
        <label class="btn secondary pg-file">Bring in QuickBooks invoices<input type="file" id="rvQb" accept=".xlsx,.csv" hidden></label>
        ${qbCount ? `<button type="button" class="ghost small" id="rvQbClear">Use the Time Tracker instead</button>` : ""}
        <span class="small muted">QuickBooks: Reports › Sales by Customer Detail, dates ${esc(nice(py.start))} to ${esc(nice(py.end))}, Export to Excel.</span>
      </div>

      <h2 class="pg-h">2. Other vendors the client pays directly</h2>
      <p class="small muted">The landscaper's own charges, a pool or pest company, anything not billed through us, so the overview shows their whole spend.</p>
      <div class="pg-outside">${(rv.data.outside || []).map((l, i) => `<div class="pg-out-row" data-i="${i}">
          <input data-o="vendor" value="${esc(l.vendor || "")}" placeholder="Vendor">
          <select data-o="category">${CATS.map((k) => `<option ${k === l.category ? "selected" : ""}>${esc(k)}</option>`).join("")}</select>
          <input data-o="amount" type="number" step="1" value="${esc(l.amount ?? "")}" placeholder="$ for the year">
          <input data-o="note" value="${esc(l.note || "")}" placeholder="Note">
          <button type="button" class="ghost small" data-odel="${i}" aria-label="Remove">✕</button></div>`).join("")}</div>
      <button type="button" class="secondary small" id="rvAddOut">+ Add a vendor</button>

      <h2 class="pg-h">3. Next year's budget <span class="muted small">${esc(py.next)}</span></h2>
      <p class="small muted">Starts at the larger of this year's budget and what was spent. Change any amount, pick what's changing and say why: the reason goes on the client's overview.</p>
      <div class="table-wrap"><table class="pg-table pg-next-t">
        <thead><tr><th>Category</th><th class="num">This year</th><th class="num">Next year</th><th>Change</th><th>Reason</th></tr></thead>
        <tbody>${CATS.filter((k) => shown.includes(k) || (rv.data.next || {})[k]).map((k) => {
          const l = lines[k] || nextLine(rv, k, 0, 0);
          const ch = changeOf(l, budget[k].amount);
          return `<tr data-cat="${esc(k)}"><td>${esc(k)}</td><td class="num">${money0(budget[k].amount)}</td>
            <td class="num"><input data-n="amount" type="number" step="50" value="${esc(l.amount)}" class="${l.typed ? "" : "pg-suggest"}"></td>
            <td><select data-n="change">${Object.entries(CHANGE).map(([v, t]) => `<option value="${v}" ${v === ch ? "selected" : ""}>${t}</option>`).join("")}</select></td>
            <td><input data-n="reason" value="${esc(l.reason)}" placeholder="${ch === "more" ? "We went over because…" : ch === "less" ? "We need less because…" : ch === "new" ? "Why we suggest it" : "Optional"}"></td></tr>`;
        }).join("")}</tbody>
        <tfoot><tr><td><strong>Total</strong></td><td class="num"><strong>${money0(sum((k) => budget[k].amount))}</strong></td><td class="num"><strong id="rvNextTotal">${money0(CATS.reduce((t, k) => t + Number((lines[k] || {}).amount || 0), 0))}</strong></td><td colspan="2" class="small muted">Plus materials. Our 2027 rates apply.</td></tr></tfoot>
      </table></div>
      <div class="btn-row pg-rv-acts"><select id="rvAddCat"><option value="">+ Add a category for next year…</option>${CATS.filter((k) => !shown.includes(k) && !(rv.data.next || {})[k]).map((k) => `<option>${esc(k)}</option>`).join("")}</select></div>

      <h2 class="pg-h">4. Program check-in</h2>
      <div class="grid2">
        <div class="field"><label for="ciWork">Is the program still working? What went well, what didn't</label><textarea id="ciWork" rows="3">${esc(ci.working || "")}</textarea></div>
        <div class="field"><label for="ciPrice">Pricing: does it still work for them?</label><textarea id="ciPrice" rows="3">${esc(ci.pricing || "")}</textarea></div>
        <div class="field"><label for="ciNext">What we recommend adding or changing</label><textarea id="ciNext" rows="3">${esc(ci.recommend || "")}</textarea></div>
        <div class="field"><label for="ciNote">Note to the client (opens the overview)</label><textarea id="ciNote" rows="3">${esc(ci.note || "")}</textarea></div>
      </div>
      <div class="btn-row pg-rv-acts">
        <button type="button" id="rvSave">Save</button>
        ${rv.status !== "ready" ? `<button type="button" class="secondary" data-status="ready">Mark ready to send</button>` : ""}
        ${rv.status !== "sent" ? `<button type="button" class="secondary" data-status="sent">Mark sent</button>` : `<button type="button" class="secondary" data-status="draft">Back to draft</button>`}
        <span class="small muted" id="rvState">${rv.updated_by_name ? `Last saved by ${esc(rv.updated_by_name)}` : "Not saved yet"}</span>
      </div>`;

    // Reading the screen back into the review
    const collect = () => {
      const next = {};
      $$("tr[data-cat]").forEach((tr) => {
        const k = tr.dataset.cat;
        const amt = $("[data-n=amount]", tr);
        next[k] = { amount: amt.value === "" ? null : Number(amt.value), change: $("[data-n=change]", tr).value, reason: $("[data-n=reason]", tr).value.trim() };
      });
      const outsideRows = $$(".pg-out-row").map((row) => ({ vendor: $("[data-o=vendor]", row).value.trim(), category: $("[data-o=category]", row).value, amount: $("[data-o=amount]", row).value === "" ? null : Number($("[data-o=amount]", row).value), note: $("[data-o=note]", row).value.trim() }));
      rv.data = { ...rv.data, next, outside: outsideRows, checkin: { working: $("#ciWork").value.trim(), pricing: $("#ciPrice").value.trim(), recommend: $("#ciNext").value.trim(), note: $("#ciNote").value.trim() } };
      return rv;
    };
    const save = async (msg) => {
      collect();
      try {
        await S.saveReview(rv, myName());
        rv.updated_by_name = myName();
        const i = state.reviews.findIndex((x) => x.id === rv.id);
        if (i >= 0) state.reviews[i] = rv; else state.reviews.push(rv);
        if (msg) toast(msg);
        return true;
      } catch (e) { fail(e); return false; }
    };
    const redraw = () => drawReview(c, py, rv, year);
    $$("[data-n=amount]").forEach((x) => (x.oninput = () => { x.classList.remove("pg-suggest"); const t = $$("[data-n=amount]").reduce((s, y) => s + Number(y.value || 0), 0); $("#rvNextTotal").textContent = money0(t); }));
    $("#rvSave").onclick = () => save("Saved.").then(redraw);
    $$("[data-status]").forEach((b) => (b.onclick = async () => { const was = rv.status; rv.status = b.dataset.status; if (rv.status === "sent") rv.sent_at = new Date().toISOString(); if (await save(rv.status === "sent" ? "Marked sent." : rv.status === "ready" ? "Ready to send." : "Back to draft.")) redraw(); else rv.status = was; }));
    $("#rvAddOut").onclick = () => { collect(); rv.data.outside = [...(rv.data.outside || []), { vendor: "", category: "Landscape services", amount: null, note: "" }]; redraw(); };
    $$("[data-odel]").forEach((b) => (b.onclick = () => { collect(); rv.data.outside.splice(Number(b.dataset.odel), 1); redraw(); }));
    $("#rvAddCat").onchange = (e) => { const k = e.target.value; if (!k) return; collect(); rv.data.next = { ...(rv.data.next || {}), [k]: { amount: 0, change: "new", reason: "" } }; redraw(); };
    $("#rvQb").onchange = async (e) => {
      const f = e.target.files[0]; if (!f) return;
      try {
        const lines = await readSalesDetail(f, c, py);
        if (!lines.length) { toast(`No ${c.name} lines between ${nice(py.start)} and ${nice(py.end)} in that file.`, true); return; }
        collect(); rv.data.qb = lines; await save(`${lines.length} QuickBooks lines brought in.`); redraw();
      } catch (err) { fail(err); }
    };
    if ($("#rvQbClear")) $("#rvQbClear").onclick = async () => { collect(); rv.data.qb = []; await save("Using the Time Tracker again."); redraw(); };
    $("#rvWord").onclick = async (e) => {
      const b = e.target; b.disabled = true; b.textContent = "Making the file…";
      try {
        collect();
        await loadScript("vendor/docx.umd.js");
        const blob = await window.ProgramDoc.annual({ client: c.name, py, budget, actual, outside, rv, cats: CATS.filter((k) => shown.includes(k) || (rv.data.next || {})[k]), changeOf, CHANGE });
        saveBlob(blob, `${c.name} - Annual Program Overview - ${py.next.replace(/ to /, "-").replace(/March |February /g, (m) => m.slice(0, 3) + " ")}.docx`);
      } catch (err) { fail(err); }
      b.disabled = false; b.textContent = "Download Word";
    };
  }

  // QuickBooks Sales by Customer Detail (Excel or CSV): the lines for this
  // client in the program year, each put in a budget category from its
  // product or service and description
  async function readSalesDetail(file, client, py) {
    let sheets;
    if (/\.csv$/i.test(file.name)) {
      const text = await file.text();
      sheets = [text.split(/\r?\n/).map((l) => (l.match(/("([^"]|"")*"|[^,]*)(,|$)/g) || []).map((x) => x.replace(/,$/, "").replace(/^"|"$/g, "").replace(/""/g, '"')))];
    } else {
      await loadScript("js/xlsx-lite.js");
      sheets = (await window.XlsxLite.read(await file.arrayBuffer())).map((s) => s.rows);
    }
    const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const want = norm(client.name).replace(/\b(residence|estate|hoa|the)\b/g, "").trim();
    const asDate = (v) => {
      if (v instanceof Date) return v.toISOString().slice(0, 10);
      const m = String(v || "").match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
      return m ? `${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}` : "";
    };
    const out = [];
    for (const rows of sheets) {
      const hi = rows.findIndex((r) => r.some((x) => /^date$/i.test(String(x).trim())) && r.some((x) => /^amount$/i.test(String(x).trim())));
      if (hi < 0) continue;
      const head = rows[hi].map((x) => String(x).trim().toLowerCase());
      const col = (re) => head.findIndex((h) => re.test(h));
      const cDate = col(/^date$/), cAmt = col(/^amount$/), cItem = col(/product|service|item/), cMemo = col(/memo|description/), cCust = col(/^customer|^name$/), cNum = col(/^num|^no\.?$/);
      let group = "";
      for (const r of rows.slice(hi + 1)) {
        const first = String(r[0] || "").trim();
        if (first && !asDate(r[cDate]) && !/^total/i.test(first)) group = first;
        const date = asDate(r[cDate]);
        if (!date || date < py.start || date > py.end) continue;
        const cust = cCust >= 0 && r[cCust] ? String(r[cCust]) : group;
        if (!norm(cust).includes(want) && !want.includes(norm(cust).split(" ")[0] || "-")) continue;
        const amount = Number(String(r[cAmt]).replace(/[$,]/g, "")) || 0;
        if (!amount) continue;
        const item = cItem >= 0 ? String(r[cItem] || "") : "", memo = cMemo >= 0 ? String(r[cMemo] || "") : "";
        out.push({ date, num: cNum >= 0 ? String(r[cNum] || "") : "", item, memo, amount, category: H.categoryFor(`${item} ${memo}`) });
      }
    }
    return out;
  }

  const loaded = {};
  function loadScript(src) {
    if (!loaded[src]) loaded[src] = new Promise((res, rej) => { const s = document.createElement("script"); s.src = src; s.onload = res; s.onerror = () => rej(new Error("Couldn't load " + src)); document.head.appendChild(s); });
    return loaded[src];
  }
  function saveBlob(blob, name) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = name.replace(/[\\/:*?"<>|]+/g, "");
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }

  start();
})();
