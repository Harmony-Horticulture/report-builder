// =====================================================================
// Client programs (admins): what each client gets from us, all year.
//   #due            Who's due where: overdue, this week, next week
//   #clients        Every client with services and their monthly budget
//   #client=ID      One client's services: add, change, stop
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
        const [clients, people, services, visits] = await Promise.all([
          sb.from("clients").select("id, name, active").order("name").then(ok),
          sb.from("profiles").select("id, full_name, email, role, active").then(ok),
          sb.from("client_services").select("*").order("name").then(ok),
          sb.from("time_entries").select("client_id, user_id, entry_date").gte("entry_date", since).then(ok),
        ]);
        return { clients, people, services, visits };
      },
      async save(s, by) { ok(await sb.from("client_services").upsert({ ...toRow(s), updated_at: new Date().toISOString(), updated_by_name: by })); },
      async remove(id) { ok(await sb.from("client_services").delete().eq("id", id)); },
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
    const visits = [
      { client_id: 1, user_id: "u3", entry_date: day(12) }, { client_id: 1, user_id: "u1", entry_date: day(20) }, { client_id: 1, user_id: "u3", entry_date: day(70) },
      { client_id: 2, user_id: "u3", entry_date: day(5) }, { client_id: 3, user_id: "u2", entry_date: day(9) }, { client_id: 4, user_id: "u1", entry_date: day(33) },
    ];
    const save = () => { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { /* private mode */ } };
    return {
      async me() { return { id: "u1", full_name: "Kasey Demo", role: "admin", active: true }; },
      async signIn() {}, async signOut() { localStorage.removeItem(KEY); },
      async load() { return { clients, people, services: clone(db.services), visits }; },
      async save(s) { const i = db.services.findIndex((x) => x.id === s.id); if (i >= 0) db.services[i] = clone(s); else db.services.push(clone(s)); save(); },
      async remove(id) { db.services = db.services.filter((x) => x.id !== id); save(); },
    };
  }

  const S = DEMO ? demoStore() : liveStore();
  const state = { me: null, clients: [], people: [], services: [], visits: [], who: sessionStorage.getItem("hh-programs-who") || "" };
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
      <a class="nav-link" href="leads.html${q}">Leads</a>
      <a class="nav-link" href="flowers.html${q}">Flower and garden planner</a>
      <a class="nav-link" href="index.html${q}">Reports</a>
      <a class="nav-link" href="sops.html${q}">SOPs</a>
      <a class="nav-link" href="${esc(TT)}">Time Tracker</a>`;
    $("#bottomNav").innerHTML = `<a class="nav-link" href="dashboard.html${q}">Dashboard</a><a class="nav-link" data-page="due" href="programs.html${q}#due">Who's due</a><a class="nav-link" data-page="clients" href="programs.html${q}#clients">Clients</a><a class="nav-link" href="index.html${q}">Reports</a><a class="nav-link" href="home.html${q}">All apps</a>`;
    const out = async () => { await S.signOut(); location.reload(); };
    $("#signOutBtn").onclick = out;
    $("#signOutBtnMobile").onclick = out;
    route();
  }
  window.addEventListener("hashchange", () => route());

  function route() {
    window.scrollTo(0, 0);
    const h = location.hash;
    const page = /^#client=/.test(h) ? "clients" : h === "#clients" ? "clients" : "due";
    $$("[data-page]").forEach((a) => a.classList.toggle("active", a.dataset.page === page));
    const m = h.match(/^#client=([\w-]+)/);
    if (m) return renderClient(m[1]);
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
    $("#view").innerHTML = `
      <p class="small"><a href="#clients">‹ All clients</a></p>
      <div class="page-head"><div><p class="eyebrow">Client program</p><h1>${esc(c.name)}</h1></div>
        <div class="btn-row"><button type="button" id="addSvc">+ Add a service</button></div></div>
      ${list.length ? `<div class="pg-cards">${list.map((s) => svcCard(s)).join("")}</div>` : `<div class="card pg-empty"><p>No services yet. Tap <b>+ Add a service</b> for each thing we do here on a schedule: site visits, flower maintenance, EZ-FLO refills, tree pruning, holiday lights.</p></div>`}
      ${list.length ? `<h2 class="pg-h">The year at our rates <span class="muted small">${money0(year.reduce((a, b) => a + b, 0))} · ${hrs(hoursYear.reduce((a, b) => a + b, 0))}, plus materials and vendor work</span></h2>
      <div class="pg-year">${year.map((v, i) => `<div class="pg-mo" title="${H.MONTHS[i]}: ${money0(v)}, ${hrs(hoursYear[i])}"><i style="--h:${(v / max) * 100}%"></i><b>${v ? "$" + Math.round(v / 100) / 10 + "k" : ""}</b><span>${H.MONTHS[i]}</span></div>`).join("")}</div>` : ""}`;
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

  start();
})();
