// =====================================================================
// Harmony Horticulture Report Builder: the screens
// Story numbers (RC-xx) refer to the Report tab of the user stories.
// =====================================================================
(function () {
  const S = window.Store;
  const R = window.Report;
  const X = window.Exports;
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const esc = R.esc;
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));

  const state = {
    me: null, clients: [], types: [], settings: { ai_polish_enabled: false, dictation_terms: [] },
    people: [], report: null, saveTimer: null, saving: null, dirty: false, filters: {},
    punchOpen: new Set(), punchHideDone: false, viewAs: "", owner: { client: null, approvers: [], approvals: [] },
  };
  const isAdmin = () => state.me && state.me.role === "admin";

  // --- little UI helpers -----------------------------------------------
  let toastTimer;
  function toast(msg, isError) {
    const t = $("#toast");
    t.textContent = msg;
    t.className = "toast" + (isError ? " error" : "");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.add("hidden"), isError ? 6000 : 3200);
  }
  const fail = (e) => { console.error(e); toast(S.friendlyError(e), true); };

  function modal(html, { wide } = {}) {
    const root = $("#modalRoot");
    root.innerHTML = `<div class="modal-back"><div class="modal ${wide ? "wide" : ""}" role="dialog" aria-modal="true">${html}</div></div>`;
    const m = $(".modal", root);
    const close = () => { root.innerHTML = ""; };
    $(".modal-back", root).addEventListener("click", (e) => { if (e.target.classList.contains("modal-back")) close(); });
    return { m, close };
  }
  function confirmBox(title, text, yes = "Yes", danger) {
    return new Promise((resolve) => {
      const { m, close } = modal(`<h2>${esc(title)}</h2><p>${esc(text)}</p>
        <div class="btn-row" style="justify-content:flex-end"><button class="secondary" data-no>Cancel</button><button class="${danger ? "danger" : ""}" data-yes>${esc(yes)}</button></div>`);
      $("[data-yes]", m).onclick = () => { close(); resolve(true); };
      $("[data-no]", m).onclick = () => { close(); resolve(false); };
    });
  }
  const statusBadge = (s) => `<span class="status ${esc(s)}">${{ draft: "Draft", review: "Review", sent: "Sent" }[s] || esc(s)}</span>`;
  const todayIso = () => S.isoDate(new Date());

  // =====================================================================
  // Sign in (RC-01, RC-02)
  // =====================================================================
  function showAuth(html) {
    $("#loading").classList.add("hidden");
    $("#appView").classList.add("hidden");
    $("#authView").classList.remove("hidden");
    $("#authContent").innerHTML = html;
    addPasswordPeek($("#authContent"));
  }
  // A Show button inside each password box: tap to see what was typed, tap again to hide
  function addPasswordPeek(root) {
    $$('input[type="password"]', root).forEach((inp) => {
      const wrap = document.createElement("div");
      wrap.className = "pw-wrap";
      inp.parentNode.insertBefore(wrap, inp);
      wrap.appendChild(inp);
      const b = document.createElement("button");
      b.type = "button"; b.className = "pw-eye"; b.textContent = "Show"; b.setAttribute("aria-label", "Show password");
      b.onclick = () => {
        const show = inp.type === "password";
        inp.type = show ? "text" : "password";
        b.textContent = show ? "Hide" : "Show";
        b.setAttribute("aria-label", show ? "Hide password" : "Show password");
      };
      wrap.appendChild(b);
    });
  }

  function renderSignIn(message) {
    if (S.mode === "demo") {
      const people = S.demoPeople();
      showAuth(`
        <h1>Welcome</h1>
        <p class="muted small" style="text-align:center">Demo mode. Pick someone to try the app as. Nothing here is saved online or emailed.</p>
        ${people.map((p) => `<button class="primary ${p.role === "admin" ? "" : "secondary"}" data-as="${esc(p.id)}" style="margin-bottom:8px">Sign in as ${esc(p.full_name)} · ${p.role}</button>`).join("")}
        <p class="hint" style="text-align:center">Robbie hasn't filled in a profile yet, so the first-time profile screen comes up.</p>
      `);
      $$("[data-as]").forEach((b) => (b.onclick = () => S.signInAs(b.dataset.as)));
      return;
    }
    showAuth(`
      <h1>Sign in</h1>
      ${message ? `<p class="small" style="color:var(--green);text-align:center">${esc(message)}</p>` : ""}
      <form id="signinForm" novalidate>
        <div class="field"><label for="siEmail">Email</label><input id="siEmail" type="email" autocomplete="username" required></div>
        <div class="field"><label for="siPass">Password</label><input id="siPass" type="password" autocomplete="current-password" required></div>
        <div id="siError" class="error-text"></div>
        <button class="primary" type="submit">Sign in</button>
      </form>
      <p class="small" style="text-align:center;margin-top:16px"><a href="#" id="forgotLink">Forgot your password?</a></p>
      <p class="hint" style="text-align:center">Same login as the Time Tracker. This app is invite-only: ask an admin for an invitation.</p>
    `);
    $("#signinForm").onsubmit = async (ev) => {
      ev.preventDefault();
      const email = $("#siEmail").value.trim(), pass = $("#siPass").value;
      if (!email || !pass) { $("#siError").textContent = "Enter your email and password."; return; }
      try { await S.signIn(email, pass); } catch (e) { $("#siError").textContent = S.friendlyError(e); }
    };
    $("#forgotLink").onclick = (e) => { e.preventDefault(); renderForgot($("#siEmail").value); };
  }

  function renderForgot(email) {
    showAuth(`
      <h1>Reset password</h1>
      <p class="small muted">We'll email you a link to choose a new password.</p>
      <div class="field"><label for="fpEmail">Email</label><input id="fpEmail" type="email" value="${esc(email || "")}"></div>
      <button class="primary" id="fpSend">Email me a reset link</button>
      <p class="small" style="text-align:center;margin-top:16px"><a href="#" id="backSignIn">Back to sign in</a></p>`);
    $("#fpSend").onclick = async () => {
      try { await S.sendPasswordReset($("#fpEmail").value); renderSignIn("Check your email for the reset link."); } catch (e) { fail(e); }
    };
    $("#backSignIn").onclick = (e) => { e.preventDefault(); renderSignIn(); };
  }

  function renderSetPassword() {
    showAuth(`
      <h1>Choose a password</h1>
      <p class="small muted" style="text-align:center">Pick a new password for your account (at least 8 characters). It works for both Reports and the Time Tracker.</p>
      <div class="field"><label for="np1">New password</label><input id="np1" type="password" autocomplete="new-password"></div>
      <div class="field"><label for="np2">Type it again</label><input id="np2" type="password" autocomplete="new-password"></div>
      <div id="npErr" class="error-text"></div>
      <button class="primary" id="npSave">Save password</button>
      <p class="small" style="text-align:center;margin-top:16px"><a href="#" id="npOut">Not you, or remembered it? Sign out</a></p>`);
    $("#npOut").onclick = async (e) => { e.preventDefault(); try { await S.signOut(); } catch (x) { /* already out */ } state.me = null; renderSignIn(); };
    $("#npSave").onclick = async () => {
      const a = $("#np1").value, b = $("#np2").value;
      if (a.length < 8) { $("#npErr").textContent = "Use at least 8 characters."; return; }
      if (a !== b) { $("#npErr").textContent = "The two passwords don't match."; return; }
      try { await S.setPassword(a); boot(); } catch (e) { $("#npErr").textContent = S.friendlyError(e); }
    };
  }

  // =====================================================================
  // Shell and navigation (prototype sidebar: Dashboard / New Report / Profile)
  // =====================================================================
  const NAV = [
    { route: "dashboard", label: "Dashboard" },
    { route: "new", label: "New Assessment" },
    { route: "profile", label: "Profile" },
    { route: "team", label: "Team", admin: true },
    { route: "clients", label: "Clients", admin: true },
    { route: "logins", label: "Client logins", admin: true },
    { route: "settings", label: "Settings", admin: true },
  ];
  function renderShell() {
    if (state.me.role === "marketing") { location.replace("photos.html"); return; }
    $("#loading").classList.add("hidden");
    $("#authView").classList.add("hidden");
    $("#appView").classList.remove("hidden");
    $("#whoName").textContent = state.me.full_name || state.me.email;
    $("#whoRole").textContent = { admin: "Admin", technician: "Technician", marketing: "Marketing" }[state.me.role] || "Consultant";
    $("#demoBanner").classList.toggle("hidden", S.mode !== "demo");
    const items = NAV.filter((n) => !n.admin || isAdmin());
    $("#sideNav").innerHTML = items.map((n, i) =>
      (n.admin && !items[i - 1].admin ? `<div class="nav-label">Admin</div>` : "") + `<button type="button" data-route="${n.route}">${n.label}</button>`).join("");
    // Link over to the Time Tracker, for every role
    const tt = esc((window.HH_CONFIG && window.HH_CONFIG.TIME_TRACKER_URL) || "https://harmony-horticulture.github.io/time-tracker/");
    // Leads page (admins; the database only shows others the leads assigned to them)
    // Everything else (dashboard, statement check, flower planner, people) is on the home page (All apps)
    const leadsLink = isAdmin() ? `<a class="nav-link" href="leads-app/">Leads</a>` : "";
    // SOP library, for every role
    const sopsLink = `<a class="nav-link" href="sops.html${S.mode === "demo" ? "?demo" : ""}">SOPs</a>`;
    $("#sideNav").innerHTML += `<div class="nav-label">Apps</div><a class="nav-link" href="home.html${S.mode === "demo" ? "?demo" : ""}">All apps</a><a class="nav-link" href="${tt}">Time Tracker</a>${sopsLink}${leadsLink}`;
    // Phone menu: the field tools first (the rest go under More)
    const btn = (n) => `<button type="button" data-route="${n.route}">${n.route === "new" ? "New" : n.label}</button>`;
    const first = items.filter((n) => ["dashboard", "new"].includes(n.route));
    const rest = items.filter((n) => !["dashboard", "new"].includes(n.route));
    $("#bottomNav").innerHTML = first.map(btn).join("") + `<a class="nav-link" href="${tt}">Time</a>` + sopsLink + rest.map(btn).join("") + (isAdmin() ? `<a class="nav-link" href="leads.html">Leads</a>` : "") + `<a class="nav-link" href="home.html${S.mode === "demo" ? "?demo" : ""}">All apps</a>`;
    $$("[data-route]").forEach((b) => (b.onclick = () => go(b.dataset.route)));
  }
  function setActive(route) {
    $$("[data-route]").forEach((b) => b.classList.toggle("active", b.dataset.route === route));
  }
  function go(route) {
    if (location.hash === "#/" + route) onRoute(); else location.hash = "#/" + route;
  }

  async function onRoute() {
    if (!state.me) return;
    await flushSave();
    const [route, id] = location.hash.replace(/^#\/?/, "").split("/");
    window.scrollTo(0, 0);
    // First sign-in: ask for name, title and credentials (RC-04)
    if (!state.me.full_name || !state.me.title) { setActive("profile"); return renderProfile(true); }
    try {
      if (route === "new") { setActive("new"); return await startEntry(); }
      if (route === "report" && id) { setActive("dashboard"); return await renderEditor(id, 1); }
      if (route === "next" && id) { setActive("dashboard"); return await renderEditor(id, 2); }
      if (route === "review" && id) { setActive("dashboard"); return await renderReview(id); }
      if (route === "profile") { setActive("profile"); return renderProfile(false); }
      if (route === "team" && isAdmin()) { setActive("team"); return await renderTeam(); }
      if (route === "clients" && isAdmin()) { setActive("clients"); return await renderClients(); }
      if (route === "logins" && isAdmin()) { setActive("logins"); return await renderClientLogins(); }
      if (route === "settings" && isAdmin()) { setActive("settings"); return await renderSettings(); }
      setActive("dashboard");
      return await renderDashboard();
    } catch (e) {
      // An old link to a deleted report: say so and open the dashboard instead
      if (e && e.missing) { toast(e.message, true); location.replace("#/dashboard"); return; }
      fail(e);
    }
  }
  window.addEventListener("hashchange", onRoute);

  // =====================================================================
  // Dashboard and report library (RC-03, RC-29)
  // =====================================================================
  async function renderDashboard() {
    const view = $("#view");
    view.innerHTML = `<p class="muted">Loading reports…</p>`;
    const reports = await S.listReports();
    const f = state.filters;
    const consultants = [...new Map(reports.map((r) => [r.user_id, (r.consultant && r.consultant.name) || "Unknown"])).entries()];
    const types = [...new Set(reports.map((r) => r.type_name))];
    view.innerHTML = `
      <div class="page-head">
        <div><p class="eyebrow">${isAdmin() ? "Everyone's reports" : "My reports"}</p><h1>Dashboard</h1></div>
        <button id="newBtn">+ New Assessment</button>
      </div>
      <div id="pushSlot"></div>
      <div class="card">
        <div class="filters">
          <div class="wide"><label for="fq">Search client or property</label><input id="fq" value="${esc(f.q || "")}" placeholder="Type a name"></div>
          <div><label for="fs">Status</label><select id="fs"><option value="">All</option>${["draft", "review", "sent"].map((s) => `<option value="${s}" ${f.status === s ? "selected" : ""}>${s[0].toUpperCase() + s.slice(1)}</option>`).join("")}</select></div>
          <div><label for="ft">Type</label><select id="ft"><option value="">All</option>${types.map((t) => `<option ${f.type === t ? "selected" : ""}>${esc(t)}</option>`).join("")}</select></div>
          ${isAdmin() ? `<div><label for="fc">Consultant</label><select id="fc"><option value="">All</option>${consultants.map(([id, n]) => `<option value="${esc(id)}" ${f.user === id ? "selected" : ""}>${esc(n)}</option>`).join("")}</select></div>` : ""}
          <div><label for="ff">From</label><input id="ff" type="date" value="${esc(f.from || "")}"></div>
          <div><label for="fto">To</label><input id="fto" type="date" value="${esc(f.to || "")}"></div>
        </div>
      </div>
      <div class="card"><div id="rlist" class="rlist"></div></div>`;
    $("#newBtn").onclick = () => go("new");
    if (window.HHPush) window.HHPush.offer(null, $("#pushSlot"), "afterbegin");
    const draw = () => {
      const q = (f.q || "").toLowerCase();
      const rows = reports.filter((r) =>
        (!q || `${r.client_name} ${r.property} ${r.community}`.toLowerCase().includes(q)) &&
        (!f.status || r.status === f.status) && (!f.type || r.type_name === f.type) &&
        (!f.user || r.user_id === f.user) && (!f.from || r.report_date >= f.from) && (!f.to || r.report_date <= f.to));
      $("#rlist").innerHTML = rows.length
        ? rows.map((r) => `
          <div class="row" data-open="${esc(r.id)}" data-status="${esc(r.status)}" tabindex="0">
            <div>
              <div class="t">${esc(r.property || r.client_name || "No client yet")}</div>
              <div class="m">${esc(r.type_name)} · ${esc(R.niceDate(r.report_date))}${isAdmin() ? ` · ${esc((r.consultant && r.consultant.name) || "")}` : ""}${r.version > 1 ? ` · version ${r.version}` : ""}${r.status === "sent" && r.sent_to ? ` · sent to ${esc(r.sent_to)}` : ""}</div>
            </div>
            <div>${statusBadge(r.status)}</div>
          </div>`).join("")
        : `<p class="muted">${reports.length ? "No reports match these filters." : "No reports yet. Tap New Assessment to start one."}</p>`;
      $$("[data-open]").forEach((el) => {
        const open = () => go((el.dataset.status === "draft" ? "report/" : "review/") + el.dataset.open);
        el.onclick = open;
        el.onkeydown = (e) => { if (e.key === "Enter") open(); };
      });
    };
    const bind = (id, key) => { const el = $(id); if (el) el.oninput = el.onchange = () => { f[key] = el.value; draw(); }; };
    bind("#fq", "q"); bind("#fs", "status"); bind("#ft", "type"); bind("#fc", "user"); bind("#ff", "from"); bind("#fto", "to");
    draw();
  }

  // =====================================================================
  // New report: pick a type first (RC-05)
  // =====================================================================
  const consultantOf = (p) => ({ name: p.full_name, title: p.title || "", credentials: p.credentials || "", email: p.email, phone: p.phone || "" });

  function emptyContent(sections) {
    const c = {};
    for (const s of sections) c[s.key] = s.kind === "notes" ? { text: "" } : { items: [] };
    return c;
  }

  // Site visit: opening a new report is the arrival time on the property
  const nowHHMM = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
  const newVisit = () => ({ date: todayIso(), start: nowHHMM(), end: "", show: true });

  async function startReport(typeId) {
    const t = state.types.find((x) => x.id === typeId);
    try {
      const sections = JSON.parse(JSON.stringify(t.sections));
      const r = await S.createReport({
        type_id: t.id, type_name: t.name, sections, client_id: null, client_name: "", property: "", community: "",
        contact_name: "", contact_email: "", report_date: todayIso(), consultant: consultantOf(state.me),
        content: { ...emptyContent(sections), _visit: newVisit() }, status: "draft", version: 1,
      });
      location.hash = "#/report/" + r.id;
    } catch (e) { fail(e); }
  }

  // One entry page for every report: fill it in once, then pick the layout
  // (report type) on Review, and a layout for each person who gets it.
  let starting = false;
  async function startEntry() {
    if (starting) return;
    starting = true;
    try {
      const t = state.types.filter((x) => x.active !== false)[0] || state.types[0];
      const sections = JSON.parse(JSON.stringify(R.ENTRY_SECTIONS));
      const r = await S.createReport({
        type_id: t ? t.id : null, type_name: t ? t.name : "Property Report", sections, client_id: null, client_name: "", property: "", community: "",
        contact_name: "", contact_email: "", report_date: todayIso(), consultant: consultantOf(state.me),
        content: { ...emptyContent(sections), _entry: { v: 1 }, _visit: newVisit() }, status: "draft", version: 1,
      });
      // Replace, so Back doesn't start another one
      location.replace("#/report/" + r.id);
    } catch (e) { fail(e); } finally { starting = false; }
  }
  // Every kind of report, plus the built-in Executive Summary
  const layoutTypes = (r) => [...state.types.filter((t) => t.active !== false || (r && t.id === r.type_id)), R.EXEC_TYPE];
  const layoutType = (r, id) => R.findLayout(state.types, r, id) || R.findLayout(state.types, r);
  const curLayout = (r) => (layoutType(r) || {}).id || r.type_id;
  // Pick the kind of report the client gets
  function setLayout(r, t) {
    if (t.id === R.EXEC_TYPE.id) r.content._layout = t.id;
    else { delete r.content._layout; r.type_id = t.id; }
    r.type_name = t.name;
  }
  // The report as it will look in a layout ("" = the report's own)
  const laidOut = (r, layoutId) => R.applyLayout(r, layoutType(r, layoutId));
  // What one person on "Who gets this report" receives
  const copyFor = (r, rec) => { const base = laidOut(r, rec.layout); return rec.gets === "mine" ? R.forRecipient(base, rec) : base; };
  // "as a Punch List", "as an Executive Summary"
  const aAn = (name) => `as ${/^[aeiou]/i.test(String(name || "")) ? "an" : "a"} ${name}`;
  const ownLayout = (r, rec) => !rec.layout || rec.layout === curLayout(r);

  // =====================================================================
  // Editor (RC-09 to RC-17)
  // =====================================================================
  const hasAnyContent = (r) => (r.sections || []).some((s) => R.sectionHasContent(s, r.content[s.key]));

  function scheduleSave() {
    state.dirty = true;
    const el = $("#savedState");
    if (el) { el.textContent = "Saving…"; el.classList.add("saving"); }
    clearTimeout(state.saveTimer);
    state.saveTimer = setTimeout(() => flushSave(), 1200);
  }
  async function flushSave() {
    clearTimeout(state.saveTimer);
    if (state.saving) await state.saving;
    if (!state.dirty || !state.report) return;
    state.dirty = false;
    const r = state.report;
    state.saving = (async () => {
      try {
        await S.saveReport(r);
        const el = $("#savedState");
        if (el) { el.textContent = "Saved"; el.classList.remove("saving"); }
      } catch (e) {
        state.dirty = true;
        const el = $("#savedState");
        if (el) el.textContent = "Not saved yet";
        fail(e);
      }
    })();
    await state.saving;
    state.saving = null;
  }
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flushSave(); });
  window.addEventListener("pagehide", () => flushSave());

  // Field paths: "head:property", "sec:overview:text", "item:observations:<id>:recommendation"
  function getPath(r, path) {
    const p = path.split(":");
    if (p[0] === "head") return r[p[1]] || "";
    if (p[0] === "sec") return (r.content[p[1]] || {}).text || "";
    if (p[0] === "secf") return (r.content[p[1]] || {})[p[2]] || "";
    if (p[0] === "item") { const it = ((r.content[p[1]] || {}).items || []).find((i) => i.id === p[2]); return it ? it[p[3]] || "" : ""; }
    return "";
  }
  function setPath(r, path, value) {
    const p = path.split(":");
    if (p[0] === "head") r[p[1]] = value;
    if (p[0] === "sec") { r.content[p[1]] = r.content[p[1]] || {}; r.content[p[1]].text = value; }
    if (p[0] === "secf") { r.content[p[1]] = r.content[p[1]] || {}; r.content[p[1]][p[2]] = value; }
    if (p[0] === "item") { const it = r.content[p[1]].items.find((i) => i.id === p[2]); if (it) it[p[3]] = value; }
  }

  const fmtBar = (path) => `<div class="fmt-bar"><button type="button" data-fmt="bold" data-for="${esc(path)}"><b>B</b> Bold</button><button type="button" data-fmt="bullet" data-for="${esc(path)}">• Bullet</button></div>`;
  function textArea(path, value, { placeholder = "", rows = 4, fmt = true, label } = {}) {
    const id = "f_" + path.replace(/[^a-z0-9]/gi, "_");
    return `<div class="field">${label ? `<label for="${id}">${esc(label)}</label>` : ""}${fmt ? fmtBar(path) : ""}
      <div class="with-mic"><textarea id="${id}" data-path="${esc(path)}" rows="${rows}" placeholder="${esc(placeholder)}">${esc(value || "")}</textarea>
      <button type="button" class="mic" data-mic="${esc(path)}" title="Dictate" aria-label="Dictate">🎤</button></div></div>`;
  }

  async function renderEditor(id, step) {
    const r = await S.getReport(id);
    state.report = r;
    state.step = R.isEntry(r) ? step || 1 : 1;
    if (r.status === "sent") return renderReview(id);
    r.content = r.content || {};
    for (const s of r.sections) if (!r.content[s.key]) r.content[s.key] = s.kind === "notes" ? { text: "" } : { items: [] };
    state.owner = { client: null, approvers: [], approvals: [] };
    const changed = await loadOwner(r).catch(() => false);
    await drawEditor();
    if (changed) scheduleSave();
  }

  async function drawEditor() {
    const r = state.report;
    const view = $("#view");
    const canChangeType = !hasAnyContent(r);
    const client = state.clients.find((c) => c.id === r.client_id);
    const props = client ? client.properties || [] : [];
    // Photo URLs for thumbnails
    const urls = {};
    for (const ph of R.allPhotos(r)) urls[ph.id] = await S.photoUrl(ph);

    const entry = R.isEntry(r);
    const step = entry ? state.step || 1 : 1;
    const itemsSec = r.sections.find((s) => s.kind === "punchlist");
    const noteSecs = r.sections.filter((s) => s.kind === "notes");
    const summarySec = noteSecs[0], followSec = noteSecs.length > 1 ? noteSecs[noteSecs.length - 1] : null;
    const steps = entry ? `<div class="steps" role="tablist" aria-label="Assessment steps">
        <button type="button" class="step ${step === 1 ? "on" : ""}" data-step="1" aria-selected="${step === 1}"><b>1</b> Observations</button>
        <button type="button" class="step ${step === 2 ? "on" : ""}" data-step="2" aria-selected="${step === 2}"><b>2</b> Who gets what</button></div>` : "";

    const detailsCard = `
      <div class="card">
        <h2>${entry ? "Assessment details" : "Report details"}</h2>
        ${entry ? `<p class="hint" style="margin-top:-4px">Record everything you see here. On the next step you choose who gets a report, which kind, and what's in it. Each person only gets the items assigned to them.</p>` : ""}
        ${canChangeType && !entry ? `<div class="field"><label for="typeSel">Report type</label><select id="typeSel">${state.types.filter((t) => t.active !== false || t.id === r.type_id).map((t) => `<option value="${esc(t.id)}" ${t.id === r.type_id ? "selected" : ""}>${esc(t.name)}</option>`).join("")}</select><div class="hint">You can switch types until you add notes, photos or priorities.</div></div>` : ""}
        <div class="field">
          <label for="clientSearch">Client / property <span class="req">*</span></label>
          ${client ? `<div class="chosen"><span>${esc(client.name)}</span><button type="button" class="ghost small" id="clearClient">Change</button></div>`
            : `<input id="clientSearch" autocomplete="off" placeholder="Type 2 or more letters of the client name"><div id="clientResults"></div>`}
        </div>
        <div class="grid2">
          <div class="field"><label for="hProperty">Property</label>
            ${props.length > 1 ? `<select id="hProperty" data-path="head:property">${props.map((p) => `<option ${p === r.property ? "selected" : ""}>${esc(p)}</option>`).join("")}</select>`
              : `<input id="hProperty" data-path="head:property" value="${esc(r.property)}">`}</div>
          <div class="field"><label for="hCommunity">HOA or community (optional)</label><input id="hCommunity" data-path="head:community" value="${esc(r.community)}"></div>
          <div class="field"><label for="hContact">Contact person</label><input id="hContact" data-path="head:contact_name" value="${esc(r.contact_name)}" placeholder="Used to greet them in the email"></div>
          <div class="field"><label for="hEmail">Contact email</label><input id="hEmail" type="email" multiple data-path="head:contact_email" placeholder="One or more, with commas between" value="${esc(r.contact_email)}"></div>
          <div class="field"><label>Consultant</label><input value="${esc(r.consultant.name)}" disabled></div>
          <div class="field"><label for="hDate">Date</label><input id="hDate" type="date" data-path="head:report_date" value="${esc(r.report_date)}"></div>
        </div>
      </div>`;

    let body;
    if (!entry) {
      body = `${detailsCard}${visitCard(r)}${recipientsCard(r)}
        ${r.sections.map((s) => sectionEditor(s, r.content[s.key], urls)).join("")}
        <div class="btn-row" style="justify-content:flex-end"><button id="previewBtn2" type="button">Preview report</button></div>`;
    } else if (step === 1) {
      // Step 1: the assessment itself. Who gets it comes later.
      body = `${detailsCard}${visitCard(r)}
        ${itemsSec ? sectionEditor({ ...itemsSec, title: "Observations", help: "Add as many observations as you need: one for each thing you saw or that needs doing (tap + Add another observation). Each observation holds up to 6 photos with one note: tap it to open it, then add photos. Set the priority, who it's assigned to, and a month under Plan for if it's for later." }, r.content[itemsSec.key], urls) : ""}
        <div class="btn-row step-nav"><span class="small muted">${esc(R.punchCounts((r.content[itemsSec && itemsSec.key] || {}).items || []))}</span>
          <button id="nextStep" type="button">Next: who gets what →</button></div>`;
    } else {
      // Step 2: what to do with it. Kind of report, summary, what's in it, who gets it.
      const cur = curLayout(r);
      const inc = r.content._include || {};
      body = `
        <div class="card">
          <h2>Kind of report for the client</h2>
          <p class="sec-help">This is what ${esc(r.contact_name || r.client_name || "the client")} gets. Everyone below can get a different kind, with only their own items. The <b>Executive Summary</b> is a short overview for an owner or property manager: each person's list, decisions waiting and what's coming up, with photos behind a link.</p>
          <div class="seg layout-seg">${layoutTypes(r).map((t) => `<button type="button" class="small ${t.id === cur ? "" : "secondary"}" data-layout2="${esc(t.id)}" aria-pressed="${t.id === cur}">${esc(t.name)}</button>`).join("")}</div>
        </div>
        ${summarySec ? `<div class="card sec-card" id="sec_${esc(summarySec.key)}"><h2>Visit summary</h2>
          <p class="sec-help">The overall picture, written from your observations. Tap <b>Write it for me</b> for a draft, then change anything.</p>
          <div class="btn-row" style="margin-bottom:8px"><button type="button" class="secondary small" id="draftSummary">✨ Write it for me</button></div>
          ${textArea(`sec:${summarySec.key}:text`, r.content[summarySec.key].text, { placeholder: "A few sentences about the visit", rows: 6 })}</div>` : ""}
        <div class="card"><h2>What to include</h2>
          <p class="sec-help">Next steps are written for you from the items, so there's nothing to type twice. Turn off anything this client doesn't need.</p>
          <div class="include-list">${R.INCLUDE.map((x) => `<label class="check include-row"><input type="checkbox" data-include="${esc(x.key)}" ${inc[x.key] !== false ? "checked" : ""}><span><b>${esc(x.label)}</b><span class="small muted">${esc(x.help)}</span></span></label>`).join("")}</div>
        </div>
        ${recipientsCard(r)}
        ${followSec ? `<div class="card sec-card" id="sec_${esc(followSec.key)}"><h2>Anything else</h2><p class="sec-help">Optional: a note at the end (next visit, open questions).</p>
          ${textArea(`sec:${followSec.key}:text`, r.content[followSec.key].text, { placeholder: "Optional", rows: 3 })}</div>` : ""}
        <div class="btn-row step-nav"><button type="button" class="secondary" id="backStep">← Back to observations</button>
          <button id="previewBtn2" type="button">Preview and send</button></div>`;
    }

    view.innerHTML = `
      <div class="toolbar">
        <div><span class="eyebrow">${entry ? "Assessment" : esc(r.type_name)}</span> ${statusBadge(r.status)} <span id="savedState" class="saved-state">Saved</span></div>
        <div class="btn-row">
          ${S.mode === "demo" || isAdmin() ? `<button class="secondary small" id="sampleBtn" type="button">Fill with sample data</button>` : ""}
          <button class="secondary small" id="delBtn" type="button">Delete draft</button>
          <button id="previewBtn" type="button">Preview</button>
        </div>
      </div>
      ${steps}
      ${r.version > 1 ? `<div class="notice">This is version ${r.version}. It needs to be sent again once it's ready.</div>` : ""}
      ${body}
      <datalist id="assigneeNames">${assigneeOptions(r).map((n) => `<option value="${esc(n)}">`).join("")}</datalist>`;

    bindEditor();
  }

  // =====================================================================
  // Site visit: arrival and departure times for the inspection, rounded to
  // the nearest quarter hour, and logged as ONE time entry in the Time Tracker
  // =====================================================================
  const visitOf = (r) => r.content._visit || null;
  function visitCard(r) {
    const v = visitOf(r);
    const info = R.visitInfo(r);
    if (!v || !info) {
      return `<div class="card visit-card"><h2>Site visit</h2>
        <p class="sec-help">Record when you got to the property and when you left. It becomes one time entry in the Time Tracker.</p>
        <button type="button" id="visitStart">I'm at the property now</button></div>`;
    }
    const logged = v.entry_id;
    return `<div class="card visit-card"><h2>Site visit</h2>
      <div class="visit-grid">
        <div class="field"><label for="vStart">Arrived</label><input id="vStart" type="time" step="60" value="${esc(v.start || "")}" ${logged ? "disabled" : ""}><div class="hint">Counts as ${esc(info.startText)}</div></div>
        <div class="field"><label for="vEnd">Left</label>${v.end
          ? `<input id="vEnd" type="time" step="60" value="${esc(v.end)}" ${logged ? "disabled" : ""}><div class="hint">Counts as ${esc(info.endText)}</div>`
          : `<button type="button" id="visitLeave" class="leave-btn">I'm leaving the property</button><div class="hint">Tap as you leave</div>`}</div>
        <div class="field"><label>Time on site</label><div class="visit-total">${info.hours == null ? "Still on site" : `${esc(R.fmtHours(info.hours))} h`}</div><div class="hint">Rounded to the nearest quarter hour</div></div>
      </div>
      <label class="check"><input type="checkbox" id="vShow" ${v.show !== false ? "checked" : ""}> Show the arrival and departure times on the report</label>
      <div class="btn-row" style="margin-top:10px">
        ${logged ? `<span class="small"><b>✓ Logged in the Time Tracker</b> (${esc(R.fmtHours(v.entry_hours || info.hours || 0))} h). To change it, edit the entry there.</span>`
          : info.hours != null ? `<button type="button" id="visitLog">Log this visit in the Time Tracker</button>` : ""}
        ${!logged ? `<button type="button" class="ghost small" id="visitClear">Clear times</button>` : ""}
      </div></div>`;
  }

  // Services for the time entry: the person's own first, a Site Inspection one picked for them
  async function visitServices() {
    if (!state.services) state.services = await S.listServices();
    const me = state.me;
    const names = [me.full_name, me.qb_name].filter(Boolean).map((n) => n.toLowerCase().trim());
    const first = (n) => n.split(/\s+/)[0];
    const isMine = (sv) => { const f = String(sv.for_person || "").toLowerCase().trim(); return f && names.some((n) => n === f || first(n) === first(f)); };
    const mine = state.services.filter(isMine), everyone = state.services.filter((sv) => !sv.for_person);
    const pick = mine.find((sv) => /site inspection/i.test(sv.name)) || everyone.find((sv) => /site (visit|inspection)/i.test(sv.name)) || (mine.length === 1 ? mine[0] : null);
    return { mine, everyone, pick };
  }

  async function logVisit() {
    const r = state.report;
    const v = visitOf(r), info = R.visitInfo(r);
    if (!r.client_id) { toast("Pick the client first, then log the visit.", true); return; }
    if (!info || info.hours == null) return;
    let sv;
    try { sv = await visitServices(); } catch (e) { return fail(e); }
    const opt = (x) => `<option value="${x.id}" ${sv.pick && sv.pick.id === x.id ? "selected" : ""}>${esc(x.name)}${x.billable ? "" : " (non-billable)"}</option>`;
    const desc = `${r.type_name}${r.property ? ` · ${r.property}` : ""}`.slice(0, 500);
    const { m, close } = modal(`<h2>Log this visit</h2>
      <p class="small muted">One time entry for the visit, in the Time Tracker under your name.</p>
      <table class="mini-table"><tbody>
        <tr><th>Client</th><td>${esc(r.client_name)}${r.property && r.property !== r.client_name ? ` · ${esc(r.property)}` : ""}</td></tr>
        <tr><th>Date</th><td>${esc(R.niceDate(info.date))}</td></tr>
        <tr><th>On site</th><td>${esc(info.text)}</td></tr></tbody></table>
      <div class="field"><label for="lvService">Service <span class="req">*</span></label>
        <select id="lvService"><option value="">Choose…</option>${sv.mine.length ? `<optgroup label="Yours">${sv.mine.map(opt).join("")}</optgroup><optgroup label="Everyone">${sv.everyone.map(opt).join("")}</optgroup>` : sv.everyone.map(opt).join("")}</select></div>
      <div class="field"><label for="lvDesc">Description <span class="req">*</span></label><textarea id="lvDesc" maxlength="500" rows="3">${esc(desc)}</textarea></div>
      <div id="lvErr" class="error-text"></div>
      <div class="btn-row" style="justify-content:flex-end"><button class="secondary" data-cancel>Not now</button><button data-save>Log ${esc(R.fmtHours(info.hours))} hours</button></div>`);
    $("[data-cancel]", m).onclick = close;
    $("[data-save]", m).onclick = async (ev) => {
      const service = $("#lvService", m).value, description = $("#lvDesc", m).value.trim();
      if (!service) { $("#lvErr", m).textContent = "Pick the service."; return; }
      if (!description) { $("#lvErr", m).textContent = "Add a short description."; return; }
      ev.currentTarget.disabled = true;
      try {
        const id = await S.saveVisitEntry({ client_id: r.client_id, property: r.property || "", entry_date: info.date, hours: info.hours,
          service_type_id: service, description, site_minimum_amount: "", origination: false });
        v.entry_id = id; v.entry_hours = info.hours;
        scheduleSave(); await flushSave();
        close(); await redraw();
        toast(`Logged ${R.fmtHours(info.hours)} hours in the Time Tracker.`);
      } catch (e) { ev.currentTarget.disabled = false; $("#lvErr", m).textContent = S.friendlyError(e); }
    };
  }

  function bindVisit() {
    const r = state.report;
    const on = (sel, fn) => { const el = $(sel); if (el) el.onclick = fn; };
    on("#visitStart", async () => { r.content._visit = newVisit(); scheduleSave(); await redraw(); toast("Arrival time saved."); });
    on("#visitLeave", async () => {
      visitOf(r).end = nowHHMM(); scheduleSave(); await redraw();
      const info = R.visitInfo(r);
      toast(`Departure saved: ${info.text}.`);
      logVisit();
    });
    on("#visitLog", () => logVisit());
    on("#visitClear", async () => {
      if (!(await confirmBox("Clear the visit times?", "The arrival and departure times are removed from this report.", "Clear"))) return;
      delete r.content._visit; scheduleSave(); await redraw();
    });
    const t = (sel, key) => { const el = $(sel); if (el) el.onchange = async () => { visitOf(r)[key] = el.value; scheduleSave(); await redraw(); }; };
    t("#vStart", "start"); t("#vEnd", "end");
    const sh = $("#vShow");
    if (sh) sh.onchange = () => { visitOf(r).show = sh.checked; scheduleSave(); };
  }

  // =====================================================================
  // Recipients: besides the client, who else gets this report. Each gets
  // the whole report, or only the items assigned to them (team members
  // like Stephanie, the landscaper)
  // =====================================================================
  const recipientsOf = (r) => r.content._recipients || (r.content._recipients = []);
  const recId = () => (crypto.randomUUID ? crypto.randomUUID() : uid());
  const teamNames = () => state.people.filter((p) => p.active !== false && p.full_name).map((p) => p.full_name);
  function assigneeOptions(r) {
    const used = [];
    for (const s of r.sections) if (R.ASSIGNABLE.includes(s.kind)) for (const it of (r.content[s.key].items || [])) used.push(...R.assignees(it.assigned));
    const recs = (r.content._recipients || []).map((x) => x.name);
    const seen = new Set(), out = [];
    for (const n of [...teamNames(), ...recs, ...used, "Landscaper"]) { const k = String(n || "").trim(); if (k && !seen.has(k.toLowerCase())) { seen.add(k.toLowerCase()); out.push(k); } }
    return out;
  }
  // Assigned-to names on this report that nobody receives yet
  function unsentAssignees(r) {
    const recs = recipientsOf(r).filter((x) => x.gets === "mine");
    const names = new Set();
    for (const s of r.sections) if (R.ASSIGNABLE.includes(s.kind)) for (const it of (r.content[s.key].items || [])) {
      for (const a of R.assignees(it.assigned)) if (!recs.some((x) => R.assignedTo({ assigned: a }, x.name))) names.add(a);
    }
    return [...names];
  }
  function recipientsCard(r) {
    const recs = recipientsOf(r);
    const missing = unsentAssignees(r);
    return `<div class="card"><h2>Who gets this report</h2>
      <p class="sec-help">The client (contact email above) gets the whole report. Add anyone else here: they can get the whole report, or only the items assigned to them${R.isEntry(r) ? ", and each person can get a different kind of report (for example a Punch List of just their items)" : ""}. Add an email, a mobile number to text it, or both. To send the same copy to several people (for example a husband and wife, or a whole office), put all their emails in one Email box with commas between them.</p>
      ${recs.map((x) => {
        const n = x.gets === "mine" ? R.itemsFor(r, x.name).length : null;
        return `<div class="rec-row ${R.isEntry(r) ? "has-layout" : ""}" data-rec="${esc(x.id)}">
          <div class="field"><label>Name</label><input data-recf="name" value="${esc(x.name || "")}" list="assigneeNames" placeholder="e.g. Stephanie Lara" autocomplete="off"></div>
          <div class="field"><label>Email <span class="muted small" style="font-weight:400">(one or more)</span></label><input data-recf="email" type="email" multiple value="${esc(x.email || "")}" placeholder="name@example.com, another@example.com"></div>
          <div class="field"><label>Mobile <span class="muted small" style="font-weight:400">(to text it)</span></label><input data-recf="phone" type="tel" inputmode="tel" value="${esc(x.phone || "")}" placeholder="480-555-0123" autocomplete="off"></div>
          <div class="field"><label>Gets</label><select data-recf="gets">
            <option value="mine" ${x.gets === "mine" ? "selected" : ""}>Only their items</option>
            <option value="all" ${x.gets !== "mine" ? "selected" : ""}>The whole report</option></select>
            <div class="hint">${n == null ? "Same as the client" : `${n} item${n === 1 ? "" : "s"} assigned to ${esc(String(x.name || "them").split(" ")[0] || "them")}`}</div></div>
          ${R.isEntry(r) ? `<div class="field"><label>As a</label><select data-recf="layout">
            <option value="">Same as the client's</option>
            ${layoutTypes(r).map((t) => `<option value="${esc(t.id)}" ${x.layout === t.id ? "selected" : ""}>${esc(t.name)}</option>`).join("")}</select></div>` : ""}
          <button type="button" class="ghost small rec-del" data-recdel="${esc(x.id)}" aria-label="Remove">✕</button>
        </div>`;
      }).join("")}
      <div class="btn-row"><button type="button" class="secondary small" id="recAdd">+ Add a recipient</button>
        ${missing.map((nm) => `<button type="button" class="ghost small" data-recquick="${esc(nm)}">+ ${esc(nm)} (their items)</button>`).join("")}</div>
    </div>`;
  }
  function personByName(name) {
    const n = String(name || "").trim().toLowerCase();
    if (!n) return null;
    return state.people.find((p) => String(p.full_name || "").toLowerCase() === n) ||
      state.people.find((p) => !n.includes(" ") && String(p.full_name || "").toLowerCase().split(" ")[0] === n) || null;
  }
  function bindRecipients() {
    const r = state.report;
    const recs = recipientsOf(r);
    const add = async (name) => {
      const p = personByName(name);
      recs.push({ id: recId(), name: p ? p.full_name : name || "", email: p ? p.email || "" : "", gets: "mine" });
      scheduleSave(); await redraw();
      if (!name) { const rows = $$(".rec-row input[data-recf=name]"); if (rows.length) rows[rows.length - 1].focus(); }
    };
    const ra = $("#recAdd"); if (ra) ra.onclick = () => add("");
    $$("[data-recquick]").forEach((b) => (b.onclick = () => add(b.dataset.recquick)));
    $$("[data-recdel]").forEach((b) => (b.onclick = async () => { recs.splice(recs.findIndex((x) => x.id === b.dataset.recdel), 1); scheduleSave(); await redraw(); }));
    $$(".rec-row").forEach((row) => {
      const x = recs.find((y) => y.id === row.dataset.rec);
      $$("[data-recf]", row).forEach((el) => {
        el.oninput = () => { x[el.dataset.recf] = el.value.trim(); scheduleSave(); };
        // Updated in place (no redraw) so tapping on to the next box keeps working
        el.onchange = () => {
          x[el.dataset.recf] = el.value.trim();
          // A teammate's name fills in their email
          if (el.dataset.recf === "name" && !x.email) {
            const p = personByName(x.name);
            if (p && p.email) { x.email = p.email; $("[data-recf=email]", row).value = p.email; }
          }
          const n = x.gets === "mine" ? R.itemsFor(r, x.name).length : null;
          $(".hint", row).textContent = n == null ? "Same as the client" : `${n} item${n === 1 ? "" : "s"} assigned to ${String(x.name || "them").split(" ")[0] || "them"}`;
          scheduleSave();
        };
      });
    });
  }

  function sectionEditor(s, c, urls) {
    let inner = "";
    if (s.kind === "notes") inner = textArea(`sec:${s.key}:text`, c.text, { placeholder: "Type or dictate notes", rows: 5 });
    if (s.kind === "observations" || s.kind === "photos") {
      inner = (c.items || []).map((it, i) => `
        <div class="item" data-item="${esc(it.id)}">
          <div class="item-head"><span class="num">${s.kind === "photos" ? "Photo" : "Observation"} ${i + 1}</span>
            <div class="item-tools">
              <button type="button" data-move="-1" data-sec="${esc(s.key)}" data-id="${esc(it.id)}" ${i === 0 ? "disabled" : ""} aria-label="Move up">↑</button>
              <button type="button" data-move="1" data-sec="${esc(s.key)}" data-id="${esc(it.id)}" ${i === c.items.length - 1 ? "disabled" : ""} aria-label="Move down">↓</button>
              <button type="button" data-remove data-sec="${esc(s.key)}" data-id="${esc(it.id)}" aria-label="Remove">✕</button>
            </div></div>
          <div class="item-grid">
            <div class="photo-box">
              ${it.photo ? `<img src="${esc(urls[it.photo.id] || "")}" alt="">` : `<span class="small muted">${s.kind === "photos" ? "Add a photo" : "Photo (optional)"}</span>`}
              <div class="btn-row">
                ${useWebcam()
                  ? `<button type="button" data-webcam data-sec="${esc(s.key)}" data-id="${esc(it.id)}">${it.photo ? "Retake" : "Camera"}</button>`
                  : `<label class="btn"><input type="file" accept="image/*" capture="environment" data-photo data-sec="${esc(s.key)}" data-id="${esc(it.id)}">${it.photo ? "Retake" : "Camera"}</label>`}
                <label class="btn secondary"><input type="file" accept="image/*" data-photo data-sec="${esc(s.key)}" data-id="${esc(it.id)}">${useWebcam() ? "Upload photo" : "Library"}</label>
              </div>
              ${it.photo ? `<button type="button" class="ghost small" data-nophoto data-sec="${esc(s.key)}" data-id="${esc(it.id)}">No photo</button>` : ""}
            </div>
            <div>
              ${s.kind === "photos"
                ? textArea(`item:${s.key}:${it.id}:note`, it.note, { placeholder: "Short note about this photo", rows: 3, label: "Note" })
                : textArea(`item:${s.key}:${it.id}:text`, it.text, { placeholder: "What you saw", rows: 3, label: "Observation" }) +
                  textArea(`item:${s.key}:${it.id}:recommendation`, it.recommendation, { placeholder: "What should be done", rows: 3, label: "Recommendation" })}
              <div class="field prio-field"><label for="pr_${esc(it.id)}">Priority</label>
                <select id="pr_${esc(it.id)}" data-path="item:${esc(s.key)}:${esc(it.id)}:tier">${[["", "No priority"], ...R.TIERS.map((t) => [t.key, t.label])].map(([v, l]) => `<option value="${v}" ${v === (it.tier || "") ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></div>
              <div class="field assign-field"><label for="as_${esc(it.id)}">Assigned to <span class="muted small" style="font-weight:400">(who will do it)</span></label>
                <input id="as_${esc(it.id)}" data-path="item:${esc(s.key)}:${esc(it.id)}:assigned" value="${esc(it.assigned || "")}" list="assigneeNames" placeholder="Name or team, e.g. Stephanie or Landscaper" autocomplete="off"></div>
            </div>
          </div>
        </div>`).join("");
      inner += s.kind === "photos"
        ? `<div class="btn-row"><button type="button" data-add data-sec="${esc(s.key)}">+ Add Photo</button>
             <label class="btn secondary" style="margin:0">Add several from library<input type="file" accept="image/*" multiple data-multi data-sec="${esc(s.key)}" style="display:none"></label></div>`
        : `<button type="button" data-add data-sec="${esc(s.key)}">+ Add Observation</button>`;
    }
    if (s.kind === "punchlist") inner = punchEditor(s, c, urls);
    if (s.kind === "priorities") {
      for (const t of R.TIERS) {
        const items = (c.items || []).filter((i) => (i.tier || "p1") === t.key);
        // Priority 1, 2 and Future always show; Priority 3 to 5 once something is added there
        if (!items.length && !["p1", "p2", "future"].includes(t.key)) continue;
        inner += `<div class="tier-label">${esc(t.label)}</div>`;
        inner += items.map((it, i) => `
          <div class="prio-row">
            <select data-tier data-sec="${esc(s.key)}" data-id="${esc(it.id)}" aria-label="Priority">${R.TIERS.map((x) => `<option value="${x.key}" ${x.key === t.key ? "selected" : ""}>${esc(x.label)}</option>`).join("")}</select>
            ${textArea(`item:${s.key}:${it.id}:text`, it.text, { placeholder: "What needs to happen", rows: 2, fmt: false })}
            <div class="item-tools">
              <button type="button" data-move="-1" data-tiered data-sec="${esc(s.key)}" data-id="${esc(it.id)}" ${i === 0 ? "disabled" : ""} aria-label="Move up">↑</button>
              <button type="button" data-move="1" data-tiered data-sec="${esc(s.key)}" data-id="${esc(it.id)}" ${i === items.length - 1 ? "disabled" : ""} aria-label="Move down">↓</button>
              <button type="button" data-remove data-sec="${esc(s.key)}" data-id="${esc(it.id)}" aria-label="Remove">✕</button>
            </div>
          </div>`).join("");
        // Each priority level can hold as many items as needed
        inner += `<div class="btn-row" style="margin:4px 0 14px"><button type="button" class="secondary small" data-addprio="${t.key}" data-sec="${esc(s.key)}">+ ${items.length ? "Add another" : `Add ${esc(t.label)}`}</button></div>`;
      }
      // Any level, including Priority 3 to 5
      inner += `<div class="add-level"><label for="lvl_${esc(s.key)}">Add to priority level</label>
        <div class="btn-row"><select id="lvl_${esc(s.key)}" data-level-for="${esc(s.key)}">${R.TIERS.map((x) => `<option value="${x.key}">${esc(x.label)}</option>`).join("")}</select>
        <button type="button" class="secondary small" data-addlevel data-sec="${esc(s.key)}">+ Add</button></div></div>`;
    }
    return `<div class="card sec-card" id="sec_${esc(s.key)}"><h2>${esc(s.title)}</h2>${s.help ? `<p class="sec-help">${esc(s.help)}</p>` : ""}${inner}</div>`;
  }

  // Punch list (estate inspections): one compact row per task, tap to edit.
  // Items are grouped by inspection date; open items can come over from last month.
  // Up to 6 photos on one item (wide view, close-up...), one note for all
  const MAX_PHOTOS = 6;
  // "Plan for": this month and the next 12, for the Coming up list
  function monthOptions(r, it) {
    const base = String(r.report_date || todayIso()).slice(0, 7);
    let [y, m] = base.split("-").map(Number);
    const out = [["", "Now / not planned"]];
    for (let i = 0; i < 13; i++) { const v = `${y}-${String(m).padStart(2, "0")}`; out.push([v, R.monthLabel(v)]); if (++m > 12) { m = 1; y++; } }
    if (it.month && !out.some(([v]) => v === it.month)) out.push([it.month, R.monthLabel(it.month)]);
    return out;
  }
  const firstLine = (t) => String(t || "").split("\n").map((l) => l.replace(/^\s*[-•*]\s+/, "").replace(/\*\*/g, "").trim()).find(Boolean) || "";
  // Due date starts as the day the item is added; tap it to change
  // (On the one entry page the due date starts empty: not every item needs one)
  // Photo use (photo library, 22_photo_privacy.sql): Harmony photos can be
  // used for marketing; NDA and Personal never leave Harmony
  const PHOTO_USES = [["", "Harmony: fine for marketing"], ["nda", "NDA: never shared"], ["personal", "Personal: admins only"]];
  const clientNda = (r) => { const c = (state.clients || []).find((x) => String(x.id) === String(r.client_id)); return !!(c && c.nda); };
  const newPunchItem = (date) => ({ id: uid(), photo: null, date, text: "", note: "", tier: "", assigned: "", due: state.report && R.isEntry(state.report) ? "" : todayIso(), status: "open", approval: "no", carried: "" });
  // Location of a punch list item (where its photo was taken)
  const wantsLoc = (secKey) => { const sec = state.report.sections.find((x) => x.key === secKey); return !!sec && sec.kind === "punchlist"; };
  let locDeniedShown = false;
  function setLoc(it, loc) {
    if (loc && loc.denied) {
      if (!locDeniedShown) { locDeniedShown = true; setTimeout(() => toast("Location is turned off for this site, so items get no map pin. Allow location in the browser settings to add one.", true), 1500); }
      return;
    }
    if (Geo.has(loc)) it.loc = loc;
  }
  // The location arrives after the photo (the phone may still be asking
  // for permission), so the photo is never held up by it
  async function attachLoc(it, locP) {
    const loc = await Promise.race([locP, new Promise((r) => setTimeout(() => r(null), 30000))]);
    setLoc(it, loc);
    if (!Geo.has(it.loc) || !state.report) return;
    scheduleSave();
    const typing = document.activeElement && /^(TEXTAREA|INPUT|SELECT)$/.test(document.activeElement.tagName);
    const row = $(`[data-pid="${CSS.escape(it.id)}"]`);
    if (!row) return;
    if (!typing) return redraw();
    // Still typing in the item: show the pin without a redraw (that would
    // move the cursor). The Update and Remove buttons come with the next redraw.
    const lr = row.querySelector(".loc-row");
    if (lr) lr.innerHTML = `📍 <a href="${esc(Geo.mapUrl(it.loc))}" target="_blank" rel="noopener">Open in Maps</a> <span class="muted">${esc(locNote(it.loc))}</span>`;
  }
  // A new item gets the phone's location on its own, so nobody has to tap
  // "Use my location". A photo's own location replaces it when one is added.
  // If location is turned off, stay quiet: the button is still there.
  function autoLoc(it) {
    attachLoc(it, Geo.deviceLocation().then((loc) => (Geo.has(it.loc) || !Geo.has(loc) ? null : loc)));
  }
  // Review screen: every item that needs the owner's approval and where it stands
  function approvalCard(r) {
    const items = [];
    const seen = new Set();
    for (const s of r.sections || []) for (const it of ((r.content || {})[s.key] || {}).items || []) {
      if (it.approval !== "yes" || seen.has(R.approvalKey(it))) continue;
      seen.add(R.approvalKey(it)); items.push(it);
    }
    if (!items.length) return "";
    const tag = (it) => {
      const a = it.owner_decision;
      if (it.status === "done") return `<span class="tag ok">Complete</span>`;
      if (!a) return `<span class="tag wait">Waiting${it.carried ? ` since ${esc(R.shortDate(it.carried))}` : ""}</span>`;
      return `<span class="tag ${a.decision === "approved" ? "ok" : "no"}">${a.decision === "approved" ? "Approved" : "Declined"}${a.decided_at ? ` ${esc(new Date(a.decided_at).toLocaleDateString())}` : ""}</span>`;
    };
    const logins = state.owner.approvers.filter((a) => a.active !== false);
    return `<div class="card" style="margin-top:20px"><h2>Owner approval</h2>
      <p class="small muted">${logins.length ? `${esc(logins.map((a) => a.full_name || a.email).join(", "))} can approve these in the client portal. Answers show here, and the consultant, Kasey and accounting get one email with all of them.` : `${esc(r.client_name || "This client")} has no client login yet${isAdmin() ? ". Add one under Admin > Client logins" : ". Ask an admin to add one"} so they can approve online.`}</p>
      <div class="rlist approvals-list">${items.map((it) => `<div class="row"><div><div class="t">${esc(String(it.text || it.note || "").split("\n")[0].replace(/\*\*/g, ""))}</div>
        <div class="m">${esc([R.tierShort(it.tier), it.approver ? `Approve: ${it.approver}` : "", it.due ? `Due ${R.dueLabel(it)}` : "", it.owner_decision && it.owner_decision.note ? `“${it.owner_decision.note}”` : ""].filter(Boolean).join(" · "))}</div></div>${tag(it)}</div>`).join("")}</div></div>`;
  }

  // Owner approval: who can approve for this client (their client portal
  // logins, then the contact person), and the answers they've given.
  // Answers follow an item when it's carried over to the next report.
  function approverOptions(r, it) {
    const names = state.owner.approvers.filter((a) => a.active !== false).map((a) => a.full_name || a.email);
    if (r.contact_name) names.push(r.contact_name);
    if (it && it.approver) names.push(it.approver);
    return [["", "Owner (not chosen)"], ...[...new Set(names.filter(Boolean))].map((n) => [n, n])];
  }
  async function loadOwner(r) {
    if (!r.client_id || S.mode === "demo") { state.owner = { client: r.client_id, approvers: [], approvals: [] }; return false; }
    if (state.owner.client !== r.client_id) {
      const [approvers, approvals] = await Promise.all([S.clientApprovers(r.client_id).catch(() => []), S.clientApprovals(r.client_id).catch(() => [])]);
      state.owner = { client: r.client_id, approvers, approvals };
    }
    // Copy each answer onto the item, so Word, PDF and the "Items awaiting
    // approval" list leave answered items off
    const by = new Map(state.owner.approvals.map((a) => [a.item_id, a]));
    let changed = false;
    for (const s of r.sections || []) for (const it of ((r.content || {})[s.key] || {}).items || []) {
      if (it.approval !== "yes") continue;
      const a = by.get(R.approvalKey(it));
      const want = a ? { decision: a.decision, decided_name: a.decided_name, decided_at: a.decided_at, note: a.note || "" } : undefined;
      if (JSON.stringify(want) !== JSON.stringify(it.owner_decision)) { if (want) it.owner_decision = want; else delete it.owner_decision; changed = true; }
    }
    return changed;
  }

  // Completed: who did it and when (filled in with your name and today, and can be changed)
  function stampDone(it) {
    if (!it) return;
    if (it.status === "done") {
      if (!it.done_by) it.done_by = (state.me && state.me.full_name) || "";
      if (!it.done_on) it.done_on = todayIso();
    } else { delete it.done_by; delete it.done_on; }
  }
  const locNote = (loc) => (loc.src === "photo" ? "(from the photo)" : loc.acc ? `(within about ${loc.acc} m)` : "");
  function punchEditor(s, c, urls) {
    const r = state.report;
    const entry = R.isEntry(r);
    const items = c.items || [];
    const k = esc(s.key);
    const hide = state.punchHideDone;
    // Sorted by date seen (the default) or by priority, then due date
    const byPrio = r.content._punchSort === "priority";
    const groups = [];
    if (byPrio) {
      const due = (it) => it.due || "9999-12-31";
      for (const it of items.slice().sort((a, b) => R.tierRank(a.tier) - R.tierRank(b.tier) || due(a).localeCompare(due(b)))) {
        const rank = R.tierRank(it.tier);
        let g = groups.find((x) => x.rank === rank);
        if (!g) groups.push((g = { rank, title: R.tierShort(it.tier) || "No priority set", items: [] }));
        g.items.push(it);
      }
    } else {
      for (const it of items) {
        let g = groups.find((x) => x.date === (it.date || ""));
        if (!g) groups.push((g = { date: it.date || "", items: [] }));
        g.items.push(it);
      }
      groups.sort((a, b) => (a.date ? (b.date ? a.date.localeCompare(b.date) : -1) : 1));
    }
    const opt = (list, v) => list.map(([val, l]) => `<option value="${esc(val)}" ${val === (v || "") ? "selected" : ""}>${esc(l)}</option>`).join("");
    const TIER_OPTS = [["", "No priority"], ...R.TIERS.map((t) => [t.key, t.label])];
    const STATUS_OPTS = R.STATUSES.map((x) => [x.key, x.label]);
    const done = items.filter((i) => i.status === "done").length;

    let html = `<div class="punch-tools">
        <div class="field"><label for="pdate_${k}">${entry ? "Date for new items" : "Inspection date for new items"}</label><input id="pdate_${k}" type="date" data-path="secf:${k}:newDate" value="${esc(c.newDate || r.report_date)}"></div>
        <div class="btn-row">
          <button type="button" class="secondary small" data-carry data-sec="${k}">${entry ? "Bring over open items from last time" : "Bring over open items from last punch list"}</button>
          ${done ? `<button type="button" class="ghost small" data-hidedone>${hide ? `Show ${done} complete` : `Hide ${done} complete`}</button>` : ""}
        </div>
        ${items.length > 1 ? `<div class="seg punch-sort" role="group" aria-label="Sort items"><span class="small muted">Sort by</span>
          <button type="button" class="small ${byPrio ? "secondary" : ""}" data-psort="date" aria-pressed="${!byPrio}">${entry ? "Date seen" : "Inspection date"}</button>
          <button type="button" class="small ${byPrio ? "" : "secondary"}" data-psort="priority" aria-pressed="${byPrio}">Priority</button></div>` : ""}
        ${items.length ? `<p class="small muted" style="margin:6px 0 0">${esc(R.punchCounts(items))}</p>` : ""}
      </div>`;
    for (const g of groups) {
      const shown = g.items.filter((it) => !(hide && it.status === "done"));
      html += `<div class="tier-label">${esc(byPrio ? g.title : g.date ? `${entry ? "Seen" : "Inspection"} ${R.niceDate(g.date)}` : "No date")} · ${g.items.length} ${entry ? "observation" : "item"}${g.items.length === 1 ? "" : "s"}</div>`;
      html += shown.map((it) => {
        const i = g.items.indexOf(it);
        const id = esc(it.id);
        const st = it.status || "open";
        return `<details class="punch-item st-${esc(st)}" data-pid="${id}" ${state.punchOpen.has(it.id) ? "open" : ""}>
          <summary>
            <span class="ps-thumb">${it.photo ? `<img src="${esc(urls[it.photo.id] || "")}" alt="">` : ""}${R.photosOf(it).length > 1 ? `<i class="ps-more">+${R.photosOf(it).length - 1}</i>` : ""}</span>
            <span class="ps-main"><span class="ps-text">${esc(firstLine(it.text) || (entry ? "New observation" : "New item"))}</span>
              <span class="ps-meta">${esc([R.tierShort(it.tier), it.due ? `Due ${R.shortDate(it.due)}` : "", it.assigned, it.month ? `Plan: ${R.monthShort(it.month)}` : "", it.approval === "yes" ? (it.owner_decision ? (it.owner_decision.decision === "approved" ? "Approved" : "Declined") : "Approval needed") : "", st === "done" && it.done_by ? `Done by ${it.done_by}` : st === "progress" ? "In progress" : "", it.carried ? `From ${R.shortDate(it.carried)}` : "", R.billingLabel(it.bill), it.est_vendor ? `Estimate: ${it.est_vendor}` : "", it.photo_use === "nda" ? "Photos: NDA" : it.photo_use === "personal" ? "Photos: Personal" : "", Geo.has(it.loc) ? "📍" : ""].filter(Boolean).join(" · "))}</span></span>
            <button type="button" class="ps-done ${st === "done" ? "on" : ""}" data-done data-sec="${k}" data-id="${id}" aria-pressed="${st === "done"}" title="Tap to mark complete"><span class="box" aria-hidden="true">${st === "done" ? "✓" : ""}</span>Done</button>
          </summary>
          <div class="punch-body">
            <div class="photo-box small-box multi-box">
              ${R.photosOf(it).length ? `<div class="pthumbs n${Math.min(R.photosOf(it).length, 4)}">${R.photosOf(it).map((ph, pi) => `<div class="pthumb"><img src="${esc(urls[ph.id] || "")}" alt="">
                  <button type="button" class="pthumb-del" data-delph="${pi}" data-sec="${k}" data-id="${id}" aria-label="Remove this photo">✕</button></div>`).join("")}</div>
                <div class="photo-count"><b>${R.photosOf(it).length} of ${MAX_PHOTOS} photos</b> on this ${entry ? "observation" : "item"}</div>
                <div class="hint">Add another angle, a close-up or a wide view. One note covers all of them.</div>`
                : `<span class="small muted">Photos (optional). You can add up to ${MAX_PHOTOS} to this ${entry ? "observation" : "item"}, for example a wide view and a close-up. Pick several at once with ${useWebcam() ? "Upload photos" : "Library"}.</span>`}
              ${R.photosOf(it).length < MAX_PHOTOS ? `<div class="btn-row">
                ${useWebcam()
                  ? `<button type="button" data-webcam data-addcam data-sec="${k}" data-id="${id}">${it.photo ? "+ Take another photo" : "Camera"}</button>`
                  : `<label class="btn"><input type="file" accept="image/*" capture="environment" data-photo data-addph data-sec="${k}" data-id="${id}">${it.photo ? "+ Take another photo" : "Camera"}</label>`}
                <label class="btn secondary"><input type="file" accept="image/*" multiple data-photo data-addph data-sec="${k}" data-id="${id}">${it.photo ? "+ Add more photos" : useWebcam() ? "Upload photos" : "Library"}</label>
              </div>` : ""}
              <div class="loc-row">${Geo.has(it.loc)
                ? `📍 <a href="${esc(Geo.mapUrl(it.loc))}" target="_blank" rel="noopener">Open in Maps</a> <span class="muted">${esc(locNote(it.loc))}</span>
                   <button type="button" class="ghost small" data-lochere data-sec="${k}" data-id="${id}">Update</button><button type="button" class="ghost small" data-locclear data-sec="${k}" data-id="${id}">Remove</button>`
                : `<button type="button" class="secondary small" data-lochere data-sec="${k}" data-id="${id}">📍 Use my location</button>`}</div>
            </div>
            <div>
              ${textArea(`item:${s.key}:${it.id}:text`, it.text, entry ? { placeholder: "What you saw, or what needs to be done", rows: 2, label: "What you saw / task" } : { placeholder: "What needs to be done", rows: 2, label: "Task" })}
              ${textArea(`item:${s.key}:${it.id}:note`, it.note, entry ? { placeholder: "Optional: notes or what you recommend", rows: 2, label: "Notes / recommendation", fmt: false } : { placeholder: "Optional notes", rows: 2, label: "Notes", fmt: false })}
              <div class="punch-grid">
                <div class="field"><label>Priority</label><select data-path="item:${k}:${id}:tier" data-redraw>${opt(TIER_OPTS, it.tier)}</select></div>
                <div class="field"><label>Status</label><select data-path="item:${k}:${id}:status" data-redraw>${opt(STATUS_OPTS, st)}</select></div>
                <div class="field"><label>Assigned to</label><input data-path="item:${k}:${id}:assigned" data-redraw value="${esc(it.assigned || "")}" list="assigneeNames" placeholder="Name or team" autocomplete="off"></div>
                <div class="field"><label>Due date</label><input type="date" data-path="item:${k}:${id}:due" data-redraw value="${esc(it.due || "")}"></div>
                <div class="field"><label>Plan for</label><select data-path="item:${k}:${id}:month" data-redraw>${opt(monthOptions(r, it), it.month || "")}</select></div>
                <div class="field"><label>Owner approval</label><button type="button" class="appr-toggle ${it.approval === "yes" ? "on" : ""}" data-appr data-sec="${k}" data-id="${id}" aria-pressed="${it.approval === "yes"}"><span class="box" aria-hidden="true">${it.approval === "yes" ? "✓" : ""}</span>Approval required</button></div>
                ${it.approval === "yes" ? `<div class="field"><label>Who approves</label><select data-path="item:${k}:${id}:approver" data-redraw>${opt(approverOptions(r, it), it.approver || "")}</select>
                  ${it.owner_decision ? `<div class="hint appr-${esc(it.owner_decision.decision)}">${it.owner_decision.decision === "approved" ? "✓ Approved" : "✕ Declined"}${it.owner_decision.decided_name ? ` by ${esc(it.owner_decision.decided_name)}` : ""}${it.owner_decision.decided_at ? ` on ${esc(new Date(it.owner_decision.decided_at).toLocaleDateString())}` : ""}${it.owner_decision.note ? `: “${esc(it.owner_decision.note)}”` : ""}</div>`
                    : state.owner.approvers.length ? `<div class="hint">Shows in their client portal until they answer.</div>` : `<div class="hint">${esc(r.client_name || "This client")} has no client login yet${isAdmin() ? ": add one under Admin > Client logins" : ". Ask an admin to add one"} so they can approve online.</div>`}</div>` : ""}
                <div class="field"><label>${entry ? "Date seen" : "Inspection date"}</label><input type="date" data-path="item:${k}:${id}:date" data-redraw value="${esc(it.date || "")}"></div>
                <div class="field"><label>Billing</label><select data-path="item:${k}:${id}:bill" data-redraw>${opt([["", "Not set"], ...R.BILLING], it.bill || "")}</select></div>
                ${R.photosOf(it).length ? (clientNda(r)
                  ? `<div class="field"><label>Photo use</label><div class="hint" style="margin-top:8px">NDA client: these photos are never used for marketing.</div></div>`
                  : `<div class="field"><label>Photo use</label><select data-path="item:${k}:${id}:photo_use" data-redraw>${opt(PHOTO_USES, it.photo_use || "")}</select></div>`) : ""}
                ${isAdmin() || it.est_vendor ? `<div class="field"><label>Vendor estimate</label><input data-path="item:${k}:${id}:est_vendor" data-redraw value="${esc(it.est_vendor || "")}" list="estVendors" placeholder="Vendor, if we need an estimate" autocomplete="off">
                  <datalist id="estVendors"><option value="Heartwood Tree Care"><option value="American Tree &amp; Plant Solutions"><option value="Landscaper"></datalist>
                  ${it.est_vendor ? `<div class="hint">On the office's <a href="programs.html${S.mode === "demo" ? "?demo" : ""}#estimates" target="_blank" rel="noopener">estimates board</a> once saved.</div>` : ""}</div>` : ""}
                ${st === "done" ? `<div class="field"><label>Completed by</label><input data-path="item:${k}:${id}:done_by" data-redraw value="${esc(it.done_by || "")}" list="assigneeNames" placeholder="Who did it" autocomplete="off"></div>
                <div class="field"><label>Completed on</label><input type="date" data-path="item:${k}:${id}:done_on" data-redraw value="${esc(it.done_on || "")}"></div>` : ""}
              </div>
              <div class="item-tools" style="justify-content:flex-end">
                ${byPrio ? "" : `<button type="button" data-move="-1" data-bydate data-sec="${k}" data-id="${id}" ${i === 0 ? "disabled" : ""} aria-label="Move up">↑</button>
                <button type="button" data-move="1" data-bydate data-sec="${k}" data-id="${id}" ${i === g.items.length - 1 ? "disabled" : ""} aria-label="Move down">↓</button>`}
                <button type="button" data-remove data-sec="${k}" data-id="${id}" aria-label="Remove">✕</button>
              </div>
            </div>
          </div>
        </details>`;
      }).join("");
    }
    html += `<div class="btn-row" style="margin-top:12px"><button type="button" data-addpunch data-sec="${k}">${entry ? (items.length ? "+ Add another observation" : "+ Add an observation") : "+ Add item"}</button>
      <label class="btn secondary" style="margin:0" title="Each photo you pick becomes its own observation">${entry ? "One observation per photo" : "New items from photos"}<input type="file" accept="image/*" multiple data-multi data-sec="${k}" style="display:none"></label></div>`;
    return html;
  }

  // Copy the open (not complete) items from this client's last punch list.
  // Photos are copied into this report so each report keeps its own.
  async function carryOver(secKey, quiet) {
    const r = state.report;
    if (!r.client_name) { toast("Pick the client first.", true); return; }
    const list = (await S.listReports())
      .filter((x) => x.id !== r.id && x.client_name === r.client_name && (R.isEntry(r) ? (x.sections || []).some((s) => s.kind === "punchlist") : x.type_name === r.type_name))
      .sort((a, b) => ((b.report_date || "") + b.updated_at).localeCompare((a.report_date || "") + a.updated_at));
    const earlier = list.filter((x) => !r.report_date || (x.report_date || "") <= r.report_date);
    const last = earlier[0] || list[0];
    if (!last) { if (!quiet) toast(`No earlier ${R.isEntry(r) ? "report with open items" : r.type_name} for ${r.client_name} yet.`, true); return; }
    const prev = await S.getReport(last.id);
    const mine = sectionItems(secKey);
    const have = new Set(mine.map((i) => i.from).filter(Boolean));
    const open = [];
    for (const sec of prev.sections || []) {
      if (sec.kind !== "punchlist") continue;
      for (const it of ((prev.content || {})[sec.key] || {}).items || []) {
        if (it.status === "done" || !(it.photo || String(it.text || it.note || "").trim())) continue;
        if (have.has(it.from || it.id)) continue;
        open.push(it);
      }
    }
    const listName = R.isEntry(r) ? "report" : "punch list";
    if (!open.length) { if (!quiet) toast(`Everything on the ${R.niceDate(prev.report_date)} ${listName} is complete or already here.`); return; }
    const waiting = open.filter((it) => it.approval === "yes" && !it.owner_decision).length;
    if (!(await confirmBox("Bring over open items?", `${open.length} item${open.length === 1 ? " is" : "s are"} still open or in progress on the ${R.niceDate(prev.report_date)} ${listName}${waiting ? `, including ${waiting} still waiting for the owner's approval` : ""}. They'll be added here with their photos, priority, assigned to, approval and status, marked as carried over.`, "Bring them over"))) return;
    toast(`Bringing over ${open.length} item${open.length === 1 ? "" : "s"}…`);
    const copyPhoto = async (ph) => {
      try {
        const url = await S.photoUrl(ph);
        if (url) return { ...(await S.uploadPhoto(r.id, await (await fetch(url)).blob())), w: ph.w, h: ph.h };
      } catch (e) { /* keep the item without this photo */ }
      return null;
    };
    for (const it of open) {
      const photos = [];
      for (const ph of R.photosOf(it)) { const c = await copyPhoto(ph); if (c) photos.push(c); }
      mine.push({ ...newPunchItem(it.date || prev.report_date), ...it, id: uid(), photo: photos[0] || null, more: photos.slice(1), from: it.from || it.id, carried: it.carried || it.date || prev.report_date });
    }
    scheduleSave(); await redraw();
    toast(`Brought over ${open.length} open item${open.length === 1 ? "" : "s"}.`);
  }

  function sectionItems(key) { return state.report.content[key].items; }
  function addToItem(it, ph) {
    if (!it.photo) it.photo = ph;
    else (it.more = it.more || []).push(ph);
  }

  async function redraw() {
    const y = window.scrollY;
    if (state.report && state.report.client_id !== state.owner.client) { try { if (await loadOwner(state.report)) scheduleSave(); } catch (e) { /* approvals are extra */ } }
    await drawEditor();
    window.scrollTo(0, y);
  }

  // Enter on a bullet line starts the next bullet, like Word. Enter on an
  // empty bullet ends the list. Shift+Enter makes a plain new line.
  function bulletEnter(e) {
    if (e.key !== "Enter" || e.shiftKey || e.isComposing) return;
    const ta = e.target, v = ta.value, s = ta.selectionStart, end = ta.selectionEnd;
    const ls = v.lastIndexOf("\n", s - 1) + 1;
    const m = v.slice(ls, s).match(/^(\s*)-\s/);
    if (!m) return;
    e.preventDefault();
    if (!v.slice(ls, s).slice(m[0].length).trim() && !v.slice(end).split("\n")[0].trim()) {
      // Empty bullet: take the dash away and stop the list
      ta.value = v.slice(0, ls) + v.slice(end);
      ta.setSelectionRange(ls, ls);
    } else {
      const ins = "\n" + m[1] + "- ";
      ta.value = v.slice(0, s) + ins + v.slice(end);
      ta.setSelectionRange(s + ins.length, s + ins.length);
    }
    ta.dispatchEvent(new Event("input"));
  }

  function bindEditor() {
    const r = state.report;
    bindVisit();
    bindRecipients();
    $$("[data-path]").forEach((el) => {
      el.oninput = el.onchange = () => { setPath(r, el.dataset.path, el.value); scheduleSave(); };
      if (el.tagName === "TEXTAREA") el.onkeydown = bulletEnter;
      // Punch list: the collapsed row follows the task text; other fields redraw when done
      const pi = el.closest(".punch-item");
      if (pi && /:text$/.test(el.dataset.path)) el.oninput = () => { setPath(r, el.dataset.path, el.value); scheduleSave(); $(".ps-text", pi).textContent = firstLine(el.value) || (R.isEntry(r) ? "New observation" : "New item"); };
      if (el.dataset.redraw !== undefined) el.onchange = async () => {
        setPath(r, el.dataset.path, el.value);
        const m = /^item:([^:]+):([^:]+):status$/.exec(el.dataset.path);
        if (m) stampDone(sectionItems(m[1]).find((x) => x.id === m[2]));
        scheduleSave(); await redraw();
      };
    });
    $$(".punch-item").forEach((d) => (d.ontoggle = () => { if (d.open) state.punchOpen.add(d.dataset.pid); else state.punchOpen.delete(d.dataset.pid); }));
    $$("[data-cycle]").forEach((b) => (b.onclick = async (e) => {
      e.preventDefault(); e.stopPropagation();
      const it = sectionItems(b.dataset.sec).find((x) => x.id === b.dataset.id);
      const order = R.STATUSES.map((x) => x.key);
      it.status = order[(order.indexOf(it.status || "open") + 1) % order.length];
      scheduleSave(); await redraw();
    }));
    $$("[data-done]").forEach((b) => (b.onclick = async (e) => {
      e.preventDefault(); e.stopPropagation();
      const it = sectionItems(b.dataset.sec).find((x) => x.id === b.dataset.id);
      it.status = it.status === "done" ? "open" : "done";
      stampDone(it);
      scheduleSave(); await redraw();
    }));
    $$("[data-appr]").forEach((b) => (b.onclick = async () => {
      const it = sectionItems(b.dataset.sec).find((x) => x.id === b.dataset.id);
      if (it.approval === "yes") { it.approval = "no"; delete it.approver; }
      else { it.approval = "yes"; if (!it.approver) it.approver = (approverOptions(r, it)[1] || ["", ""])[0]; }
      scheduleSave(); await redraw();
    }));
    $$("[data-psort]").forEach((b) => (b.onclick = async () => {
      if (b.dataset.psort === "priority") r.content._punchSort = "priority"; else delete r.content._punchSort;
      scheduleSave(); await redraw();
    }));
    $$("[data-lochere]").forEach((b) => (b.onclick = async () => {
      b.disabled = true; toast("Finding your location…");
      const loc = await Geo.deviceLocation();
      const it = sectionItems(b.dataset.sec).find((x) => x.id === b.dataset.id);
      if (loc && loc.denied) { toast("Location is turned off for this site. Allow it in the browser settings to add a map pin.", true); b.disabled = false; return; }
      if (!Geo.has(loc)) { toast("Couldn't get a location. Try again outdoors.", true); b.disabled = false; return; }
      it.loc = loc; scheduleSave(); await redraw(); toast("Location saved.");
    }));
    $$("[data-locclear]").forEach((b) => (b.onclick = async () => {
      delete sectionItems(b.dataset.sec).find((x) => x.id === b.dataset.id).loc;
      scheduleSave(); await redraw();
    }));
    $$("[data-addpunch]").forEach((b) => (b.onclick = async () => {
      const c = r.content[b.dataset.sec];
      const it = newPunchItem(c.newDate || r.report_date);
      c.items.push(it);
      state.punchOpen.add(it.id);
      if (wantsLoc(b.dataset.sec)) autoLoc(it);
      scheduleSave(); await redraw();
      const ta = $(`textarea[data-path="item:${CSS.escape(b.dataset.sec)}:${CSS.escape(it.id)}:text"]`);
      if (ta) { ta.focus(); ta.scrollIntoView({ block: "center" }); }
    }));
    $$("[data-carry]").forEach((b) => (b.onclick = async () => {
      b.disabled = true;
      try { await carryOver(b.dataset.sec); } catch (e) { fail(e); }
      b.disabled = false;
    }));
    const hd = $("[data-hidedone]");
    if (hd) hd.onclick = async () => { state.punchHideDone = !state.punchHideDone; await redraw(); };
    const tsel = $("#typeSel");
    if (tsel) tsel.onchange = async () => {
      const t = state.types.find((x) => x.id === tsel.value);
      if (hasAnyContent(r)) { toast("Remove notes, photos and priorities before switching type.", true); return; }
      r.type_id = t.id; r.type_name = t.name; r.sections = JSON.parse(JSON.stringify(t.sections));
      r.content = emptyContent(r.sections);
      scheduleSave(); await redraw();
    };
    // Client search (RC-09): only existing clients
    const cs = $("#clientSearch");
    if (cs) {
      const results = $("#clientResults");
      cs.oninput = () => {
        const q = cs.value.trim().toLowerCase();
        if (q.length < 2) { results.innerHTML = ""; return; }
        const hits = state.clients.filter((c) => c.active !== false && (c.name.toLowerCase().includes(q) || (c.properties || []).some((p) => p.toLowerCase().includes(q)))).slice(0, 30);
        results.innerHTML = `<div class="results">${hits.map((c) => `<button type="button" data-client="${c.id}">${esc(c.name)}${(c.properties || []).length > 1 ? ` <span class="small muted">(${c.properties.length} properties)</span>` : ""}</button>`).join("") || `<div class="none">No client with that name.${isAdmin() ? "" : " Ask an admin to add them."}</div>`}
          ${isAdmin() ? `<button type="button" data-newclient>+ Add “${esc(cs.value.trim())}” as a new client</button>` : ""}</div>`;
        $$("[data-client]", results).forEach((b) => (b.onclick = () => pickClient(Number(b.dataset.client))));
        const nc = $("[data-newclient]", results);
        if (nc) nc.onclick = async () => {
          try {
            const name = cs.value.trim();
            const c = await S.addClient({ name, properties: [name] });
            state.clients.push(c); state.clients.sort((a, b) => a.name.localeCompare(b.name));
            pickClient(c.id);
          } catch (e) { fail(e); }
        };
      };
      cs.focus();
    }
    const cc = $("#clearClient");
    if (cc) cc.onclick = async () => { r.client_id = null; r.client_name = ""; scheduleSave(); await redraw(); };

    // Formatting buttons (RC-10)
    $$("[data-fmt]").forEach((b) => (b.onclick = () => {
      const ta = $(`textarea[data-path="${CSS.escape(b.dataset.for)}"]`);
      const s = ta.selectionStart, e = ta.selectionEnd, v = ta.value;
      if (b.dataset.fmt === "bold") {
        const sel = v.slice(s, e) || "bold text";
        ta.value = v.slice(0, s) + "**" + sel + "**" + v.slice(e);
        ta.setSelectionRange(s + 2, s + 2 + sel.length);
      } else {
        const ls = v.lastIndexOf("\n", s - 1) + 1;
        const had = v.slice(ls).match(/^\s*-\s/);
        ta.value = had ? v.slice(0, ls) + v.slice(ls + had[0].length) : v.slice(0, ls) + "- " + v.slice(ls);
        const pos = had ? Math.max(ls, s - had[0].length) : s + 2;
        ta.setSelectionRange(pos, pos);
      }
      ta.focus(); ta.dispatchEvent(new Event("input"));
    }));

    // Lists
    $$("[data-add]").forEach((b) => (b.onclick = async () => {
      const sec = r.sections.find((s) => s.key === b.dataset.sec);
      sectionItems(sec.key).push(sec.kind === "photos" ? { id: uid(), photo: null, note: "" } : { id: uid(), photo: null, text: "", recommendation: "" });
      scheduleSave(); await redraw();
      const last = $$(`#sec_${CSS.escape(sec.key)} .item`).pop();
      if (last) last.scrollIntoView({ behavior: "smooth", block: "center" });
    }));
    $$("[data-addlevel]").forEach((b) => (b.onclick = async () => {
      const tier = $(`select[data-level-for="${CSS.escape(b.dataset.sec)}"]`).value;
      sectionItems(b.dataset.sec).push({ id: uid(), tier, text: "" });
      scheduleSave(); await redraw();
      const ta = $(`textarea[data-path="item:${CSS.escape(b.dataset.sec)}:${CSS.escape(sectionItems(b.dataset.sec).slice(-1)[0].id)}:text"]`);
      if (ta) { ta.focus(); ta.scrollIntoView({ block: "center" }); }
    }));
    $$("[data-addprio]").forEach((b) => (b.onclick = async () => {
      sectionItems(b.dataset.sec).push({ id: uid(), tier: b.dataset.addprio, text: "" });
      scheduleSave(); await redraw();
      const ta = $(`textarea[data-path="item:${CSS.escape(b.dataset.sec)}:${CSS.escape(sectionItems(b.dataset.sec).slice(-1)[0].id)}:text"]`);
      if (ta) ta.focus();
    }));
    $$("[data-remove]").forEach((b) => (b.onclick = async () => {
      const items = sectionItems(b.dataset.sec);
      const it = items.find((i) => i.id === b.dataset.id);
      const has = it.photo || String(it.text || it.note || it.recommendation || "").trim();
      if (has && !(await confirmBox("Remove this?", "This removes it from the report.", "Remove", true))) return;
      items.splice(items.indexOf(it), 1);
      scheduleSave(); await redraw();
    }));
    // Reorder (RC-13). Priorities move within their own tier.
    $$("[data-move]").forEach((b) => (b.onclick = async () => {
      const items = sectionItems(b.dataset.sec);
      const i = items.findIndex((x) => x.id === b.dataset.id);
      const dir = Number(b.dataset.move);
      let j = i + dir;
      const same = b.dataset.tiered !== undefined ? "tier" : b.dataset.bydate !== undefined ? "date" : null;
      if (same) {
        const v = items[i][same];
        while (j >= 0 && j < items.length && items[j][same] !== v) j += dir;
      }
      if (j < 0 || j >= items.length) return;
      [items[i], items[j]] = [items[j], items[i]];
      scheduleSave(); await redraw();
    }));
    $$("[data-tier]").forEach((s) => (s.onchange = async () => {
      sectionItems(s.dataset.sec).find((x) => x.id === s.dataset.id).tier = s.value;
      scheduleSave(); await redraw();
    }));
    // Photos (RC-12, RC-14)
    $$("[data-photo][data-addph]").forEach((inp) => (inp.onchange = async () => {
      // Punch list / assessment item: add the photos to the item (up to MAX_PHOTOS)
      const files = Array.from(inp.files || []).sort((a, b) => a.lastModified - b.lastModified);
      if (!files.length) return;
      try {
        const it = sectionItems(inp.dataset.sec).find((x) => x.id === inp.dataset.id);
        const room = MAX_PHOTOS - R.photosOf(it).length;
        if (files.length > room) toast(`An item holds ${MAX_PHOTOS} photos, so ${room} ${room === 1 ? "was" : "were"} added.`, true);
        else toast(`Adding ${files.length === 1 ? "photo" : files.length + " photos"}…`);
        const locP = !it.photo && wantsLoc(inp.dataset.sec) ? Geo.forPhoto(files[0], inp.hasAttribute("capture")) : null;
        for (const f of files.slice(0, Math.max(0, room))) addToItem(it, await addPhoto(f));
        scheduleSave(); await redraw();
        if (locP) attachLoc(it, locP);
      } catch (e) { fail(e); }
    }));
    $$("[data-delph]").forEach((b) => (b.onclick = async () => {
      const it = sectionItems(b.dataset.sec).find((x) => x.id === b.dataset.id);
      const list = R.photosOf(it);
      list.splice(Number(b.dataset.delph), 1);
      it.photo = list[0] || null; it.more = list.slice(1);
      scheduleSave(); await redraw();
    }));
    $$("[data-photo]:not([data-addph])").forEach((inp) => (inp.onchange = async () => {
      const file = inp.files && inp.files[0];
      if (!file) return;
      try {
        toast("Adding photo…");
        const it = sectionItems(inp.dataset.sec).find((x) => x.id === inp.dataset.id);
        const locP = wantsLoc(inp.dataset.sec) ? Geo.forPhoto(file, inp.hasAttribute("capture")) : null;
        it.photo = await addPhoto(file);
        scheduleSave(); await redraw();
        toast("Photo added.");
        if (locP) attachLoc(it, locP);
      } catch (e) { fail(e); }
    }));
    $$("[data-webcam]").forEach((b) => (b.onclick = async () => {
      const file = await webcamShot();
      if (!file) return;
      try {
        toast("Adding photo…");
        const it = sectionItems(b.dataset.sec).find((x) => x.id === b.dataset.id);
        const locP = wantsLoc(b.dataset.sec) && !it.photo ? Geo.forPhoto(file, true) : null;
        if (b.dataset.addcam !== undefined) addToItem(it, await addPhoto(file)); else it.photo = await addPhoto(file);
        scheduleSave(); await redraw();
        toast("Photo added.");
        if (locP) attachLoc(it, locP);
      } catch (e) { fail(e); }
    }));
    $$("[data-multi]").forEach((inp) => (inp.onchange = async () => {
      const files = Array.from(inp.files || []).sort((a, b) => a.lastModified - b.lastModified); // in the order taken
      if (!files.length) return;
      try {
        toast(`Adding ${files.length} photo${files.length > 1 ? "s" : ""}…`);
        const sec = r.sections.find((x) => x.key === inp.dataset.sec);
        const c = r.content[sec.key];
        for (const f of files) {
          if (sec.kind !== "punchlist") { sectionItems(sec.key).push({ id: uid(), photo: await addPhoto(f), note: "" }); continue; }
          const it = newPunchItem(c.newDate || r.report_date);
          const locP = Geo.forPhoto(f, false);
          it.photo = await addPhoto(f);
          sectionItems(sec.key).push(it);
          attachLoc(it, locP);
        }
        scheduleSave(); await redraw();
        toast("Photos added.");
      } catch (e) { fail(e); }
    }));
    $$("[data-nophoto]").forEach((b) => (b.onclick = async () => {
      sectionItems(b.dataset.sec).find((x) => x.id === b.dataset.id).photo = null;
      scheduleSave(); await redraw();
    }));
    // Dictation (RC-17)
    $$("[data-mic]").forEach((b) => (b.onclick = () => toggleDictation(b)));
    if (dict) markMic(dict.path, true);

    $$("[data-step]").forEach((b) => (b.onclick = async () => { await flushSave(); go((b.dataset.step === "2" ? "next/" : "report/") + r.id); }));
    if ($("#nextStep")) $("#nextStep").onclick = async () => { await flushSave(); go("next/" + r.id); };
    if ($("#backStep")) $("#backStep").onclick = async () => { await flushSave(); go("report/" + r.id); };
    $$("[data-layout2]").forEach((b) => (b.onclick = async () => {
      const t = layoutType(r, b.dataset.layout2);
      if (!t) return;
      setLayout(r, t); scheduleSave(); await redraw();
    }));
    $$("[data-include]").forEach((el) => (el.onchange = () => {
      r.content._include = { ...(r.content._include || {}), [el.dataset.include]: el.checked };
      scheduleSave();
    }));
    if ($("#draftSummary")) $("#draftSummary").onclick = () => draftSummary($("#draftSummary"));
    const toPreview = async () => {
      if (!r.client_id && !r.client_name && !r.property) { toast("Pick the client first.", true); return; }
      await flushSave();
      location.hash = "#/review/" + r.id;
    };
    $("#previewBtn").onclick = toPreview;
    if ($("#previewBtn2")) $("#previewBtn2").onclick = toPreview;
    // Made-up content and photos for trying layouts and exports (demo mode and admins)
    const sb = $("#sampleBtn");
    if (sb) sb.onclick = async () => {
      if ((hasAnyContent(r) || r.client_id) && !(await confirmBox("Fill with sample data?", r.client_id ? "This replaces the notes, photos and priorities in this report with made-up sample content. The client stays the same." : "This fills in a client, notes, photos and priorities with made-up sample content.", "Fill it in"))) return;
      sb.disabled = true; sb.textContent = "Filling in…";
      try {
        const c = await HHSample.fill(r, state.clients, (blob) => S.uploadPhoto(r.id, blob), uid);
        if (c) await pickClient(c.id); else { scheduleSave(); await redraw(); }
        toast("Sample data added. Everything can still be edited.");
      } catch (e) { fail(e); sb.disabled = false; sb.textContent = "Fill with sample data"; }
    };
    $("#delBtn").onclick = async () => {
      if (!(await confirmBox("Delete this draft?", "The draft and its photos will be removed. This can't be undone.", "Delete", true))) return;
      try { clearTimeout(state.saveTimer); state.dirty = false; await S.deleteReport(r.id); state.report = null; toast("Draft deleted."); go("dashboard"); } catch (e) { fail(e); }
    };
  }

  // Visit summary: AI writes a draft from the items when an admin has AI
  // turned on; otherwise the app writes a plain one itself. Either way it's
  // only a draft in the box, to change before sending.
  function plainSummary(r, items) {
    const v = items.filter(R.itemHasContent);
    if (!v.length) return "";
    const open = v.filter((it) => (it.status || "open") !== "done");
    const done = v.length - open.length;
    const line = (it) => String(it.text || it.note || "").split("\n").map((l) => l.replace(/^\s*[-•*]\s+/, "").replace(/\*\*/g, "").trim()).find(Boolean) || "";
    const p1 = open.filter((it) => it.tier === "p1").map(line).filter(Boolean);
    const wait = open.filter((it) => it.approval === "yes" && !it.owner_decision).map(line).filter(Boolean);
    const later = open.filter((it) => it.month && it.month > String(r.report_date || "").slice(0, 7));
    const lower = (t) => t.charAt(0).toLowerCase() + t.slice(1);
    const list = (a) => (a.length > 1 ? `${a.slice(0, -1).map(lower).join(", ")} and ${lower(a[a.length - 1])}` : lower(a[0]));
    const out = [];
    out.push(`On ${R.niceDate(r.report_date)} we walked ${r.property || r.client_name || "the property"} and recorded ${v.length} item${v.length === 1 ? "" : "s"}${done ? `, ${done} of them already complete` : ""}.`);
    if (p1.length) out.push(`The most important ${p1.length === 1 ? "item is" : "items are"} ${list(p1.slice(0, 3))}${p1.length > 3 ? `, plus ${p1.length - 3} more` : ""}.`);
    if (wait.length) out.push(`We're waiting on your decision for ${wait.length === 1 ? "one item" : `${wait.length} items`}: ${list(wait.slice(0, 3))}.`);
    if (later.length) out.push(`${later.length === 1 ? "One item is" : `${later.length} items are`} planned for the coming months, listed under Next Steps.`);
    return out.join(" ");
  }
  async function draftSummary(btn) {
    const r = state.report;
    const sec = r.sections.find((s) => s.kind === "notes");
    const itemsSec = r.sections.find((s) => s.kind === "punchlist");
    const items = itemsSec ? (r.content[itemsSec.key].items || []) : [];
    if (!items.some(R.itemHasContent)) { toast("Add some observations first.", true); return; }
    const cur = String(r.content[sec.key].text || "").trim();
    if (cur && !(await confirmBox("Replace the summary?", "This writes a new draft over what's in the box now.", "Write a new one"))) return;
    btn.disabled = true; const label = btn.textContent; btn.textContent = "Writing…";
    let text = "";
    try {
      if (S.mode === "live" && state.settings.ai_polish_enabled) {
        const brief = items.filter(R.itemHasContent).map((it) => ({ what: it.text || "", notes: it.note || "", priority: R.tierShort(it.tier), assigned: it.assigned || "", status: R.statusLabel(it.status), due: it.due || "", planned_month: it.month ? R.monthLabel(it.month) : "", needs_owner_approval: it.approval === "yes" && !it.owner_decision, carried_over: !!it.carried }));
        text = await S.draftSummary({ property: r.property || r.client_name, date: R.niceDate(r.report_date), items: brief });
      }
    } catch (e) { console.warn("AI summary", e); }
    if (!text) text = plainSummary(r, items);
    r.content[sec.key].text = text;
    scheduleSave(); await redraw();
    toast("Draft written. Read it over and change anything.");
    btn.disabled = false; btn.textContent = label;
  }

  // QuickBooks can hold several addresses in one field; the report needs one
  const firstEmail = (s) => (String(s || "").match(/[^\s,;<>]+@[^\s,;<>]+\.[^\s,;<>]+/) || [""])[0];

  async function pickClient(id) {
    const r = state.report;
    const c = state.clients.find((x) => x.id === id);
    r.client_id = c.id;
    r.client_name = c.name;
    r.property = (c.properties && c.properties[0]) || c.name;
    // Contact from the customer list, then this client's last report, then the client name.
    // Both fields stay editable.
    let prev = null;
    try {
      const last = (await S.listReports()).filter((x) => x.client_name === c.name && x.id !== r.id)[0];
      if (last) prev = await S.getReport(last.id);
    } catch (e) { /* not important */ }
    r.contact_name = c.contact_name || (prev && prev.contact_name) || c.name;
    r.contact_email = firstEmail(c.contact_email) || (prev && prev.contact_email) || "";
    if (!r.community && prev) r.community = prev.community || "";
    // Same people get it as last time (each can be changed or removed)
    const prevRecs = prev && prev.content && prev.content._recipients;
    if (prevRecs && prevRecs.length && !(r.content._recipients || []).length) r.content._recipients = prevRecs.map((x) => ({ ...x, id: recId() }));
    if (prev && prev.content && prev.content._contact_phone && !r.content._contact_phone) r.content._contact_phone = prev.content._contact_phone;
    // A client who needs an access code keeps the same one on every report
    if (prev && prev.content && prev.content._access_code && !r.content._access_code) r.content._access_code = prev.content._access_code;
    scheduleSave(); await redraw();
    // Open items (and anything still waiting on the owner's approval) keep
    // coming forward month to month: offer them right away on a new report
    const punch = (r.sections || []).find((x) => x.kind === "punchlist");
    if (punch && prev && !(r.content[punch.key].items || []).length) { try { await carryOver(punch.key, true); } catch (e) { /* the button is still there */ } }
  }

  // Shrink phone photos so files stay small enough to email (RC-14)
  async function addPhoto(file) {
    const url = URL.createObjectURL(file);
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error("That file isn't a photo this browser can open (HEIC photos: use the camera button or share as JPEG)."));
      i.src = url;
    });
    const MAX = 1600;
    const s = Math.min(1, MAX / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.round(img.naturalWidth * s), h = Math.round(img.naturalHeight * s);
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const g = c.getContext("2d");
    g.fillStyle = "#FFFFFF"; g.fillRect(0, 0, w, h);
    g.drawImage(img, 0, 0, w, h);
    URL.revokeObjectURL(url);
    const blob = await new Promise((resolve) => c.toBlob(resolve, "image/jpeg", 0.82));
    const ref = await S.uploadPhoto(state.report.id, blob);
    return { ...ref, w, h };
  }

  // --- Camera on a computer -----------------------------------------
  // Phones and tablets open their own camera from the file button
  // (capture="environment"). Computers ignore that and show a file
  // picker, so there the Camera button opens the webcam in a window.
  const useWebcam = () => !(window.matchMedia && matchMedia("(pointer: coarse)").matches) && !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  async function webcamShot() {
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
    } catch (e) {
      toast(/NotAllowed|Permission/i.test(e.name + e.message) ? "The browser blocked the camera. Allow camera access for this site, or use Upload photo." : "No camera found on this computer. Use Upload photo instead.", true);
      return null;
    }
    return new Promise((resolve) => {
      const { m, close } = modal(`<h2>Take a photo</h2>
        <video autoplay playsinline muted style="width:100%;border-radius:8px;background:#000"></video>
        <div class="btn-row" style="justify-content:flex-end;margin-top:12px"><button class="secondary" data-no>Cancel</button><button data-snap>Take photo</button></div>`);
      const video = $("video", m);
      video.srcObject = stream;
      let done = false, watch = null;
      const finish = (file) => { if (done) return; done = true; stream.getTracks().forEach((t) => t.stop()); clearInterval(watch); close(); resolve(file); };
      // Closed by clicking outside: turn the camera off
      watch = setInterval(() => { if (!m.isConnected) finish(null); }, 400);
      $("[data-no]", m).onclick = () => finish(null);
      $("[data-snap]", m).onclick = () => {
        const c = document.createElement("canvas");
        c.width = video.videoWidth; c.height = video.videoHeight;
        if (!c.width) return;
        c.getContext("2d").drawImage(video, 0, 0);
        c.toBlob((blob) => finish(new File([blob], "camera.jpg", { type: "image/jpeg" })), "image/jpeg", 0.9);
      };
    });
  }

  // --- Dictation (RC-17, RC-18) ----------------------------------------
  // One dictation at a time. "dict" is the running one; events from an older
  // one are ignored, so a session that never reports its end (iPhone Safari
  // does this) can't block the microphone for the next field.
  let dict = null;
  const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  function markMic(path, on) {
    $$("[data-mic]").forEach((b) => b.classList.toggle("listening", !!on && b.dataset.mic === path));
  }
  function endDictation(d) {
    if (!d) return;
    if (dict === d) { dict = null; markMic(null, false); }
    try { d.rec.onresult = d.rec.onerror = d.rec.onend = null; d.rec.abort(); } catch (e) { /* already ended */ }
  }
  function applyTerms(text) {
    let out = text;
    for (const t of state.settings.dictation_terms || []) {
      if (!t.heard || !t.write) continue;
      out = out.replace(new RegExp("\\b" + t.heard.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+") + "\\b", "gi"), t.write);
    }
    return out;
  }
  function toggleDictation(btn) {
    const path = btn.dataset.mic;
    if (dict && isIOS && Date.now() - dict.started > 15000) endDictation(dict); // iPhone stops listening on its own
    if (dict) {
      const d = dict;
      if (d.path === path) {
        // Stop: keep what was just said, then make sure it is really finished
        // iPhone ignores stop and keeps the microphone, so let it go right away there
        if (isIOS) { endDictation(d); return; }
        dict = null; markMic(null, false);
        try { d.rec.stop(); } catch (e) { /* ended */ }
        setTimeout(() => endDictation(d), 2000);
        return;
      }
      // A different box: drop the old one and start here right away
      endDictation(d);
    }
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { toast("Dictation isn't available in this browser. Use Chrome or Safari, or the microphone on your phone's keyboard.", true); return; }
    if (!navigator.onLine) { toast("Dictation needs an internet connection on this device. You can still use your keyboard's microphone.", true); return; }
    const rec = new SR();
    const d = { rec, path, started: Date.now() };
    rec.lang = "en-US";
    // iPhone Safari is unreliable with continuous listening: one phrase per tap there
    rec.continuous = !isIOS;
    rec.interimResults = false;
    rec.onresult = (ev) => {
      let said = "";
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        if (!ev.results[i].isFinal) continue;
        said += ev.results[i][0].transcript;
      }
      said = applyTerms(said.trim());
      if (!said) return;
      // Find the box again each time: the screen may have been redrawn
      const ta = $(`textarea[data-path="${CSS.escape(path)}"]`);
      const cur = ta ? ta.value : (state.report ? getPath(state.report, path) : "");
      const next = cur + (cur && !/\s$/.test(cur) ? " " : "") + said;
      if (ta) { ta.value = next; ta.dispatchEvent(new Event("input")); }
      else if (state.report) { setPath(state.report, path, next); scheduleSave(); }
      // iPhone: the phrase is in, so close this session now. Safari often never
      // says it has ended, which used to leave the microphone stuck.
      if (!rec.continuous) endDictation(d);
    };
    rec.onerror = (e) => {
      if (dict === d) { dict = null; markMic(null, false); }
      if (e.error === "not-allowed" || e.error === "service-not-allowed") toast(isIOS ? "Dictation is blocked. On iPhone, turn on Siri & Dictation in Settings and allow the microphone for this site, or use the microphone on the keyboard." : "Allow microphone access to dictate.", true);
      else if (e.error === "network") toast("Dictation needs an internet connection.", true);
      else if (e.error === "audio-capture") toast("The microphone is busy or missing. Wait a second and tap again.", true);
      else if (e.error === "no-speech") toast("Didn't catch that. Tap the microphone and try again.", true);
    };
    rec.onend = () => { if (dict === d) { dict = null; markMic(null, false); } };
    dict = d;
    markMic(path, true);
    try {
      rec.start();
      toast(isIOS ? "Listening… say one phrase. Tap the microphone again for the next one." : "Listening… tap the microphone again to stop.");
    } catch (e) {
      endDictation(d);
      toast(isIOS ? "Couldn't start the microphone. Try again, or use the microphone on the keyboard." : "Couldn't start the microphone. Try again in a moment.", true);
    }
  }

  // =====================================================================
  // Review screen: Edit / Word / PDF / Send (RC-20 to RC-28)
  // =====================================================================
  async function renderReview(id) {
    const r = await S.getReport(id);
    state.report = r;
    if (r.status === "draft") { r.status = "review"; await S.saveReport(r); }
    // Owner answers given in the client portal (saved onto a report that isn't sent yet)
    state.owner = { client: null, approvers: [], approvals: [] };
    try { if ((await loadOwner(r)) && r.status !== "sent") await S.saveReport(r); } catch (e) { /* approvals are extra */ }
    const urls = {};
    for (const ph of R.allPhotos(r)) urls[ph.id] = await S.photoUrl(ph);
    const sends = await S.listSends(r.id);
    // Assigned people this report hasn't been sent to (by email; a mobile counts as reached)
    const sentTo = new Set(sends.map((x) => String(x.sent_to || "").split(/\s/)[0].toLowerCase()));
    const unsentNow = notGettingIt(r, recipientsOf(r).filter((x) => validPhone(x.phone) || emailList(x.email).some((e) => sentTo.has(e.toLowerCase()))));
    const views = r.status === "sent" || r.share_token ? await S.listViews(r.id) : [];
    const partName = (p) => (p === "portal" ? "the client portal" : p ? ((recipientsOf(r).find((x) => x.id === p) || {}).name || "a team copy") + "'s copy" : "the whole report");
    const polished = r.content._polish && Object.keys(r.content._polish).length;
    const sent = r.status === "sent";
    // See (and download) the copy a team member or the landscaper gets
    // (and anyone getting a different kind of report than the client)
    const entry = R.isEntry(r);
    const teamRecs = recipientsOf(r).filter((x) => String(x.name || "").trim() && (x.gets === "mine" || (entry && !ownLayout(r, x))));
    if (state.viewAs && !teamRecs.some((x) => x.id === state.viewAs)) state.viewAs = "";
    const viewRec = teamRecs.find((x) => x.id === state.viewAs);
    const shown = viewRec ? copyFor(r, viewRec) : laidOut(r);
    const asLayout = (x) => (entry && !ownLayout(r, x) && layoutType(r, x.layout) ? ` ${aAn(layoutType(r, x.layout).name)}` : "");
    $("#view").innerHTML = `
      <div class="toolbar">
        <div><span class="eyebrow">${esc(shown.type_name)}</span> ${statusBadge(r.status)}${r.version > 1 ? ` <span class="small muted">version ${r.version}</span>` : ""}</div>
        <div class="btn-row">
          <button class="secondary" id="editBtn" type="button">${sent ? "Edit (new version)" : "← Edit"}</button>
          ${state.settings.ai_polish_enabled && !sent ? `<button class="secondary" id="polishBtn" type="button">✨ Polish Copy</button>` : ""}
          ${polished && !sent ? `<button class="secondary" id="unpolishBtn" type="button">Undo polish</button>` : ""}
          <button class="secondary" id="docxBtn" type="button">Word</button>
          <button class="secondary" id="pdfBtn" type="button">PDF</button>
          ${S.mode === "live" && state.settings.sop_drive_url ? `<button class="secondary" id="driveBtn" type="button" title="${r.content._drive ? "Saved to Drive " + esc(R.niceDate(String(r.content._drive.saved_at).slice(0, 10))) : "Save the PDF and photos to the client's Drive folder"}">${r.content._drive ? "Drive ✓" : "Save to Drive"}</button>` : ""}
          ${driveFolderOf(r) ? `<a class="btn secondary" href="${esc(driveFolderOf(r))}" target="_blank" rel="noopener">Open Drive folder ↗</a>` : ""}
          ${sent ? `<button id="resendBtn" type="button" class="secondary">Send again</button>` : `<button id="sendBtn" type="button">Send</button>`}
        </div>
      </div>
      ${entry ? `<div class="layout-pick"><label>Kind of report</label><div class="seg">${layoutTypes(r).map((t) => `<button type="button" class="${t.id === curLayout(r) ? "" : "secondary"} small" data-layout="${esc(t.id)}" ${sent ? "disabled" : ""} aria-pressed="${t.id === curLayout(r)}">${esc(t.name)}</button>`).join("")}</div>
        <span class="small muted">${sent ? "Sent reports keep their layout. Edit (new version) to change it." : "This is what the client gets. Switch any time: everything you entered fills in the layout you pick."}</span></div>` : ""}
      ${teamRecs.length ? `<div class="view-as"><label for="viewAs">Showing</label><select id="viewAs">
        <option value="">The whole report (client's copy)</option>
        ${teamRecs.map((x) => `<option value="${esc(x.id)}" ${x.id === state.viewAs ? "selected" : ""}>${x.gets === "mine" ? `Only ${esc(x.name)}'s items (${R.itemsFor(r, x.name).length})` : `${esc(x.name)}'s copy`}${esc(asLayout(x))}</option>`).join("")}
      </select><span class="small muted">Word and PDF download what's showing.</span></div>` : ""}
      ${sent ? `<div class="notice">Sent ${esc(new Date(r.sent_at).toLocaleString())} to ${esc(r.sent_to || "")}. Sent reports are locked so we keep exactly what the client received. Editing makes a new version.</div>` : ""}
      <div class="preview-wrap">${R.reportHtml(shown, (p) => urls[p.id] || "")}</div>
      ${r.share_token || views.length || sent ? `<div class="card" style="margin-top:20px"><h2>Report links</h2>
        <p class="small">${r.share_token ? `Links are on${r.content._access_code ? ` and need access code <b class="code-num">${esc(r.content._access_code)}</b>` : ""}.` : "Links are off. Sending again makes new links."}
        ${r.share_token ? `<button type="button" class="ghost small" id="linksOff">Turn off links</button>` : ""}</p>
        ${views.length ? `<p class="small" style="font-weight:600;margin:10px 0 4px">Opened</p>${views.map((v) => `<div class="small" style="padding:5px 0;border-top:1px solid var(--line)">${v.ok ? "Opened" : "<span style=\"color:#A3123A\">Wrong access code</span>"} · ${esc(partName(v.part))} · ${esc(new Date(v.opened_at).toLocaleString())}</div>`).join("")}` : `<p class="small muted">Not opened yet.</p>`}
      </div>` : ""}
      ${approvalCard(r)}
      ${sent && unsentNow.length ? `<div class="notice not-sent" style="margin-top:20px"><b>Not sent to:</b> ${esc(unsentNow.map((x) => `${x.name} (${x.n} item${x.n === 1 ? "" : "s"})`).join(", "))}. ${unsentNow.length === 1 ? "They have items assigned on this report but haven't" : "Each has items assigned on this report but hasn't"} been sent it. Tap <b>Send again</b> to add an email or mobile and send them only their items.</div>` : ""}
      ${sends.length ? `<div class="card" style="margin-top:20px"><h2>Send history</h2>${sends.map((s) => `<div class="small" style="padding:6px 0;border-top:1px solid var(--line)">Version ${s.version} sent to <b>${esc(s.sent_to)}</b> on ${esc(new Date(s.sent_at).toLocaleString())}${s.sent_by_name ? ` by ${esc(s.sent_by_name)}` : ""}</div>`).join("")}</div>` : ""}`;

    $("#editBtn").onclick = async () => {
      if (sent) {
        if (!(await confirmBox("Edit a sent report?", `This makes version ${r.version + 1}. The client keeps what they already received, and the new version needs to be sent again.`, "Make new version"))) return;
        r.version += 1; r.status = "draft";
        await S.saveReport(r);
      }
      location.hash = "#/report/" + r.id;
    };
    if (state.owner.approvals.length) R.addApprovals($(".preview-wrap"), shown, state.owner.approvals, false);
    $("#docxBtn").onclick = () => exportFile(shown, "docx");
    $("#pdfBtn").onclick = () => exportFile(shown, "pdf");
    if ($("#driveBtn")) $("#driveBtn").onclick = async () => {
      const b = $("#driveBtn"); b.disabled = true; b.textContent = "Saving to Drive…";
      const out = await saveToDrive(r);
      if (out.ok) renderReview(r.id); else { b.disabled = false; b.textContent = "Save to Drive"; }
    };
    const va = $("#viewAs");
    if (va) va.onchange = () => { state.viewAs = va.value; renderReview(r.id); };
    $$("[data-layout]").forEach((b) => (b.onclick = async () => {
      const t = layoutType(r, b.dataset.layout);
      if (!t || t.id === curLayout(r)) return;
      setLayout(r, t);
      try { await S.saveReport(r); await renderReview(r.id); } catch (e) { fail(e); }
    }));
    if ($("#sendBtn")) $("#sendBtn").onclick = () => openSend(r);
    if ($("#resendBtn")) $("#resendBtn").onclick = () => openSend(r);
    if ($("#linksOff")) $("#linksOff").onclick = async () => {
      if (!(await confirmBox("Turn off links?", "Everyone's links to this report stop working right away, including copies sent to team members. Use Send again to send new links.", "Turn off links"))) return;
      try { await S.turnOffLinks(r); toast("Links turned off."); renderReview(r.id); } catch (e) { fail(e); }
    };
    if ($("#polishBtn")) $("#polishBtn").onclick = () => runPolish(r);
    if ($("#unpolishBtn")) $("#unpolishBtn").onclick = () => undoPolish(r);
  }

  // The client's Drive folder: from this report's last save, else the client
  function driveFolderOf(r) {
    if (r.content && r.content._drive && r.content._drive.folder_url) return r.content._drive.folder_url;
    const c = (state.clients || []).find((x) => String(x.id) === String(r.client_id));
    return (c && c.drive_folder_url) || "";
  }

  // Save the report's PDF and photos into the client's folder in the HHC
  // Clients shared drive (integrations/sop-drive.gs, the same Web app as
  // SOPs). Runs after each send, and from Save to Drive on the review page.
  async function saveToDrive(r, quiet) {
    const url = state.settings.sop_drive_url;
    if (S.mode !== "live" || !url) return { ok: false };
    try {
      if (!quiet) toast("Saving to Google Drive…");
      const shown = laidOut(r);
      const photos = await X.loadPhotos(shown, S.photoUrl);
      const pdf = await X.buildPdf(shown, photos);
      const pdfB64 = (await X.blobToDataUrl(pdf)).split(",")[1];
      const day = String(r.report_date || new Date().toISOString()).slice(0, 10);
      // The folder is the client; a different property goes in the file names
      const safe = (s) => String(s || "").replace(/[\\/:*?"<>|]+/g, "").replace(/\s+/g, " ").trim();
      const client = safe(r.client_name || r.property);
      const prop = safe(r.property) && safe(r.property).toLowerCase() !== client.toLowerCase() ? safe(r.property) : "";
      const base = [client || "Client", prop, safe(r.type_name), r.report_date].filter(Boolean).join(" - ");
      const list = [];
      for (const s of r.sections) {
        (((r.content[s.key] || {}).items) || []).forEach((it, n) => R.photosOf(it).forEach((ph, k) => {
          if (!ph || !ph.path) return;
          const what = String(it.text || it.note || "").split("\n")[0].replace(/[\\/:*?"<>|#%]+/g, "").trim().slice(0, 60);
          list.push({ path: ph.path, name: `${day}${prop ? " " + prop : ""} ${s.title} ${n + 1}${k ? "-" + (k + 1) : ""}${what ? " " + what : ""}.jpg` });
        }));
      }
      const links = await S.photoLinks(list.map((p) => p.path));
      const body = {
        action: "report", token: await S.token(), client: client, base, pdf: pdfB64,
        photo_folder: [day, prop, safe(r.type_name) || "Report"].filter(Boolean).join(" - "), photos: list.filter((p) => links[p.path]).map((p) => ({ name: p.name, url: links[p.path] })),
      };
      const res = await fetch(url, { method: "POST", body: JSON.stringify(body) });
      let out; try { out = await res.json(); } catch (e) { throw new Error("Google didn't answer as expected."); }
      if (!out.ok) throw new Error(/Unknown|base|name/i.test(out.error || "") ? "The Drive script needs updating to save reports. See integrations/sop-drive.gs." : out.error);
      r.content._drive = { folder_url: out.folder_url, pdf_url: out.pdf_url, saved_at: new Date().toISOString() };
      await S.saveReport(r);
      if (r.client_id && out.folder_url) {
        const c = (state.clients || []).find((x) => String(x.id) === String(r.client_id));
        if (!c || c.drive_folder_url !== out.folder_url) {
          try { await S.setClientDrive(r.client_id, out.folder_url); if (c) c.drive_folder_url = out.folder_url; } catch (e) { console.warn("Client Drive link not saved", e); }
        }
      }
      toast(`Saved to Drive: ${out.folder_name}${out.photos_saved ? `, ${out.photos_saved} photo${out.photos_saved > 1 ? "s" : ""}` : ""}${out.photos_failed ? ` (${out.photos_failed} couldn't be copied)` : ""}`);
      return { ok: true };
    } catch (e) {
      toast("Couldn't save to Google Drive: " + S.friendlyError(e), true);
      return { ok: false };
    }
  }

  async function exportFile(r, kind) {
    try {
      toast(kind === "pdf" ? "Making the PDF…" : "Making the Word file…");
      const photos = await X.loadPhotos(r, S.photoUrl);
      const blob = kind === "pdf" ? await X.buildPdf(r, photos) : await X.buildDocx(r, photos);
      X.download(blob, `${R.fileBase(r)}.${kind}`);
      toast("Downloaded " + R.fileBase(r) + "." + kind);
    } catch (e) { fail(e); }
  }

  // --- AI polish (RC-19) ---------------------------------------------------
  function textFields(r) {
    const out = [];
    for (const s of r.sections) {
      const c = r.content[s.key] || {};
      if (s.kind === "notes" && String(c.text || "").trim()) out.push({ id: `sec:${s.key}:text`, section: s.title, label: s.title, text: c.text });
      for (const [n, it] of (c.items || []).entries()) {
        for (const f of ["text", "recommendation", "note"]) {
          if (String(it[f] || "").trim()) out.push({ id: `item:${s.key}:${it.id}:${f}`, section: s.title, label: `${s.title} ${n + 1} · ${f === "text" ? (s.kind === "priorities" ? "Priority" : s.kind === "punchlist" ? "Task" : "Observation") : f[0].toUpperCase() + f.slice(1)}`, text: it[f] });
        }
      }
    }
    return out;
  }
  async function runPolish(r) {
    const fields = textFields(r);
    if (!fields.length) { toast("There's no text to polish yet.", true); return; }
    const { m, close } = modal(`<h2>Polish Copy</h2><p class="muted">Cleaning up grammar and tone. Facts, plant names, numbers, timing and treatments stay exactly as written…</p>`, { wide: true });
    let out;
    try { out = await S.polish(fields.map((f) => ({ id: f.id, text: f.text }))); } catch (e) { close(); fail(e); return; }
    const byId = new Map(out.map((o) => [o.id, o.text]));
    const changed = fields.filter((f) => byId.has(f.id) && byId.get(f.id).trim() !== f.text.trim());
    if (!changed.length) { close(); toast("Your wording already reads well. Nothing to change."); return; }
    m.innerHTML = `
      <h2>Polish Copy</h2>
      <p class="small muted">Tick what you want to keep. Facts are never changed. If a suggestion changes a number or name, it is left out automatically.${S.mode === "demo" ? " <b>Demo mode:</b> this only tidies spacing, capitals and full stops." : ""}</p>
      ${changed.map((f) => `
        <div class="cmp">
          <label class="cmp-head"><input type="checkbox" data-keep="${esc(f.id)}" checked> ${esc(f.label)}</label>
          <div><div class="small" style="font-weight:600">Your words</div><div class="before">${esc(f.text)}</div></div>
          <div><div class="small" style="font-weight:600;color:var(--green)">Polished</div><div class="after">${esc(byId.get(f.id))}</div></div>
        </div>`).join("")}
      <div class="btn-row" style="justify-content:flex-end"><button class="secondary" data-cancel>Cancel</button><button data-apply>Use ticked changes</button></div>`;
    $("[data-cancel]", m).onclick = close;
    $("[data-apply]", m).onclick = async () => {
      r.content._polish = r.content._polish || {};
      for (const cb of $$("[data-keep]", m)) {
        if (!cb.checked) continue;
        const f = changed.find((x) => x.id === cb.dataset.keep);
        if (!(f.id in r.content._polish)) r.content._polish[f.id] = f.text; // keep the original for Undo
        setPath(r, f.id, byId.get(f.id));
      }
      try { await S.saveReport(r); close(); toast("Polished wording applied."); renderReview(r.id); } catch (e) { fail(e); }
    };
  }
  async function undoPolish(r) {
    const orig = r.content._polish || {};
    const ids = Object.keys(orig);
    const fields = new Map(textFields(r).map((f) => [f.id, f]));
    const { m, close } = modal(`
      <h2>Undo polish</h2>
      <p class="small muted">Tick the sections to put back to your original words.</p>
      ${ids.map((id) => `<div class="cmp"><label class="cmp-head"><input type="checkbox" data-undo="${esc(id)}" checked> ${esc((fields.get(id) || {}).label || id)}</label>
        <div><div class="small" style="font-weight:600">Now</div><div class="before">${esc(getPath(r, id))}</div></div>
        <div><div class="small" style="font-weight:600">Your original</div><div class="after">${esc(orig[id])}</div></div></div>`).join("")}
      <div class="btn-row" style="justify-content:flex-end"><button class="secondary" data-cancel>Cancel</button><button data-apply>Put back ticked</button></div>`, { wide: true });
    $("[data-cancel]", m).onclick = close;
    $("[data-apply]", m).onclick = async () => {
      for (const cb of $$("[data-undo]", m)) if (cb.checked) { setPath(r, cb.dataset.undo, orig[cb.dataset.undo]); delete orig[cb.dataset.undo]; }
      try { await S.saveReport(r); close(); toast("Original wording restored."); renderReview(r.id); } catch (e) { fail(e); }
    };
  }

  // --- Send to client (RC-26, RC-27) --------------------------------------
  function emailText(r, message) {
    const first = String(r.contact_name || "").trim().split(/\s+/)[0];
    const sig = R.signatureLines(r.consultant).join("\n");
    return `Subject: Property Report · ${r.property || r.client_name}\n\n${first ? `Hi ${first},` : "Hello,"}\n\nYour ${r.type_name} for ${r.property || r.client_name} is ready.\n\n${message ? message + "\n\n" : ""}[ View your report ]  (opens in your browser, with Download and Print)\n\n${sig}`;
  }
  const validEmail = (v) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(v || "").trim());
  // One box can hold several addresses (commas, semicolons or spaces between them),
  // so the same report can go to several people at once
  const emailList = (v) => String(v || "").split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean);
  const validEmails = (v) => { const l = emailList(v); return l.length > 0 && l.every(validEmail); };
  const emailsText = (v) => emailList(v).join(", ");
  const phoneDigits = (v) => String(v || "").replace(/[^\d+]/g, "");
  const validPhone = (v) => phoneDigits(v).replace(/\D/g, "").length >= 10;
  // The text message: short, with the link (no attachment, so it always goes through)
  function smsBody(r, d, message) {
    const first = String(d.name || "").trim().split(/\s+/)[0];
    const property = r.property || r.client_name;
    const what = d.mine
      ? `here ${d.n === 1 ? "is the item" : `are the ${d.n || ""} items`.replace("  ", " ")} assigned to you from the ${d.type_name || r.type_name} for ${property}`
      : `here is ${d.extra ? "the" : "your"} ${d.type_name || r.type_name} for ${property}`;
    const from = (r.consultant && r.consultant.name) || "";
    const lock = r.content._access_code ? "\nIt's private: you'll need the 6-digit access code we've given you." : "";
    const priv = new URL("privacy.html", d.link).href;
    return `Hi${first ? " " + first : ""}, ${what}:\n${d.link}${lock}${message ? "\n\n" + message : ""}\n\n${from ? from + ", " : ""}Harmony Horticulture\nHow we keep it private: ${priv}`;
  }
  // "?&body=" works in Messages on both iPhone and Android
  const smsHref = (phone, body) => `sms:${phoneDigits(phone)}?&body=${encodeURIComponent(body)}`;
  function sentScreen(r, done, message) {
    const emailed = done.filter((d) => d.email);
    // Who has items on this report but got nothing (no email or mobile, or not ticked)
    const left = notGettingIt(r, done.map((d) => ({ name: d.name, email: d.email, phone: d.phone })));
    const { m: m2, close: c2 } = modal(`<h2>Report ready</h2>
      ${emailed.length ? `<p>${S.mode === "demo" ? "In demo mode nothing is emailed." : `Emailed to ${esc(emailed.map((d) => d.name || d.email).join(", "))}.`}</p>` : ""}
      ${left.length ? `<div class="notice not-sent"><b>Not sent to:</b> ${esc(left.map((x) => `${x.name} (${x.n} item${x.n === 1 ? "" : "s"})`).join(", "))}. ${left.length === 1 ? "They have" : "Each has"} items assigned on this report but no email or mobile was used. Tap <b>Send again</b> on the report to add them.</div>` : ""}
      ${r.content._access_code ? `<div class="notice code-notice">🔒 Access code: <b class="code-num">${esc(r.content._access_code)}</b><br><span class="small">Send it to each person once, separately from the link: tap <b>Email code</b> or <b>Text code</b> below, or call them. Their phone remembers it after the first time.</span></div>` : ""}
      ${done.some((d) => d.phone) ? `<p><b>To text it:</b> tap <b>Text</b> next to each person. Messages opens with their link typed in; tap send there.</p>` : ""}
      <ul class="sent-list">${done.map((d, i) => `<li><b>${esc(d.name || d.email || d.phone)}</b>${d.extra ? "" : " (client)"}: ${esc(d.what)}${d.email ? ` · emailed` : ""}
        <div class="small muted sent-to">${esc([d.email, d.phone ? `mobile ${d.phone}` : ""].filter(Boolean).join(" · "))}</div>
        <div class="btn-row sent-acts">
          ${d.phone ? `<a class="btn" data-sms="${i}" href="${esc(smsHref(d.phone, smsBody(r, d, message)))}">Text ${esc(String(d.name || "").split(" ")[0] || "them")}</a>` : ""}
          ${d.phone && r.content._access_code ? `<a class="btn secondary" data-tcode="${i}" href="${esc(smsHref(d.phone, `Your Harmony Horticulture report access code: ${r.content._access_code}`))}">Text code</a>` : ""}
          ${d.email && r.content._access_code ? `<button type="button" class="secondary" data-ecode="${i}">Email code</button>` : ""}
          ${navigator.share ? `<button type="button" class="secondary small" data-shr="${i}">Share link</button>` : ""}
          <button type="button" class="secondary small" data-copy="${i}">Copy link</button>
          <a class="small" href="${esc(d.link)}" target="_blank" rel="noopener">open what they see</a>
        </div></li>`).join("")}</ul>
      <div class="btn-row" style="justify-content:flex-end"><button data-ok>Done</button></div>`);
    const texted = new Set();
    $$("[data-sms]", m2).forEach((a) => (a.onclick = () => {
      const d = done[+a.dataset.sms];
      if (texted.has(d)) return;
      texted.add(d);
      S.logText({ report: r, to: d.phone, message, items_for: d.mine ? d.name : "", extra: d.extra }).catch(() => {});
      a.textContent = "Texted ✓ (tap to open again)";
    }));
    // With Twilio connected, the code texts itself; otherwise Text code stays a tap
    if (r.content._access_code && S.mode === "live") (async () => {
      for (const a of $$("[data-tcode]", m2)) {
        const d = done[+a.dataset.tcode];
        try {
          await S.textCode({ report: r, phone: d.phone });
          const tag = document.createElement("span");
          tag.className = "small code-sent"; tag.textContent = "✓ Code texted automatically";
          a.replaceWith(tag);
        } catch (e) {
          if (/sms_not_set_up/.test(e.message)) return; // not connected yet: keep the buttons
          toast(e.message, true);
        }
      }
    })();
    $$("[data-ecode]", m2).forEach((b) => (b.onclick = async () => {
      const d = done[+b.dataset.ecode];
      b.disabled = true; b.textContent = "Sending…";
      try {
        for (const one of emailList(d.email)) await S.emailCode({ report: r, to: one, greet: d.name === "the client" ? "" : String(d.name || "").trim().split(/\s+/)[0] });
        b.textContent = "Code emailed ✓";
        toast(S.mode === "demo" ? "In demo mode nothing is emailed." : `Access code emailed to ${d.email}.`);
      } catch (e) { b.disabled = false; b.textContent = "Email code"; fail(e); }
    }));
    $$("[data-shr]", m2).forEach((b) => (b.onclick = () => { const d = done[+b.dataset.shr]; navigator.share({ title: `${r.type_name} · ${r.property || r.client_name}`, text: smsBody(r, d, message).replace(d.link, "").trim(), url: d.link }).catch(() => {}); }));
    $$("[data-copy]", m2).forEach((b) => (b.onclick = async () => {
      const d = done[+b.dataset.copy];
      try { await navigator.clipboard.writeText(d.link); toast("Link copied. Paste it into a text or email."); } catch { prompt("Copy this link:", d.link); }
    }));
    $("[data-ok]", m2).onclick = () => { c2(); renderReview(r.id); };
  }
  // People with items assigned to them on this report who won't get it:
  // nobody under Who gets this report covers their name with an email or
  // mobile. The consultant who wrote it is left out (they're copied on
  // every email). Assigning an item never sends it on its own.
  function notGettingIt(r, list) {
    const reach = (list || recipientsOf(r)).filter((x) => String(x.name || "").trim() && (validEmails(x.email) || validPhone(x.phone)));
    const author = String((r.consultant || {}).name || "").trim();
    const seen = new Set(), out = [];
    for (const s of r.sections) if (R.ASSIGNABLE.includes(s.kind)) for (const it of (r.content[s.key].items || [])) {
      for (const a of R.assignees(it.assigned)) {
        const k = a.trim().toLowerCase();
        if (!k || seen.has(k)) continue;
        seen.add(k);
        if (author && R.assignedTo({ assigned: a }, author)) continue;
        if (reach.some((x) => R.assignedTo({ assigned: a }, x.name))) continue;
        const n = R.itemsFor(r, a).length;
        if (n) out.push({ name: a.trim(), n });
      }
    }
    return out;
  }
  function openSend(r, keep = {}) {
    const recs = recipientsOf(r).filter((x) => String(x.name || x.email || x.phone || "").trim());
    const count = (x) => (x.gets === "mine" ? R.itemsFor(r, x.name).length : null);
    const how = (x) => [x.email ? esc(emailsText(x.email)) : "", x.phone ? `text ${esc(x.phone)}` : ""].filter(Boolean).join(" · ");
    const missing = notGettingIt(r);
    // Also anyone on Who gets this report with no email or mobile yet
    for (const x of recs) if (String(x.name || "").trim() && !validEmails(x.email) && !validPhone(x.phone) && !missing.some((y) => R.assignedTo({ assigned: y.name }, x.name))) missing.push({ name: x.name.trim(), n: count(x), whole: x.gets !== "mine" });
    const { m, close } = modal(`
      <h2>Send report</h2>
      ${missing.length ? `<aside class="send-miss">
        <p class="send-h">Not getting this report</p>
        <p class="hint" style="margin:-2px 0 10px">These people are on this report but nothing will be sent to them. Add an email or mobile number and tap Add: they're ticked below, and they're saved so this client's next reports go to them too. People with items assigned get only their items.</p>
        ${missing.map((x, i) => {
          const p = personByName(x.name);
          return `<div class="miss-row" data-miss="${i}"><div class="miss-who"><b>${esc(x.name)}</b> · ${x.whole ? "the whole report" : `${x.n} item${x.n === 1 ? "" : "s"}`} · <span class="muted">no email or mobile</span></div>
            <input type="text" inputmode="email" data-missto value="${esc((p && p.email) || "")}" placeholder="Email or mobile" autocomplete="off" aria-label="Email or mobile for ${esc(x.name)}">
            <button type="button" class="small" data-missadd>Add</button></div>`;
        }).join("")}
        <div class="error-text" id="sMissErr"></div>
      </aside>` : ""}
      <div class="send-sec">
        <label class="check send-who send-main"><input type="checkbox" id="sClientOn" ${r.contact_email || r.content._contact_phone || !recs.length ? "checked" : ""}> <span><b>Client</b> · the whole report${R.isEntry(r) ? ` ${esc(aAn(r.type_name))}` : ""}</span></label>
        <div class="field"><label for="sTo">Email</label><input id="sTo" type="email" multiple value="${esc(r.contact_email)}" placeholder="owner@example.com"><div class="hint">For more than one person, separate the emails with commas.</div></div>
        <div class="grid2">
          <div class="field"><label for="sName">Greet them as</label><input id="sName" value="${esc(r.contact_name)}" placeholder="First name"></div>
          <div class="field"><label for="sPhone">Mobile <span class="opt">(optional)</span></label><input id="sPhone" type="tel" inputmode="tel" value="${esc(r.content._contact_phone || "")}" placeholder="480-555-0123"></div>
        </div>
      </div>
      <div class="send-sec">
        <p class="send-h">Also send to</p>
        ${recs.length ? recs.map((x) => {
          const n = count(x);
          const ok = (validEmails(x.email) || validPhone(x.phone)) && n !== 0;
          return `<label class="check send-who"><input type="checkbox" data-rec="${esc(x.id)}" ${ok ? "checked" : "disabled"}>
            <span><b>${esc(x.name || x.email || x.phone)}</b> · ${n == null ? "the whole report" : `only their items (${n})`}${R.isEntry(r) && !ownLayout(r, x) && layoutType(r, x.layout) ? ` ${esc(aAn(layoutType(r, x.layout).name))}` : ""}<br>
            <span class="small muted">${how(x) || "No email or mobile yet: add one at the top of this window"}${n === 0 ? " · nothing is assigned to them" : ""}</span></span></label>`;
        }).join("") : `<p class="hint">No one else is on this report. To add a property manager, team member or the landscaper for every send, use <b>Who gets this report</b> when editing.</p>`}
      </div>
      <div class="send-sec">
        <p class="send-h">Anyone else?</p>
        <p class="hint" style="margin:-2px 0 10px">A one-off copy, for example for an HOA manager. It isn't saved on the report.</p>
        <div class="field"><label for="sMore">Email</label><input id="sMore" type="email" multiple placeholder="Add emails, separated by commas"></div>
        ${R.isEntry(r) ? `<div class="field"><label for="sMoreAs">They get</label><select id="sMoreAs"><option value="">Same report as the client</option>${layoutTypes(r).filter((t) => t.id !== curLayout(r)).map((t) => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join("")}</select></div>` : ""}
      </div>
      <div class="code-box">
        <label class="check"><input type="checkbox" id="sCodeOn" ${r.content._access_code ? "checked" : ""}> <span><b>Require an access code to open it</b><br><span class="small muted">For clients with privacy or NDA concerns. Everyone on this report uses the same 6-digit code, and it stays the same on this client's future reports.</span></span></label>
        <div id="sCodeRow" class="code-row ${r.content._access_code ? "" : "hidden"}"><span class="small">Code:</span> <b id="sCode" class="code-num">${esc(r.content._access_code || "")}</b> <button type="button" class="ghost small" id="sCodeNew">New code</button></div>
      </div>
      <p class="hint">Anyone with an email gets it by email, and every address in a box gets the same copy. Anyone with a mobile number gets a <b>Text</b> button on the next screen: it opens Messages on your phone with their link typed in, so you just tap send.</p>
      ${textArea("send:message", "", { placeholder: "A personal note (optional)", rows: 3, fmt: false, label: "Personal message (goes to everyone)" })}
      <p class="small" style="font-weight:600;margin-bottom:4px">What the client gets</p>
      <div class="email-preview" id="sPrev"></div>
      <p class="hint">Replies go to ${esc(r.consultant.email || "you")}. Every email is copied to ${esc(r.consultant.email || "you")}, Kasey and accounting, so everyone sees replies and questions.${S.mode === "demo" ? " Demo mode: nothing is emailed; you'll get the links to try." : ""}</p>
      <div id="sErr" class="error-text"></div>
      <div class="btn-row" style="justify-content:flex-end;margin-top:12px"><button class="secondary" data-cancel>Cancel</button><button data-send>Send Report</button></div>`);
    const newCode = () => String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, "0");
    let code = r.content._access_code || "";
    $("#sCodeOn", m).onchange = (e) => {
      if (e.target.checked && !code) code = newCode();
      $("#sCode", m).textContent = code;
      $("#sCodeRow", m).classList.toggle("hidden", !e.target.checked);
    };
    $("#sCodeNew", m).onclick = () => { code = newCode(); $("#sCode", m).textContent = code; };
    const msg = $("textarea", m);
    const upd = () => { $("#sPrev", m).textContent = emailText({ ...r, contact_name: $("#sName", m).value }, msg.value.trim()); };
    msg.oninput = upd; $("#sName", m).oninput = upd; upd();
    $("[data-mic]", m).onclick = (e) => toggleDictation(e.currentTarget);
    $("[data-cancel]", m).onclick = close;
    // Put back what was typed when the window reopens after adding someone
    if (keep.message) { msg.value = keep.message; upd(); }
    if (keep.more) $("#sMore", m).value = keep.more;
    if (keep.clientOn === false) $("#sClientOn", m).checked = false;
    $$("[data-missadd]", m).forEach((b) => (b.onclick = async () => {
      const row = b.closest("[data-miss]");
      const who = missing[+row.dataset.miss];
      const v = $("[data-missto]", row).value.trim();
      const isEmail = validEmails(v), isPhone = !isEmail && validPhone(v);
      if (!isEmail && !isPhone) { $("#sMissErr", m).textContent = `Enter an email or a mobile number for ${who.name}.`; return; }
      // Fill in someone already on the list without contact details, or add them
      const all = recipientsOf(r);
      let rec = all.find((x) => String(x.name || "").trim() && R.assignedTo({ assigned: who.name }, x.name));
      if (!rec) { const p = personByName(who.name); rec = { id: recId(), name: p ? p.full_name : who.name, email: "", gets: "mine" }; all.push(rec); }
      if (isEmail) rec.email = emailsText(v); else rec.phone = v;
      b.disabled = true;
      try { await S.saveReport(r); } catch (e) { b.disabled = false; $("#sMissErr", m).textContent = S.friendlyError(e); return; }
      const state = { message: msg.value, more: $("#sMore", m).value, clientOn: $("#sClientOn", m).checked };
      close(); openSend(r, state);
    }));
    let warned = false;
    $("[data-send]", m).onclick = async (ev) => {
      const clientOn = $("#sClientOn", m).checked;
      const to = emailsText($("#sTo", m).value);
      const cPhone = $("#sPhone", m).value.trim();
      const extras = $$("[data-rec]", m).filter((c) => c.checked).map((c) => recs.find((x) => x.id === c.dataset.rec));
      if (clientOn && to && !validEmails(to)) { $("#sErr", m).textContent = emailList(to).length > 1 ? "One of the client emails doesn't look right. Put commas between them." : "That client email doesn't look right."; return; }
      if (clientOn && cPhone && !validPhone(cPhone)) { $("#sErr", m).textContent = "That client mobile number doesn't look right."; return; }
      if (clientOn && !to && !cPhone) { $("#sErr", m).textContent = "Enter the client's email or mobile number, or untick Client."; return; }
      const more = emailsText($("#sMore", m).value);
      const moreAs = $("#sMoreAs", m) ? $("#sMoreAs", m).value : "";
      if (more && !validEmails(more)) { $("#sErr", m).textContent = emailList(more).length > 1 ? "One of the emails under Anyone else doesn't look right. Put commas between them." : "The email under Anyone else doesn't look right."; return; }
      if (!clientOn && !extras.length && !more) { $("#sErr", m).textContent = "Tick at least one person to send to, or add an email under Anyone else."; return; }
      // Someone with assigned items isn't getting it: check before sending
      // (the second tap on Send Report sends anyway)
      const left = notGettingIt(r, extras);
      if (left.length && !warned) {
        warned = true;
        $("#sErr", m).textContent = `${left.map((x) => `${x.name} (${x.n} item${x.n === 1 ? "" : "s"})`).join(", ")} ${left.length === 1 ? "has" : "have"} items assigned but won't get this report. Add them at the top or tick them under Also send to, or tap Send Report again to send without them.`;
        return;
      }
      const btn = ev.currentTarget;
      btn.disabled = true; btn.textContent = "Sending…";
      const message = msg.value.trim();
      const done = [];
      try {
        if ($("#sCodeOn", m).checked && code) r.content._access_code = code; else delete r.content._access_code;
        if (clientOn) { r.contact_email = to; r.contact_name = $("#sName", m).value.trim(); if (cPhone) r.content._contact_phone = cPhone; else delete r.content._contact_phone; }
        await S.saveReport(r);
        const photos = await X.loadPhotos(r, S.photoUrl);
        // A copy to open from the email: a PDF plus the report with photos built in
        const share = async (rep, part) => {
          const pdf = await X.buildPdf(rep, photos, { link: await S.shareLink(r, part) });
          const snap = JSON.parse(JSON.stringify(rep));
          delete snap.content._polish; delete snap.content._recipients; delete snap.content._contact_phone; delete snap.content._access_code;
          if (snap.content._visit) { delete snap.content._visit.entry_id; delete snap.content._visit.entry_hours; }
          for (const s of snap.sections) if (s.kind === "punchlist" && snap.content[s.key]) {
            const map = await X.mapImage(snap.content[s.key].items, null, snap.content._punchSort);
            if (map) snap.content[s.key].mapImage = map.dataUrl;
          }
          for (const s of snap.sections) for (const it of ((snap.content[s.key] || {}).items || [])) {
            const embed = (ph) => (ph && photos.get(ph.id) ? { id: ph.id, w: ph.w, h: ph.h, dataUrl: photos.get(ph.id).dataUrl } : ph);
            if (it.photo) it.photo = embed(it.photo);
            if (it.more && it.more.length) it.more = it.more.map(embed);
          }
          const json = new Blob([JSON.stringify({ report: snap, file_name: R.fileBase(rep), sent_at: new Date().toISOString() })], { type: "application/json" });
          const files = [["report.pdf", pdf, "application/pdf"], ["report.json", json, "application/json"]];
          if (!part) files.push([`version-${r.version}.pdf`, pdf, "application/pdf"]);
          return S.shareReport(r, files, part);
        };
        let fullLink = null;
        const whole = async () => fullLink || (fullLink = await share(laidOut(r), null));
        if (clientOn) {
          const link = await whole();
          for (const one of emailList(to)) await S.sendReport({ report: r, to: one, message });
          done.push({ name: $("#sName", m).value.trim() || "the client", email: to, phone: cPhone, what: "the whole report", link, extra: false });
        }
        for (const x of extras) {
          btn.textContent = `Sending to ${x.name || x.email || x.phone}…`;
          const email = validEmails(x.email) ? emailsText(x.email) : "";
          const each = async (payload) => { for (const one of emailList(email)) await S.sendReport({ ...payload, to: one }); };
          const phone = validPhone(x.phone) ? x.phone : "";
          if (x.gets === "mine") {
            const copy = copyFor(r, x);
            const link = await share(copy, x.id);
            const n = R.itemsFor(r, x.name).length;
            await each({ report: r, message, greet: x.name, part: x.id, items_for: x.name, item_count: n, extra: true, type_name: copy.type_name });
            done.push({ name: x.name, email, phone, what: "their items", mine: true, n, link, extra: true, type_name: copy.type_name });
          } else if (R.isEntry(r) && !ownLayout(r, x)) {
            // The whole report, as a different kind of report than the client's
            const copy = copyFor(r, x);
            const link = await share(copy, x.id);
            await each({ report: r, message, greet: x.name, part: x.id, extra: true, type_name: copy.type_name });
            done.push({ name: x.name, email, phone, what: `the whole report ${aAn(copy.type_name)}`, link, extra: true, type_name: copy.type_name });
          } else {
            const link = await whole();
            await each({ report: r, message, greet: x.name, extra: true });
            done.push({ name: x.name, email, phone, what: "the whole report", link, extra: true });
          }
        }
        // One-off addresses typed under "Anyone else?"
        if (more) {
          btn.textContent = "Sending to the extra emails…";
          if (moreAs) {
            const rec = { id: recId(), name: "", gets: "all", layout: moreAs };
            const copy = copyFor(r, rec);
            const link = await share(copy, rec.id);
            for (const one of emailList(more)) await S.sendReport({ report: r, to: one, message, greet: "", part: rec.id, extra: true, type_name: copy.type_name });
            done.push({ name: more, email: more, phone: "", what: `the whole report ${aAn(copy.type_name)}`, link, extra: true, type_name: copy.type_name });
          } else {
            const link = await whole();
            for (const one of emailList(more)) await S.sendReport({ report: r, to: one, message, greet: "", extra: true });
            done.push({ name: more, email: more, phone: "", what: "the whole report", link, extra: true });
          }
        }
        close();
        sentScreen(r, done, message);
        // Keep a copy in the client's Drive folder (in the background)
        saveToDrive(r, true);
      } catch (e) {
        btn.disabled = false; btn.textContent = "Send Report";
        $("#sErr", m).textContent = (done.length ? `Sent to ${done.map((d) => d.name || d.email).join(", ")}, then stopped: ` : "") + S.friendlyError(e);
      }
    };
  }

  // =====================================================================
  // Profile (RC-04)
  // =====================================================================
  function renderProfile(firstTime) {
    const p = state.me;
    $("#view").innerHTML = `
      <div class="page-head"><div><p class="eyebrow">${firstTime ? "Welcome" : "Your details"}</p><h1>Profile</h1></div></div>
      ${firstTime ? `<div class="notice">Before your first report, please add your name, title and credentials. They appear as your signature on every report.</div>` : ""}
      <div class="card">
        <div class="grid2">
          <div class="field"><label for="pName">Name <span class="req">*</span></label><input id="pName" value="${esc(p.full_name)}"></div>
          <div class="field"><label for="pEmail">Email</label><input id="pEmail" value="${esc(p.email)}" disabled><div class="hint">Clients' replies come to this address.</div></div>
          <div class="field"><label for="pTitle">Title <span class="req">*</span></label><input id="pTitle" value="${esc(p.title || "")}" placeholder="e.g. Horticulture Consultant"></div>
          <div class="field"><label for="pCred">Credentials</label><input id="pCred" value="${esc(p.credentials || "")}" placeholder="e.g. ISA Certified Arborist"></div>
          <div class="field"><label for="pPhone">Phone (optional)</label><input id="pPhone" value="${esc(p.phone || "")}"></div>
        </div>
        <p class="small" style="font-weight:600;margin-bottom:6px">Your signature on reports</p>
        <div class="sig-preview" id="sigPrev"></div>
        <div id="pErr" class="error-text"></div>
        <div class="btn-row" style="margin-top:16px"><button id="pSave">Save profile</button></div>
      </div>`;
    const vals = () => ({ full_name: $("#pName").value.trim(), title: $("#pTitle").value.trim(), credentials: $("#pCred").value.trim(), phone: $("#pPhone").value.trim() });
    const prev = () => {
      const v = vals();
      $("#sigPrev").innerHTML = R.signatureLines({ name: v.full_name, title: v.title, credentials: v.credentials, email: p.email, phone: v.phone }).map((l, i) => `<div class="${i === 0 ? "n" : ""}">${esc(l)}</div>`).join("");
    };
    $$("#view input").forEach((i) => (i.oninput = prev)); prev();
    $("#pSave").onclick = async () => {
      const v = vals();
      if (!v.full_name || !v.title) { $("#pErr").textContent = "Please add your name and title."; return; }
      try {
        await S.updateMyProfile(v);
        Object.assign(state.me, v);
        $("#whoName").textContent = v.full_name;
        toast("Profile saved. New reports will use it.");
        if (firstTime) go("dashboard");
      } catch (e) { fail(e); }
    };
  }

  // =====================================================================
  // Team: invite-only access (RC-02)
  // =====================================================================
  // =====================================================================
  // Clients: add one, or paste many from a spreadsheet
  // =====================================================================
  // Reads pasted rows: tab separated (copied from a spreadsheet) or commas.
  // Columns: Client name, Contact name, Contact email, Property (all but the name optional).
  function parseClientRows(text) {
    const rows = [];
    for (const raw of String(text || "").split(/\r?\n/)) {
      if (!raw.trim()) continue;
      const cells = raw.includes("\t") ? raw.split("\t") : csvCells(raw);
      const [name, contact_name, contact_email, property] = cells.map((x) => String(x || "").trim());
      if (!name || /^(client|customer|name)( name)?$/i.test(name)) continue; // skip a header row
      rows.push({ name, contact_name: contact_name || "", contact_email: firstEmail(contact_email), properties: [property || name] });
    }
    return rows;
  }
  function csvCells(line) {
    const out = []; let cur = "", q = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (q) { if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
      else if (ch === '"') q = true; else if (ch === ",") { out.push(cur); cur = ""; } else cur += ch;
    }
    out.push(cur);
    return out;
  }

  async function renderClients() {
    state.clients = await S.listClients();
    const q = state.clientQuery || "";
    const list = state.clients.filter((c) => !q || c.name.toLowerCase().includes(q.toLowerCase()) || String(c.contact_name || "").toLowerCase().includes(q.toLowerCase()));
    $("#view").innerHTML = `
      <div class="page-head"><div><p class="eyebrow">Admin</p><h1>Clients</h1></div></div>
      <div class="card">
        <h2>Add a client</h2>
        <p class="small muted">Clients are shared with the Time Tracker, so a new client shows up there too. To update the whole list from QuickBooks, use Lists → Clients in the <a href="${esc((window.HH_CONFIG && window.HH_CONFIG.TIME_TRACKER_URL) || "https://harmony-horticulture.github.io/time-tracker/")}">Time Tracker</a>.</p>
        <div class="grid4">
          <div class="field"><label for="ncName">Client name</label><input id="ncName" placeholder="e.g. Smith Residence"></div>
          <div class="field"><label for="ncContact">Contact name</label><input id="ncContact"></div>
          <div class="field"><label for="ncEmail">Contact email</label><input id="ncEmail" type="email"></div>
          <div class="field"><label for="ncProp">Property (optional)</label><input id="ncProp" placeholder="Same as client name"></div>
        </div>
        <button type="button" id="ncAdd">Add client</button>
      </div>
      <div class="card">
        <h2>Add many at once</h2>
        <p class="small muted">Copy rows from a spreadsheet and paste them here, or type one client per line with commas. Columns in this order: <b>Client name, Contact name, Contact email, Property</b>. Only the name is required. Names already in the list are skipped.</p>
        <textarea id="bulkRows" rows="6" placeholder="Smith Residence, Jane Smith, jane@example.com&#10;Lopez Estate, Carlos Lopez, carlos@example.com, Lopez Estate - Guest House"></textarea>
        <div class="btn-row" style="margin-top:10px"><button type="button" class="secondary" id="bulkCheck">Check</button><button type="button" id="bulkAdd">Add these clients</button></div>
        <div id="bulkOut" class="small" style="margin-top:8px"></div>
      </div>
      <div class="card">
        <h2>All clients <span class="small muted">(${state.clients.length})</span></h2>
        <input id="clQuery" placeholder="Search clients" value="${esc(q)}" style="margin-bottom:10px">
        <p class="small muted"><b>Drive folder</b> opens the client's folder in 1 HHC Clients. It fills in by itself the first time one of their reports saves to Drive, or tap <b>+ Drive link</b> and paste the folder's address.</p>
        <p class="small muted">Tick <b>NDA</b> for a client with a confidentiality agreement: their report photos never go in the marketing photo library, and their reports should always have an access code.</p>
        <div class="rlist">${list.slice(0, 300).map((c) => `<div class="row cl-row"><div><div class="t">${esc(c.name)}${c.active === false ? ' <span class="small muted">(inactive)</span>' : ""}</div>
          <div class="m">${esc([c.contact_name, c.contact_email].filter(Boolean).join(" · ") || "No contact yet")}</div></div>
          <span class="cl-acts">${c.drive_folder_url ? `<a class="btn secondary small" href="${esc(c.drive_folder_url)}" target="_blank" rel="noopener">Drive folder ↗</a>` : ""}<button type="button" class="secondary small" data-drive="${esc(c.id)}" title="${c.drive_folder_url ? "Change the Drive folder link" : "Paste the client's Drive folder link"}">${c.drive_folder_url ? "Edit" : "+ Drive link"}</button>
          <label class="check small"><input type="checkbox" data-nda="${esc(c.id)}" ${c.nda ? "checked" : ""}> NDA</label></span></div>`).join("") || `<p class="small muted">No clients match.</p>`}</div>
        ${list.length > 300 ? `<p class="small muted">Showing the first 300. Search to narrow it down.</p>` : ""}
      </div>`;
    $$("[data-nda]").forEach((b) => (b.onchange = async () => {
      const c = state.clients.find((x) => String(x.id) === b.dataset.nda);
      try { await S.updateClient(c.id, { nda: b.checked }); c.nda = b.checked; toast(b.checked ? `${c.name} is NDA: their photos are kept out of the marketing library.` : `${c.name} is no longer NDA.`); }
      catch (e) { b.checked = !b.checked; fail(e); }
    }));
    $$("[data-drive]").forEach((b) => (b.onclick = () => {
      const c = state.clients.find((x) => String(x.id) === b.dataset.drive);
      const { m, close } = modal(`<h2>Drive folder for ${esc(c.name)}</h2>
        <p class="small muted">Open the client's folder in Google Drive (1 HHC Clients), copy the address from the browser bar, and paste it here.</p>
        <div class="field"><label for="dfUrl">Folder link</label><input id="dfUrl" type="url" placeholder="https://drive.google.com/drive/folders/…" value="${esc(c.drive_folder_url || "")}"></div>
        <div class="btn-row" style="justify-content:flex-end">${c.drive_folder_url ? `<button class="secondary" data-clear style="margin-right:auto">Remove link</button>` : ""}<button class="secondary" data-no>Cancel</button><button data-yes>Save</button></div>`);
      const put = async (url) => {
        if (url && !/^https:\/\/drive\.google\.com\//.test(url)) { toast("Paste a Google Drive folder link (it starts with https://drive.google.com/).", true); return; }
        try { await S.setClientDrive(c.id, url); c.drive_folder_url = url || null; close(); toast(url ? `Drive folder saved for ${c.name}.` : `Drive link removed for ${c.name}.`); await renderClients(); }
        catch (e) { fail(e); }
      };
      $("[data-yes]", m).onclick = () => put($("#dfUrl", m).value.trim());
      $("[data-no]", m).onclick = close;
      const cl = $("[data-clear]", m); if (cl) cl.onclick = () => put("");
      $("#dfUrl", m).focus();
    }));
    const qi = $("#clQuery");
    qi.oninput = () => { clearTimeout(state.clientQT); state.clientQT = setTimeout(async () => { state.clientQuery = qi.value; await renderClients(); const n = $("#clQuery"); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 250); };
    $("#ncAdd").onclick = async () => {
      const name = $("#ncName").value.trim();
      if (!name) { toast("Enter the client name.", true); return; }
      if (state.clients.some((c) => [c.name, c.qb_name].some((x) => x && x.toLowerCase() === name.toLowerCase()))) { toast("There's already a client with that name.", true); return; }
      const email = $("#ncEmail").value.trim();
      if (email && !firstEmail(email)) { toast("That email doesn't look right.", true); return; }
      try {
        await S.addClient({ name, contact_name: $("#ncContact").value.trim(), contact_email: firstEmail(email), properties: [$("#ncProp").value.trim() || name] });
        toast(`${name} added.`); await renderClients();
      } catch (e) { fail(e); }
    };
    const check = () => {
      const rows = parseClientRows($("#bulkRows").value);
      const have = new Set(state.clients.flatMap((c) => [c.name, c.qb_name].filter(Boolean).map((x) => x.toLowerCase())));
      const seen = new Set();
      const fresh = [], skipped = [];
      for (const r of rows) {
        const k = r.name.toLowerCase();
        if (have.has(k) || seen.has(k)) skipped.push(r.name); else { seen.add(k); fresh.push(r); }
      }
      $("#bulkOut").innerHTML = rows.length
        ? `<b>${fresh.length}</b> new client${fresh.length === 1 ? "" : "s"} to add${skipped.length ? `, ${skipped.length} skipped because the name is already there (${esc(skipped.slice(0, 5).join(", "))}${skipped.length > 5 ? "…" : ""})` : ""}.
           ${fresh.slice(0, 5).map((r) => `<div class="muted">${esc(r.name)}${r.contact_name ? " · " + esc(r.contact_name) : ""}${r.contact_email ? " · " + esc(r.contact_email) : ""}</div>`).join("")}${fresh.length > 5 ? `<div class="muted">and ${fresh.length - 5} more</div>` : ""}`
        : "Nothing to add yet.";
      return fresh;
    };
    $("#bulkCheck").onclick = () => check();
    $("#bulkAdd").onclick = async () => {
      const fresh = check();
      if (!fresh.length) return;
      if (!(await confirmBox("Add these clients?", `${fresh.length} new client${fresh.length === 1 ? "" : "s"} will be added. They also show up in the Time Tracker.`, "Add them"))) return;
      try { await S.addClients(fresh); toast(`${fresh.length} client${fresh.length === 1 ? "" : "s"} added.`); await renderClients(); } catch (e) { fail(e); }
    };
  }

  // =====================================================================
  // Client logins (admin): who can sign in to the client portal, see that
  // client's sent reports and approve items
  // =====================================================================
  async function renderClientLogins() {
    let logins = [];
    try { logins = await S.listClientLogins(); } catch (e) { fail(new Error("Client logins aren't set up yet: run supabase/14_client_portal.sql in Supabase.")); }
    const byId = new Map(state.clients.map((c) => [c.id, c]));
    const portal = S.appUrl() + "portal.html";
    const ago = (t) => (t ? new Date(t).toLocaleDateString() : "Not yet");
    $("#view").innerHTML = `
      <div class="page-head"><div><p class="eyebrow">Admin</p><h1>Client logins</h1></div></div>
      <div class="card">
        <h2>Give a client a login</h2>
        <p class="small muted">They get a branded email with a button to sign in (no password). In the portal they see every report sent to that client, newest first, download the PDFs, and approve or decline items marked <b>Approval required</b>. They never see drafts, other clients or team copies. Add the same email to more than one client if one person owns several properties.</p>
        <div class="grid4">
          <div class="field"><label for="clClient">Client</label><input id="clClient" placeholder="Type 2 or more letters of the client name" autocomplete="off"><div id="clResults"></div></div>
          <div class="field"><label for="clName">Their name</label><input id="clName" placeholder="e.g. Jane Smith"></div>
          <div class="field"><label for="clEmail">Their email</label><input id="clEmail" type="email"></div>
          <div class="field" style="padding-top:28px"><button type="button" id="clSend" style="width:100%">Send invitation</button></div>
        </div>
        <p class="small">Clients sign in at <b>${esc(portal)}</b>. <a href="${esc(portal)}" target="_blank" rel="noopener">Preview the portal ↗</a> shows you what a client sees (you stay signed in as yourself).</p>
      </div>
      <div class="card"><h2>Who has a login <span class="small muted">(${logins.length})</span></h2>
        ${logins.length ? `<div class="table-wrap"><table>
        <thead><tr><th>Name</th><th>Email</th><th>Client</th><th>Last visit</th><th>Access</th><th></th></tr></thead>
        <tbody>${logins.map((x) => `<tr>
          <td>${esc(x.full_name || "")}</td><td>${esc(x.email)}</td><td>${esc((byId.get(x.client_id) || {}).name || "")}</td>
          <td>${esc(ago(x.last_seen_at))}</td>
          <td><label class="small"><input type="checkbox" data-clactive="${esc(x.id)}" ${x.active ? "checked" : ""}> On</label></td>
          <td><div class="btn-row"><button type="button" class="ghost small" data-clresend="${esc(x.id)}" ${x.active ? "" : "disabled"}>Send link again</button><a class="btn ghost small" href="${esc(portal)}?preview=${esc(x.client_id)}" target="_blank" rel="noopener">Preview ↗</a></div></td></tr>`).join("")}</tbody>
        </table></div>` : `<p class="small muted">No client logins yet.</p>`}
      </div>`;
    // Client search: the same branded type-to-search list as on a report.
    // Clients that already have a sent report (something to see in the
    // portal) are listed first.
    let sentNames = new Set();
    try { sentNames = new Set((await S.listReports()).filter((x) => x.status === "sent").map((x) => (x.client_name || "").toLowerCase())); } catch (e) { /* list still works */ }
    const choosable = state.clients.filter((c) => c.active !== false && !/^Admin - /.test(c.name));
    let chosen = null;
    const pick = () => chosen;
    const cIn = $("#clClient"), cRes = $("#clResults");
    const choose = (c) => {
      chosen = c; cIn.value = c.name; cRes.innerHTML = "";
      if (!$("#clName").value.trim()) $("#clName").value = c.contact_name || "";
      if (!$("#clEmail").value.trim()) $("#clEmail").value = firstEmail(c.contact_email);
    };
    const showResults = () => {
      const q = cIn.value.trim().toLowerCase();
      if (chosen && chosen.name.toLowerCase() !== q) chosen = null;
      const withReports = choosable.filter((c) => sentNames.has(c.name.toLowerCase()));
      let groups;
      if (q.length < 2) groups = withReports.length ? [["Clients with sent reports", withReports]] : [];
      else {
        const hits = choosable.filter((c) => c.name.toLowerCase().includes(q) || (c.properties || []).some((p) => p.toLowerCase().includes(q)));
        const a = hits.filter((c) => sentNames.has(c.name.toLowerCase())), b = hits.filter((c) => !sentNames.has(c.name.toLowerCase())).slice(0, 30);
        groups = [a.length ? ["Have sent reports", a] : null, b.length ? [a.length ? "No reports sent yet" : "", b] : null].filter(Boolean);
        if (!hits.length) { cRes.innerHTML = `<div class="results"><div class="none">No client with that name. Add them under Admin > Clients first.</div></div>`; return; }
      }
      if (!groups.length) { cRes.innerHTML = ""; return; }
      cRes.innerHTML = `<div class="results">${groups.map(([g, list]) => `${g ? `<div class="group">${esc(g)}</div>` : ""}${list.map((c) => `<button type="button" data-clpick="${c.id}">${esc(c.name)}</button>`).join("")}`).join("")}</div>`;
      $$("[data-clpick]", cRes).forEach((b) => (b.onmousedown = (e) => { e.preventDefault(); choose(choosable.find((c) => String(c.id) === b.dataset.clpick)); }));
    };
    cIn.oninput = showResults;
    cIn.onfocus = showResults;
    cIn.onblur = () => setTimeout(() => { cRes.innerHTML = ""; }, 150);
    $("#clSend").onclick = async () => {
      const c = pick();
      const email = $("#clEmail").value.trim(), full_name = $("#clName").value.trim();
      if (!c) { toast("Pick a client from the list.", true); return; }
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { toast("Enter a valid email.", true); return; }
      const b = $("#clSend"); b.disabled = true; b.textContent = "Sending…";
      try {
        await S.inviteClient({ client_id: c.id, email, full_name });
        toast(S.mode === "demo" ? `${full_name || email} added (demo mode skips the email).` : `Invitation sent to ${email}.`);
        await renderClientLogins();
      } catch (e) { fail(e); b.disabled = false; b.textContent = "Send invitation"; }
    };
    $$("[data-clactive]").forEach((cb) => (cb.onchange = async () => {
      try { await S.updateClientLogin(+cb.dataset.clactive, { active: cb.checked }); toast(cb.checked ? "Access turned on." : "Access turned off. They can't see any reports now."); await renderClientLogins(); } catch (e) { fail(e); }
    }));
    $$("[data-clresend]").forEach((b) => (b.onclick = async () => {
      const x = logins.find((y) => String(y.id) === b.dataset.clresend);
      b.disabled = true;
      try { await S.inviteClient({ client_id: x.client_id, email: x.email, full_name: x.full_name }); toast(`Sign-in link sent to ${x.email}.`); } catch (e) { fail(e); }
      b.disabled = false;
    }));
  }

  async function renderTeam() {
    const [people, invites] = await Promise.all([S.listPeople(), S.listInvitations()]);
    $("#view").innerHTML = `
      <div class="page-head"><div><p class="eyebrow">Admin</p><h1>Team</h1></div></div>
      <div class="card">
        <h2>Invite someone</h2>
        <p class="small muted">They get an email with a link to set their password, then fill in their profile. Only invited people can get in. The same login works in the Time Tracker.</p>
        <div class="grid4">
          <div class="field"><label for="ivName">Name</label><input id="ivName"></div>
          <div class="field"><label for="ivEmail">Email</label><input id="ivEmail" type="email"></div>
          <div class="field"><label for="ivRole">Role</label><select id="ivRole"><option value="consultant">Consultant</option><option value="technician">Technician</option><option value="admin">Admin</option><option value="marketing">Marketing (photo library only)</option></select></div>
          <div class="field" style="padding-top:28px"><button type="button" id="ivSend" style="width:100%">Send invitation</button></div>
        </div>
        ${invites.length ? `<p class="small"><b>Waiting to accept:</b> ${invites.map((i) => `${esc(i.full_name || i.email)} (${esc(i.email)}, ${esc(i.role)})`).join("; ")}</p>` : ""}
      </div>
      <div class="card"><div class="table-wrap"><table>
        <thead><tr><th>Name</th><th>Email</th><th>Title</th><th>Role</th><th>Active</th></tr></thead>
        <tbody>${people.map((p) => `<tr>
          <td>${esc(p.full_name)}</td><td>${esc(p.email)}</td><td>${esc([p.title, p.credentials].filter(Boolean).join(", "))}</td>
          <td><select data-role="${esc(p.id)}" ${p.id === state.me.id ? "disabled" : ""}><option value="consultant" ${p.role === "consultant" ? "selected" : ""}>Consultant</option><option value="technician" ${p.role === "technician" ? "selected" : ""}>Technician</option><option value="admin" ${p.role === "admin" ? "selected" : ""}>Admin</option><option value="marketing" ${p.role === "marketing" ? "selected" : ""}>Marketing</option></select></td>
          <td><input type="checkbox" data-active="${esc(p.id)}" ${p.active ? "checked" : ""} ${p.id === state.me.id ? "disabled" : ""}></td></tr>`).join("")}</tbody>
      </table></div></div>`;
    $("#ivSend").onclick = async () => {
      const email = $("#ivEmail").value.trim(), full_name = $("#ivName").value.trim(), role = $("#ivRole").value;
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { toast("Enter a valid email.", true); return; }
      try { await S.invite({ email, full_name, role }); toast(S.mode === "demo" ? `${full_name || email} added (demo mode skips the email).` : `Invitation sent to ${email}.`); renderTeam(); } catch (e) { fail(e); }
    };
    $$("[data-role]").forEach((s) => (s.onchange = async () => { try { await S.updatePerson(s.dataset.role, { role: s.value }); toast("Role updated."); } catch (e) { fail(e); } }));
    $$("[data-active]").forEach((c) => (c.onchange = async () => { try { await S.updatePerson(c.dataset.active, { active: c.checked }); toast(c.checked ? "Access turned on." : "Access turned off."); } catch (e) { fail(e); } }));
  }

  // =====================================================================
  // Settings: AI polish switch, dictation words, report types (RC-08, RC-18, RC-19)
  // =====================================================================
  async function renderSettings() {
    state.settings = await S.getSettings();
    state.types = await S.listReportTypes();
    const st = state.settings;
    $("#view").innerHTML = `
      <div class="page-head"><div><p class="eyebrow">Admin</p><h1>Settings</h1></div></div>
      <div class="card">
        <h2>AI polish</h2>
        <p class="small muted">Adds a “Polish Copy” button on the review screen that tidies grammar and tone. It is told never to add, remove or change facts, diagnoses, treatments, timing or quantities, and any suggestion that changes a number is dropped. Consultants see every change and can keep, edit or undo it. It's off until you decide you're comfortable with it.</p>
        <label class="check"><input type="checkbox" id="aiOn" ${st.ai_polish_enabled ? "checked" : ""}> Turn on AI polish</label>
      </div>
      <div class="card">
        <h2>Dictation word list</h2>
        <p class="small muted">Fixes for words dictation often gets wrong. One per line: what it hears, then <b>=&gt;</b>, then how to write it.</p>
        <textarea id="terms" rows="5" placeholder="acer palmer tum => Acer palmatum">${esc((st.dictation_terms || []).map((t) => `${t.heard} => ${t.write}`).join("\n"))}</textarea>
        <div class="btn-row" style="margin-top:10px"><button id="termsSave" type="button">Save word list</button></div>
      </div>
      <div class="card">
        <h2>Punch list map</h2>
        <p class="small muted">Shows a satellite map with numbered pins at the top of punch lists. Paste the Mapbox public token here (it starts with <b>pk.</b>, from account.mapbox.com). Leave it empty to turn the map off.</p>
        <input id="mapToken" placeholder="pk.…" value="${esc(st.map_token || "")}" autocomplete="off" spellcheck="false">
        <div class="btn-row" style="margin-top:10px"><button id="mapSave" type="button">Save map key</button></div>
      </div>
      <div class="card">
        <h2>Report types</h2>
        <p class="small muted">Changes apply to new reports only. Reports already started keep their sections.</p>
        <div id="typeList">${state.types.map((t) => `
          <div class="rlist"><div class="row" data-edittype="${esc(t.id)}"><div><div class="t">${esc(t.name)}${t.active === false ? ' <span class="small muted">(hidden)</span>' : ""}</div><div class="m">${t.sections.map((s) => esc(s.title)).join(" · ")}</div></div><button class="secondary small" type="button">Edit</button></div></div>`).join("")}</div>
        <div class="btn-row" style="margin-top:10px"><button id="addType" type="button">+ Add report type</button></div>
      </div>`;
    $("#aiOn").onchange = async () => {
      try { await S.saveSettings({ ai_polish_enabled: $("#aiOn").checked }); state.settings.ai_polish_enabled = $("#aiOn").checked; toast($("#aiOn").checked ? "AI polish is on." : "AI polish is off."); } catch (e) { fail(e); }
    };
    $("#mapSave").onclick = async () => {
      const v = $("#mapToken").value.trim();
      if (v && !/^pk\.[A-Za-z0-9._-]{20,}$/.test(v)) { toast("That doesn't look like a Mapbox public token. It starts with pk.", true); return; }
      try { await S.saveSettings({ map_token: v }); state.settings.map_token = v; R.setMapToken(v); toast(v ? "Map key saved. Punch lists now show the map." : "Map turned off."); } catch (e) { fail(e); }
    };
    $("#termsSave").onclick = async () => {
      const terms = $("#terms").value.split("\n").map((l) => l.split("=>").map((x) => x.trim())).filter((p) => p.length === 2 && p[0] && p[1]).map(([heard, write]) => ({ heard, write }));
      try { await S.saveSettings({ dictation_terms: terms }); state.settings.dictation_terms = terms; toast("Word list saved."); } catch (e) { fail(e); }
    };
    $$("[data-edittype]").forEach((row) => (row.onclick = () => editType(state.types.find((t) => t.id === row.dataset.edittype))));
    $("#addType").onclick = () => editType({ name: "", description: "", sort_order: state.types.length + 1, active: true, sections: [{ key: "", title: "Overview", kind: "notes", help: "" }] });
  }

  function editType(t) {
    t = JSON.parse(JSON.stringify(t));
    const KINDS = [["notes", "Notes"], ["observations", "Observations (photo + recommendation)"], ["photos", "Photos with notes"], ["priorities", "Priorities (3 tiers)"], ["punchlist", "Punch list (compact table: photo, task, priority, assigned to, status)"]];
    const { m, close } = modal(`<div id="te"></div>`, { wide: true });
    const draw = () => {
      $("#te", m).innerHTML = `
        <h2>${t.id ? "Edit report type" : "New report type"}</h2>
        <div class="field"><label for="tName">Name</label><input id="tName" value="${esc(t.name)}"></div>
        <div class="field"><label for="tDesc">Short description</label><input id="tDesc" value="${esc(t.description || "")}"></div>
        <p class="small" style="font-weight:600">Sections, in order</p>
        ${t.sections.map((s, i) => `<div class="sec-edit">
          <input data-stitle="${i}" value="${esc(s.title)}" placeholder="Section title">
          <select data-skind="${i}">${KINDS.map(([k, l]) => `<option value="${k}" ${s.kind === k ? "selected" : ""}>${esc(l)}</option>`).join("")}</select>
          <div class="item-tools"><button type="button" data-sup="${i}" ${i === 0 ? "disabled" : ""}>↑</button><button type="button" data-sdown="${i}" ${i === t.sections.length - 1 ? "disabled" : ""}>↓</button><button type="button" data-sdel="${i}">✕</button></div>
        </div>`).join("")}
        <button type="button" class="secondary small" id="sAdd">+ Add section</button>
        <label class="check" style="margin-top:14px;display:flex"><input type="checkbox" id="tActive" ${t.active !== false ? "checked" : ""}> Show as a kind of report</label>
        <div id="tErr" class="error-text"></div>
        <div class="btn-row" style="justify-content:flex-end;margin-top:12px"><button class="secondary" data-cancel>Cancel</button><button data-save>Save</button></div>`;
      const sync = () => {
        t.name = $("#tName", m).value; t.description = $("#tDesc", m).value; t.active = $("#tActive", m).checked;
        $$("[data-stitle]", m).forEach((el) => (t.sections[el.dataset.stitle].title = el.value));
        $$("[data-skind]", m).forEach((el) => (t.sections[el.dataset.skind].kind = el.value));
      };
      $("#sAdd", m).onclick = () => { sync(); t.sections.push({ key: "", title: "", kind: "notes", help: "" }); draw(); };
      $$("[data-sdel]", m).forEach((b) => (b.onclick = () => { sync(); t.sections.splice(Number(b.dataset.sdel), 1); draw(); }));
      $$("[data-sup]", m).forEach((b) => (b.onclick = () => { sync(); const i = Number(b.dataset.sup); [t.sections[i - 1], t.sections[i]] = [t.sections[i], t.sections[i - 1]]; draw(); }));
      $$("[data-sdown]", m).forEach((b) => (b.onclick = () => { sync(); const i = Number(b.dataset.sdown); [t.sections[i + 1], t.sections[i]] = [t.sections[i], t.sections[i + 1]]; draw(); }));
      $("[data-cancel]", m).onclick = close;
      $("[data-save]", m).onclick = async () => {
        sync();
        t.name = t.name.trim();
        t.sections = t.sections.filter((s) => s.title.trim());
        if (!t.name) { $("#tErr", m).textContent = "Give the report type a name."; return; }
        if (!t.sections.length) { $("#tErr", m).textContent = "Add at least one section."; return; }
        t.sections.forEach((s) => {
          let k = s.key || s.title.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "section";
          while (used.has(k)) k += "_2";
          used.add(k); s.key = k;
        });
        try { await S.saveReportType(t); close(); toast("Report type saved."); renderSettings(); } catch (e) { $("#tErr", m).textContent = S.friendlyError(e); }
      };
    };
    draw();
  }

  // =====================================================================
  // Start up
  // =====================================================================
  async function boot() {
    try {
      const me = await S.getCurrentProfile();
      if (!me) {
        // A client's sign-in link lands here: clients go to their portal
        if (S.mode === "live" && (await S.hasSession())) { location.replace("portal.html"); return; }
        state.me = null; renderSignIn(); return;
      }
      if (!me.active) { await S.signOut(); renderSignIn("Your access has been turned off. Ask an admin."); return; }
      if (me.needs_password) { renderSetPassword(); return; }
      state.me = me;
      const [clients, types, settings, people] = await Promise.all([S.listClients(), S.listReportTypes(), S.getSettings(), S.listPeople().catch(() => [])]);
      state.clients = clients; state.types = types; state.settings = settings; state.people = people || [];
      R.setMapToken(settings.map_token);
      // When they first open the app (once per visit), admins land on their
      // start page: the dashboard unless they picked All apps or Reports
      // under My dashboard (17_my_dashboard.sql)
      if (isAdmin() && S.mode !== "demo" && !location.hash.replace(/^#\/?/, "")) {
        let seen = true; try { seen = !!sessionStorage.getItem("hh-dash-seen"); } catch (e) { /* private mode */ }
        const startPage = me.start_page || "dashboard";
        if (!seen && startPage !== "reports") {
          try { sessionStorage.setItem("hh-dash-seen", "1"); } catch (e) { /* private mode */ }
          location.replace(startPage === "home" ? "home.html" : "dashboard.html"); return;
        }
      }
      renderShell();
      onRoute();
    } catch (e) {
      fail(e);
      renderSignIn();
    }
  }

  S.onAuthChange((event) => {
    if (event === "SIGNED_OUT") { state.me = null; renderSignIn(); }
    else if (event === "SIGNED_IN" || event === "PASSWORD_RECOVERY" || event === "USER_UPDATED") { if (!state.me || event !== "SIGNED_IN") boot(); }
  });
  $("#signOutBtn").onclick = $("#signOutBtnMobile").onclick = async () => { await flushSave(); await S.signOut(); location.hash = ""; };
  $("#resetDemoBtn").onclick = async () => {
    if (!(await confirmBox("Reset demo data?", "This puts the sample reports back and removes anything you made in demo mode.", "Reset"))) return;
    state.report = null; state.dirty = false;
    await S.resetDemo(); await boot(); go("dashboard");
  };
  boot();
})();
