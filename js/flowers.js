// =====================================================================
// Flower season planner (admins): every client's seasonal flower job in
// one place, replacing the estimates and tally spreadsheets.
//  - Season page: each client's job with flats, cost, client price and
//    profit; season totals; copy a past season to start the next one
//  - Job page: property map (aerial view with a numbered pin and photos
//    for each bed or pot), plants (flats worked out from plants needed), labor, materials, QuickBooks estimate lines, and
//    ordered / used for leftovers and actual cost
//  - Order list: every plant and material across the season, by client
//  - Branded Excel download of the season
// The math is in js/flower-calc.js (same rules as the estimates workbook).
// Tables: supabase/09_flower_planner.sql. Sample: flowers.html?demo
// =====================================================================
(function () {
  const cfg = window.HH_CONFIG || {};
  const params = new URLSearchParams(location.search);
  const DEMO = params.has("demo") || !(cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY);
  const TT = cfg.TIME_TRACKER_URL || "https://harmony-horticulture.github.io/time-tracker/";
  const C = window.FlowerCalc;
  const SEED = window.HH_FLOWER_SEED || { season: "", jobs: [] };
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const money = (n) => (n < 0 ? "-$" : "$") + Math.abs(n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const money0 = (n) => "$" + Math.round(n || 0).toLocaleString("en-US");
  const pct = (n) => Math.round((n || 0) * 100) + "%";
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const nice = (iso) => {
    if (!iso) return "";
    const [y, m, d] = String(iso).slice(0, 10).split("-").map(Number);
    return new Date(y, m - 1, d).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  };
  const loaded = {};
  function loadScript(src) {
    if (!loaded[src]) loaded[src] = new Promise((res, rej) => { const s = document.createElement("script"); s.src = src; s.onload = res; s.onerror = () => rej(new Error("Couldn't load " + src)); document.head.appendChild(s); });
    return loaded[src];
  }
  function loadCss(href) {
    if (!loaded[href]) loaded[href] = new Promise((res) => { const l = document.createElement("link"); l.rel = "stylesheet"; l.href = href; l.onload = res; l.onerror = res; document.head.appendChild(l); });
    return loaded[href];
  }
  // Photos are shrunk before upload so they load quickly on a phone
  async function shrinkPhoto(file, MAX) {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = () => reject(new Error(`${file.name} isn't a photo this browser can open.`)); i.src = url; });
      const k = Math.min(1, MAX / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement("canvas");
      c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      const g = c.getContext("2d"); g.fillStyle = "#FFFFFF"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
      return await new Promise((resolve) => c.toBlob(resolve, "image/jpeg", 0.82));
    } finally { URL.revokeObjectURL(url); }
  }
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
    if (/flower_jobs|flower_settings/.test(msg) && /does not exist|Could not find/.test(msg)) return "The flower planner isn't set up in Supabase yet. Run supabase/09_flower_planner.sql.";
    if (/row-level security|permission denied/i.test(msg)) return "You don't have permission to do that.";
    if (/Failed to fetch|NetworkError/i.test(msg)) return "Can't reach the server. Check your connection and try again.";
    return msg;
  }
  const fail = (e) => { console.warn(e); toast(friendly(e), true); };

  // A job row from the database <-> the job object the screens use
  const toJob = (row) => ({ ...(row.data || {}), id: row.id, season: row.season, client_id: row.client_id, client_name: row.client_name, status: row.status, install_date: row.install_date || "", updated_at: row.updated_at, updated_by_name: row.updated_by_name });
  const toRow = (j) => {
    const { id, season, client_id, client_name, status, install_date, updated_at, updated_by_name, ...data } = j;
    return { id, season, client_id: client_id || null, client_name, status: status || "Draft", install_date: install_date || null, data };
  };
  const blankJob = (season, name) => ({ id: uid(), season, client_name: name || "", client_id: null, status: "Draft", install_date: "", address: "", qb_estimate: "", plants: [], labor: [], materials: [], locations: [], notes: "" });

  // =====================================================================
  // Data
  // =====================================================================
  function liveStore() {
    const sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true } });
    const ok = (res) => { if (res.error) throw new Error(res.error.message); return res.data; };
    return {
      sb,
      async me() {
        const { data } = await sb.auth.getSession();
        if (!data.session) return null;
        return ok(await sb.from("profiles").select("id, email, full_name, role, active").eq("id", data.session.user.id).single());
      },
      async signIn(email, password) { ok(await sb.auth.signInWithPassword({ email, password })); },
      async signOut() { await sb.auth.signOut(); },
      async jobs() { return ok(await sb.from("flower_jobs").select("*").order("install_date", { ascending: true, nullsFirst: false })).map(toJob); },
      async save(job, by) { ok(await sb.from("flower_jobs").upsert({ ...toRow(job), updated_by_name: by })); },
      async saveMany(jobs, by) { ok(await sb.from("flower_jobs").insert(jobs.map((j) => ({ ...toRow(j), updated_by_name: by })))); },
      async remove(id) { ok(await sb.from("flower_jobs").delete().eq("id", id)); },
      async settings() { const r = await sb.from("report_settings").select("flower_settings").eq("id", 1).maybeSingle(); return r.error || !r.data ? null : r.data.flower_settings; },
      async saveSettings(s) { ok(await sb.from("report_settings").update({ flower_settings: s }).eq("id", 1)); },
      async clients() { const r = await sb.from("clients").select("id, name, properties").eq("active", true).order("name"); return r.error ? [] : r.data; },
      async materials() { const r = await sb.from("materials").select("name, unit, price, cost").eq("active", true).order("name"); return r.error ? [] : r.data; },
      // Bed and pot photos: private folder, admins only (supabase/16_flower_photos.sql)
      async uploadPhoto(blob) { const path = `${uid()}.jpg`; ok(await sb.storage.from("flower-photos").upload(path, blob, { contentType: "image/jpeg", upsert: false })); return path; },
      async photoUrls(paths) {
        if (!paths.length) return {};
        const { data, error } = await sb.storage.from("flower-photos").createSignedUrls(paths, 3600);
        if (error) throw new Error(error.message);
        const out = {}; (data || []).forEach((d) => { if (d.signedUrl) out[d.path] = d.signedUrl; }); return out;
      },
    };
  }
  function demoStore() {
    const KEY = "hh-flowers-demo-v1", PKEY = "hh-flowers-demo-photos";
    let demoPhotos = {};
    try { demoPhotos = JSON.parse(localStorage.getItem(PKEY) || "{}"); } catch (e) { demoPhotos = {}; }
    let db;
    try { db = JSON.parse(localStorage.getItem(KEY) || "null"); } catch (e) { db = null; }
    if (!db) db = { jobs: SEED.jobs.map((j) => ({ ...clone(j), id: uid(), season: SEED.season })), settings: null };
    const save = () => { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { /* private mode */ } };
    save();
    return {
      async me() { return { full_name: "Demo Admin", role: "admin", active: true }; },
      async signIn() {}, async signOut() { localStorage.removeItem(KEY); },
      async jobs() { return clone(db.jobs); },
      async save(job) { const i = db.jobs.findIndex((j) => j.id === job.id); if (i >= 0) db.jobs[i] = clone(job); else db.jobs.push(clone(job)); save(); },
      async saveMany(jobs) { jobs.forEach((j) => db.jobs.push(clone(j))); save(); },
      async remove(id) { db.jobs = db.jobs.filter((j) => j.id !== id); save(); },
      async settings() { return db.settings; },
      async saveSettings(s) { db.settings = s; save(); },
      async clients() { return SEED.jobs.map((j, i) => ({ id: i + 1, name: j.client_name + " Residence", properties: [j.address] })).concat([{ id: 900, name: "Admin - Kasey Harman", properties: [] }, { id: 901, name: "Test Client", properties: [] }, { id: 902, name: "Anderson Residence", properties: ["1200 Oak Lane"] }]); },
      async uploadPhoto(blob) {
        const url = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(blob); });
        const path = "demo-" + uid(); demoPhotos[path] = url;
        try { localStorage.setItem(PKEY, JSON.stringify(demoPhotos)); } catch (e) { /* full: kept until the page closes */ }
        return path;
      },
      async photoUrls(paths) { const o = {}; paths.forEach((x) => { if (demoPhotos[x]) o[x] = demoPhotos[x]; }); return o; },
      async materials() { return [{ name: "Mirimichi", unit: "bag", cost: 70 }, { name: "Omni Seed Cover / Compost", unit: "bag", cost: 5.4 }, { name: "MitoGro", unit: "lb", cost: 90 }, { name: "Watering can", unit: "each", cost: 15 }]; },
    };
  }
  const S = DEMO ? demoStore() : liveStore();
  const state = { me: null, jobs: [], settings: null, clients: [], materials: [], season: "", dirty: new Set() };
  const myName = () => (state.me && (state.me.full_name || state.me.email)) || "";
  const sett = () => C.settingsWith(state.settings);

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
  async function start() {
    try {
      state.me = await S.me();
      if (!state.me) return showAuth();
      if (!state.me.active) return showAuth("Your account is switched off. Ask an admin.");
      if (state.me.role !== "admin") return showAuth("The flower and garden planner is for admins.");
      [state.jobs, state.settings, state.clients, state.materials] = await Promise.all([S.jobs(), S.settings().catch(() => null), S.clients(), S.materials()]);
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
    const q = DEMO ? "?demo" : "";
    const tt = esc(TT);
    $("#sideNav").innerHTML = `<a class="nav-link" href="home.html${q}">All apps</a>
      <a class="nav-link" href="dashboard.html${q}">Dashboard</a>
      <a class="nav-link" href="leads.html${q}">Leads</a>
      <a class="nav-link active" href="flowers.html${q}#">Flower and garden planner</a>
      <a class="nav-link" href="statements.html${q}">Statement check</a>
      <a class="nav-link" href="index.html${q}">Reports</a>
      <a class="nav-link" href="sops.html${q}">SOPs</a>
      <a class="nav-link" href="${tt}">Time Tracker</a>`;
    $("#bottomNav").innerHTML = `<a class="nav-link" href="dashboard.html${q}">Dashboard</a><a class="nav-link active" href="flowers.html${q}#">Flowers</a><a class="nav-link" href="flowers.html${q}#order">Order list</a><a class="nav-link" href="leads.html${q}">Leads</a><a class="nav-link" href="home.html${q}">All apps</a>`;
    const out = async () => { await S.signOut(); location.reload(); };
    $("#signOutBtn").onclick = out;
    $("#signOutBtnMobile").onclick = out;
    const seasons = seasonList();
    state.season = sessionStorage.getItem("hh-flower-season") || seasons[0] || "";
    if (!seasons.includes(state.season)) state.season = seasons[0] || "";
    route();
  }
  window.addEventListener("hashchange", () => route());
  window.addEventListener("beforeunload", (e) => { if (state.dirty.size) { flush(); e.preventDefault(); e.returnValue = ""; } });

  // Seasons newest first: "Spring 2027" after "Fall 2026"
  function seasonKey(s) {
    const m = String(s).match(/(spring|summer|fall|autumn|winter)\s+(\d{4})/i);
    if (!m) return String(s);
    return m[2] + ({ spring: 1, summer: 2, fall: 3, autumn: 3, winter: 4 }[m[1].toLowerCase()]);
  }
  const seasonList = () => [...new Set(state.jobs.map((j) => j.season))].sort((a, b) => seasonKey(b).localeCompare(seasonKey(a)));
  const seasonJobs = () => state.jobs.filter((j) => j.season === state.season).sort((a, b) => (a.install_date || "9999").localeCompare(b.install_date || "9999") || a.client_name.localeCompare(b.client_name));
  function nextSeason(s) {
    const m = String(s || "").match(/(spring|fall)\s+(\d{4})/i);
    if (!m) { const y = new Date().getFullYear(); return new Date().getMonth() < 6 ? `Fall ${y}` : `Spring ${y + 1}`; }
    return /spring/i.test(m[1]) ? `Fall ${m[2]}` : `Spring ${Number(m[2]) + 1}`;
  }

  function route() {
    flush();
    window.scrollTo(0, 0);
    const h = location.hash;
    const m = h.match(/job=([\w-]+)/);
    if (m) return renderJob(m[1]);
    if (h === "#order") return renderOrder();
    if (h === "#plants") return renderPlantList();
    return renderSeason();
  }

  // =====================================================================
  // Saving: a second after the last change, and when leaving the page
  // =====================================================================
  let saveTimer = null;
  function changed(job) {
    state.dirty.add(job.id);
    const el = $("#saveState");
    if (el) el.textContent = "Saving…";
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flush, 1000);
  }
  async function flush() {
    clearTimeout(saveTimer);
    const ids = [...state.dirty];
    state.dirty.clear();
    for (const id of ids) {
      const job = state.jobs.find((j) => j.id === id);
      if (!job) continue;
      try { await S.save(job, myName()); job.updated_by_name = myName(); job.updated_at = new Date().toISOString(); }
      catch (e) { state.dirty.add(id); fail(e); }
    }
    const el = $("#saveState");
    if (el && !state.dirty.size) el.textContent = "Saved";
  }

  // =====================================================================
  // Season page
  // =====================================================================
  function renderSeason() {
    const seasons = seasonList();
    const jobs = seasonJobs();
    const totals = jobs.map((j) => ({ j, t: C.jobTotals(j, state.settings) }));
    const sum = (f) => totals.reduce((a, x) => a + (f(x) || 0), 0);
    const tone = { Draft: "sent", "Sent to client": "new", Approved: "approved", Ordered: "approved", Installed: "approved", Billed: "sent" };
    $("#view").innerHTML = `
      <div class="page-head"><div><p class="eyebrow">Admin · seasonal flowers, herbs and vegetables, from estimate to install</p><h1>Flower and garden planner</h1></div>
        <div class="btn-row">
          ${seasons.length ? `<select id="seasonSel" aria-label="Season">${seasons.map((s) => `<option ${s === state.season ? "selected" : ""}>${esc(s)}</option>`).join("")}</select>` : ""}
          <button type="button" class="secondary" id="newSeason">Start a new season</button>
        </div></div>
      ${!seasons.length ? `<div class="card"><h2 style="margin-top:0">Start your first season</h2>
        <p>Bring in Fall 2026 from the old estimates and tally spreadsheets (${SEED.jobs.length} clients, with their plants, materials and labor), then copy it to start the next season. Or start empty.</p>
        <div class="btn-row"><button type="button" id="importSeed">Bring in Fall 2026</button><button type="button" class="secondary" id="newSeason2">Start empty</button></div></div>` : `
      <div class="stat-row">
        <div class="stat"><div class="label">Clients</div><div class="num">${jobs.length}</div></div>
        <div class="stat"><div class="label">Flats</div><div class="num">${Math.round(sum((x) => x.t.flats))}</div></div>
        <div class="stat"><div class="label">Our cost</div><div class="num">${money0(sum((x) => x.t.cost))}</div></div>
        <div class="stat"><div class="label">Client price</div><div class="num">${money0(sum((x) => x.t.price))}</div></div>
        <div class="stat"><div class="label">Profit</div><div class="num">${money0(sum((x) => x.t.profit))}</div></div>
      </div>
      <div class="card">
        <div class="btn-row" style="margin-bottom:12px"><h2 style="margin:0;flex:1">${esc(state.season)}</h2>
          <a class="btn secondary" href="flowers.html${DEMO ? "?demo" : ""}#order">Order list</a>
          <button type="button" class="secondary" id="dlSeason">Download Excel</button>
          <a class="btn secondary" href="flowers.html${DEMO ? "?demo" : ""}#plants">Plant list</a>
          <button type="button" class="secondary" id="settingsBtn">Rates and markups</button>
          <button type="button" id="addJob">+ Add a client</button></div>
        ${jobs.length ? `<div class="table-wrap"><table class="fl-season">
          <thead><tr><th>Client</th><th>Install</th><th>Status</th><th class="num">Flats</th><th class="num">Plants</th><th class="num">Labor hrs</th><th class="num">Our cost</th><th class="num">Client price</th><th class="num">Profit</th><th></th></tr></thead>
          <tbody>${totals.map(({ j, t }) => `<tr data-open="${esc(j.id)}">
            <td><strong>${esc(j.client_name || "No name")}</strong>${j.address ? `<div class="small muted">${esc(j.address)}</div>` : ""}</td>
            <td style="white-space:nowrap">${esc(nice(j.install_date))}</td>
            <td><span class="badge ${tone[j.status] || "sent"}">${esc(j.status)}</span></td>
            <td class="num">${t.flats}</td><td class="num">${t.plantCount}</td><td class="num">${t.hours}</td>
            <td class="num">${money(t.cost)}</td><td class="num">${money(t.price)}</td><td class="num">${money(t.profit)}<div class="small muted">${pct(t.margin)}</div></td>
            <td>${t.warnings.length ? `<span class="badge pending" title="${esc(t.warnings.join("\n"))}">${t.warnings.length} to fill in</span>` : ""}</td></tr>`).join("")}</tbody>
        </table></div>` : `<p class="muted">No clients in this season yet. Add one, or copy a past season.</p>`}
      </div>`}`;
    if ($("#seasonSel")) $("#seasonSel").onchange = (e) => { state.season = e.target.value; sessionStorage.setItem("hh-flower-season", state.season); renderSeason(); };
    $$("[data-open]").forEach((tr) => (tr.onclick = () => { location.hash = "job=" + tr.dataset.open; }));
    const ns = () => openNewSeason();
    if ($("#newSeason")) $("#newSeason").onclick = ns;
    if ($("#newSeason2")) $("#newSeason2").onclick = ns;
    if ($("#importSeed")) $("#importSeed").onclick = async () => {
      const jobs = SEED.jobs.map((j) => ({ ...clone(j), id: uid(), season: SEED.season, client_id: matchClient(j.client_name) }));
      try { await S.saveMany(jobs, myName()); state.jobs.push(...jobs); state.season = SEED.season; renderSeason(); toast(`Brought in ${jobs.length} clients from Fall 2026.`); } catch (e) { fail(e); }
    };
    if ($("#addJob")) $("#addJob").onclick = () => openAddJob();
    if ($("#settingsBtn")) $("#settingsBtn").onclick = () => openSettings();
    if ($("#dlSeason")) $("#dlSeason").onclick = () => downloadSeason().catch(fail);
  }
  function matchClient(name) {
    const n = String(name || "").toLowerCase();
    const c = state.clients.find((x) => x.name.toLowerCase() === n) || state.clients.find((x) => x.name.toLowerCase().startsWith(n + " ") || x.name.toLowerCase().startsWith(n + ","));
    return c ? c.id : null;
  }

  // Real clients only: not the "Admin - Name" time-tracking entries,
  // Harmony itself or test clients
  const realClient = (c) => c && c.active !== false && !/^admin\b/i.test(c.name) && !/\btest\b/i.test(c.name) && !/^harmony horticulture$/i.test(c.name.trim());
  // Branded client list that opens under the field (instead of the
  // browser's own dropdown). onPick(client, or null when Enter is pressed on a typed name)
  // A branded list that opens under a field (instead of the browser's
  // own dropdown). find(q) gives the matches, row(item) draws one,
  // onPick(item, or null when Enter is pressed on what was typed).
  function listPicker(input, { inline, find, row, value, none, onPick }) {
    const box = document.createElement("div");
    box.className = "results" + (inline ? " inline" : "");
    box.hidden = true;
    input.setAttribute("autocomplete", "off");
    input.insertAdjacentElement("afterend", box);
    let hits = [], at = -1;
    const draw = () => {
      const q = input.value.trim().toLowerCase();
      hits = find(q).slice(0, 50);
      at = Math.min(at, hits.length - 1);
      box.innerHTML = hits.map((c, i) => `<button type="button" data-pick="${i}" class="${i === at ? "focus" : ""}">${row(c)}</button>`).join("") || `<div class="none">${none(q)}</div>`;
      $$("[data-pick]", box).forEach((b) => b.addEventListener("mousedown", (e) => { e.preventDefault(); pick(hits[Number(b.dataset.pick)]); }));
      box.hidden = false;
    };
    const pick = (c) => { if (c) input.value = value(c); box.hidden = true; at = -1; onPick(c); };
    input.addEventListener("focus", draw);
    input.addEventListener("input", () => { at = -1; draw(); });
    input.addEventListener("blur", () => setTimeout(() => (box.hidden = true), 100));
    input.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        if (box.hidden) draw();
        at = Math.max(0, Math.min(hits.length - 1, at + (e.key === "ArrowDown" ? 1 : -1)));
        draw();
        const f = $(".focus", box); if (f) f.scrollIntoView({ block: "nearest" });
      } else if (e.key === "Enter") {
        e.preventDefault();
        if (!box.hidden && at >= 0 && hits[at]) pick(hits[at]); else { box.hidden = true; onPick(null); }
      } else if (e.key === "Escape" && !box.hidden) { e.stopPropagation(); box.hidden = true; }
    });
  }
  function clientPicker(input, { inline, skip, onPick }) {
    const addr = (c) => { const x = (c.properties || []).find((v) => v && v.toLowerCase() !== c.name.toLowerCase()); return x ? `<span class="small muted">${esc(x)}</span>` : ""; };
    listPicker(input, {
      inline, onPick, value: (c) => c.name,
      find: (q) => {
        const starts = (c) => (q && c.name.toLowerCase().startsWith(q) ? 1 : 0);
        return state.clients.filter((c) => realClient(c) && !(skip && skip(c)) && (!q || c.name.toLowerCase().includes(q) || (c.properties || []).some((x) => String(x).toLowerCase().includes(q))))
          .sort((a, b) => starts(b) - starts(a) || a.name.localeCompare(b.name));
      },
      row: (c) => `<span>${esc(c.name)}</span>${addr(c)}`,
      none: (q) => `No client by that name.${q ? " You can still add it as typed." : ""}`,
    });
  }

  // =====================================================================
  // Plant list: every plant we use, with its size, flat count and price,
  // to pick from on a job. Starts with the Fall 2026 sheet; admins add
  // spring flowers and change prices. Kept in the flower settings.
  // =====================================================================
  const PLANT_KEYS = ["kind", "plant", "variety", "color", "size", "unit", "per_flat", "cost", "cost_basis", "qb_item"];
  const plantKey = (p) => [p.plant, p.variety, p.color, p.size, p.unit === "Each" ? "each" : p.per_flat].map((x) => String(x == null ? "" : x).trim().toLowerCase()).join("|");
  const plantName = (p) => [p.plant, p.variety].filter(Boolean).join(" · ");
  const comesAs = (p) => (p.unit === "Each" ? "Single plants" : `Flat of ${p.per_flat || "?"}`);
  function seedPlants() {
    const seen = new Map();
    (SEED.jobs || []).forEach((j) => (j.plants || []).forEach((p) => {
      if (!p.plant) return;
      const x = { id: uid(), season: "Fall" };
      PLANT_KEYS.forEach((k) => (x[k] = p[k] == null ? "" : p[k]));
      const k = plantKey(x);
      if (!seen.has(k)) seen.set(k, x);
    }));
    return [...seen.values()].sort((a, b) => plantName(a).localeCompare(plantName(b)));
  }
  const plantList = () => {
    if (!state.settings || !Array.isArray(state.settings.plants)) state.settings = { ...(state.settings || {}), plants: seedPlants() };
    return state.settings.plants;
  };
  let plantSaveTimer = null;
  function savePlantList(now) {
    clearTimeout(plantSaveTimer);
    const go = async () => { try { await S.saveSettings(state.settings); const el = $("#plSave"); if (el) el.textContent = "Saved"; } catch (e) { fail(e); } };
    const el = $("#plSave"); if (el) el.textContent = "Saving…";
    if (now) return go();
    plantSaveTimer = setTimeout(go, 800);
  }
  function plantPicker(input, fits, onPick) {
    listPicker(input, {
      value: (p) => p.plant,
      find: (q) => {
        const words = q.split(/\s+/).filter(Boolean);
        const hay = (p) => [p.plant, p.variety, p.color, p.size].join(" ").toLowerCase();
        return plantList().filter((p) => fits(p) && words.every((w) => hay(p).includes(w)));
      },
      row: (p) => `<span>${esc(plantName(p))}</span><span class="small muted">${esc([p.color, p.size, comesAs(p), p.cost !== "" && p.cost != null ? money(Number(p.cost)) : "", p.season].filter(Boolean).join(" · "))}</span>`,
      none: (q) => (q ? "Not on the plant list. Keep typing to add it by hand, then tap Save to the plant list." : "The plant list is empty."),
      onPick,
    });
  }

  function modal(html) {
    const root = $("#modalRoot");
    root.innerHTML = `<div class="modal-back"><div class="modal" role="dialog" aria-modal="true">${html}</div></div>`;
    const close = () => { root.innerHTML = ""; };
    $(".modal-back", root).addEventListener("click", (e) => { if (e.target.classList.contains("modal-back")) close(); });
    $$("[data-close]", root).forEach((b) => (b.onclick = close));
    return { m: $(".modal", root), close };
  }

  function openNewSeason() {
    const seasons = seasonList();
    const { m, close } = modal(`
      <h2>Start a new season</h2>
      <div class="field"><label for="nsName">Season name</label><input id="nsName" value="${esc(nextSeason(seasons[0]))}"></div>
      ${seasons.length ? `<div class="field"><label for="nsFrom">Start from</label><select id="nsFrom"><option value="">Nothing (empty season)</option>${seasons.map((s, i) => `<option ${i === 0 ? "selected" : ""}>${esc(s)}</option>`).join("")}</select>
        <p class="small muted">Copies each client's plants, beds, labor and materials. Status goes back to Draft, and install dates, ordered and used amounts and actual hours are cleared. Change plants and prices for the new season after.</p></div>` : ""}
      <div class="btn-row" style="justify-content:flex-end"><button type="button" class="secondary" data-close>Cancel</button><button type="button" id="nsGo">Start season</button></div>`);
    $("#nsGo", m).onclick = async () => {
      const name = $("#nsName", m).value.trim();
      if (!name) return toast("Give the season a name, like Spring 2027.", true);
      if (seasonList().includes(name)) return toast("That season already exists.", true);
      const from = $("#nsFrom", m) ? $("#nsFrom", m).value : "";
      const jobs = state.jobs.filter((j) => j.season === from).map((j) => {
        const n = clone(j);
        Object.assign(n, { id: uid(), season: name, status: "Draft", install_date: "", qb_estimate: "" });
        delete n.updated_at; delete n.updated_by_name;
        (n.plants || []).forEach((p) => { p.ordered = null; p.used = null; });
        (n.materials || []).forEach((x) => { x.ordered = null; x.used = null; });
        (n.labor || []).forEach((x) => { x.actual_hours = null; });
        return n;
      });
      try {
        if (jobs.length) await S.saveMany(jobs, myName());
        state.jobs.push(...jobs);
        state.season = name; sessionStorage.setItem("hh-flower-season", name);
        close();
        if (!jobs.length) { const j = blankJob(name, ""); state.jobs.push(j); await S.save(j, myName()); location.hash = "job=" + j.id; return; }
        location.hash = ""; renderSeason();
        toast(`${name} started with ${jobs.length} clients.`);
      } catch (e) { fail(e); }
    };
  }
  function openAddJob() {
    const { m, close } = modal(`
      <h2>Add a client to ${esc(state.season)}</h2>
      <div class="field fl-pick"><label for="ajName">Client</label><input id="ajName" placeholder="Start typing a client name"></div>
      <div class="btn-row" style="justify-content:flex-end"><button type="button" class="secondary" data-close>Cancel</button><button type="button" id="ajGo">Add</button></div>`);
    const inSeason = new Set(seasonJobs().map((j) => j.client_id).filter(Boolean));
    const add = async () => {
      const name = $("#ajName", m).value.trim();
      if (!name) return toast("Type or pick a client.", true);
      const c = state.clients.find((x) => realClient(x) && x.name.toLowerCase() === name.toLowerCase());
      const j = blankJob(state.season, c ? c.name : name);
      if (c) { j.client_id = c.id; j.address = (c.properties || [])[0] || ""; }
      const carried = carryOver(j);
      try { await S.save(j, myName()); state.jobs.push(j); close(); location.hash = "job=" + j.id; if (carried) toast(carried); } catch (e) { fail(e); }
    };
    clientPicker($("#ajName", m), { inline: true, skip: (c) => inSeason.has(c.id), onPick: (c) => { if (!c) add(); } });
    $("#ajName", m).focus();
    $("#ajGo", m).onclick = add;
  }

  // A client's beds, pots, photos and map come with them from their last season
  function carryOver(j) {
    const same = (x) => x !== j && ((j.client_id && x.client_id === j.client_id) || String(x.client_name).trim().toLowerCase() === String(j.client_name).trim().toLowerCase());
    const prev = state.jobs.filter((x) => same(x) && ((x.locations || []).length || x.map)).sort((a, b) => String(seasonKey(b.season)).localeCompare(String(seasonKey(a.season))))[0];
    if (!prev) return "";
    j.locations = clone(prev.locations || []);
    if (prev.map) j.map = clone(prev.map);
    if (!j.address) j.address = prev.address || "";
    return `Brought over ${j.locations.length} beds and pots from ${prev.season}.`;
  }

  // Rates, markups and crew
  function openSettings() {
    const s = sett();
    const pctIn = (v) => Math.round((v || 0) * 1000) / 10;
    const { m, close } = modal(`
      <h2>Rates and markups</h2>
      <p class="small muted">Used for every client unless a job sets its own markup. Same rules as the estimates workbook.</p>
      <div class="grid2">
        <div class="field"><label for="sTax">Sales tax %</label><input id="sTax" type="number" step="0.1" value="${pctIn(s.tax)}"></div>
        <div class="field"><label for="sSur">Armstrong surcharge % (wholesale flowers)</label><input id="sSur" type="number" step="0.1" value="${pctIn(s.surcharge)}"></div>
        <div class="field"><label for="sMethod">Markup method</label><select id="sMethod"><option value="Multiply" ${s.method === "Multiply" ? "selected" : ""}>Multiply: cost × (1 + markup)</option><option value="Divide" ${s.method === "Divide" ? "selected" : ""}>Divide: cost ÷ (1 − markup)</option></select></div>
        <div class="field"><label for="sBag">Compost bag size (cu ft)</label><input id="sBag" type="number" step="0.1" value="${s.bag_cf}"></div>
        <div class="field"><label for="sPot">Soil per pot (cu ft)</label><input id="sPot" type="number" step="0.1" value="${s.soil_per_pot}"></div>
        <div class="field"><label for="sDepth">Soil depth for beds (inches)</label><input id="sDepth" type="number" step="0.5" value="${s.soil_depth_in}"></div>
      </div>
      <h3>Markups</h3>
      <div class="grid2">${Object.keys(s.markups).map((k) => `<div class="field"><label>${esc(k)} %</label><input type="number" step="1" data-mk="${esc(k)}" value="${pctIn(s.markups[k])}"></div>`).join("")}</div>
      <h3>Crew</h3>
      <p class="small muted">Our cost per hour, and what the client pays per hour (leave blank to use the labor markup).</p>
      <div class="table-wrap"><table class="fl-edit"><thead><tr><th>Name</th><th>Our cost / hr</th><th>Client rate / hr</th><th>QuickBooks item</th></tr></thead>
        <tbody id="crewRows">${s.crew.map((c) => crewRow(c)).join("")}${crewRow({})}</tbody></table></div>
      <div class="btn-row" style="justify-content:flex-end;margin-top:14px"><button type="button" class="secondary" data-close>Cancel</button><button type="button" id="sSave">Save</button></div>`);
    $("#sSave", m).onclick = async () => {
      const n = (id) => Number($(id, m).value);
      const next = { ...s, tax: n("#sTax") / 100, surcharge: n("#sSur") / 100, method: $("#sMethod", m).value, bag_cf: n("#sBag"), soil_per_pot: n("#sPot"), soil_depth_in: n("#sDepth"), markups: {} };
      $$("[data-mk]", m).forEach((i) => (next.markups[i.dataset.mk] = Number(i.value) / 100));
      next.crew = $$("#crewRows tr", m).map((tr) => {
        const v = (k) => $(`[data-c="${k}"]`, tr).value.trim();
        return { name: v("name"), cost: v("cost") === "" ? null : Number(v("cost")), rate: v("rate") === "" ? null : Number(v("rate")), qb_item: v("qb_item") || "Labor" };
      }).filter((c) => c.name);
      try { await S.saveSettings(next); state.settings = next; close(); route(); toast("Rates and markups saved."); } catch (e) { fail(e); }
    };
  }
  const crewRow = (c) => `<tr><td><input data-c="name" value="${esc(c.name || "")}" placeholder="Add someone"></td><td><input data-c="cost" type="number" step="0.01" value="${c.cost == null ? "" : c.cost}"></td><td><input data-c="rate" type="number" step="0.01" value="${c.rate == null ? "" : c.rate}"></td><td><input data-c="qb_item" value="${esc(c.qb_item || "")}" placeholder="Labor"></td></tr>`;

  // =====================================================================
  // Job page
  // =====================================================================
  // Fields of each list. Plants, labor and materials show one short line
  // each; tapping a line opens its fields underneath, in labeled groups,
  // so nothing scrolls sideways. Beds and pots stay a small table.
  // A select's options can be [stored value, what people see].
  // Flower, herb or vegetable; a plant without one is guessed from its name
  const KIND_COL = { k: "kind", label: "Kind", type: "select", options: [["Flower", "Flower"], ["Herb", "Herb"], ["Vegetable", "Vegetable"]], def: (r) => C.kindOf(r) };
  const colVal = (c, r) => (r[c.k] == null || r[c.k] === "") && c.def ? c.def(r) : r[c.k];
  const PLANT_GROUPS = [
    { h: "The plant", f: [{ k: "plant", label: "Plant", wide: true }, { k: "variety", label: "Variety" }, { k: "color", label: "Color" }, { k: "size", label: "Pot size", ph: "4\", 1 gal" }, KIND_COL, { k: "where", label: "Where it goes", ph: "Front pots, bed by the gate", wide: true }] },
    { h: "How many", f: [{ k: "plants", label: "Plants needed", type: "number" }, { k: "unit", label: "Comes as", type: "select", options: [["Flat", "Flats"], ["Each", "Single plants"]] },
      { k: "per_flat", label: "Plants in a flat", type: "number" }, { k: "units", label: "Flats to order", type: "number", tip: "Worked out for you. Type a number only to order more or fewer." }] },
    { h: "Cost", f: [{ k: "cost", label: "Our cost per flat", type: "number", step: "0.01" }, { k: "cost_basis", label: "That cost", type: "select", options: [["Tax incl.", "Already includes tax"], ["Pre-tax", "Is before tax"]] },
      { k: "qb_item", label: "Bought", type: "select", options: [["Flowers - Wholesale", "Wholesale"], ["Flowers - Retail", "Retail"]] }] },
    { h: "After the job", f: [{ k: "ordered", label: "Ordered", type: "number" }, { k: "used", label: "Planted", type: "number" }] },
  ];
  const LABOR_GROUPS = [
    { h: "Who and what", f: [{ k: "person", label: "Who", type: "crew" }, { k: "task", label: "Task", wide: true }] },
    { h: "Hours and rates", f: [{ k: "hours", label: "Bid hours", type: "number", step: "0.25" }, { k: "cost", label: "Our cost / hr", type: "number", step: "0.01", ph: "from crew list" },
      { k: "rate", label: "Client rate / hr", type: "number", step: "0.01", ph: "uses markup", tip: "Worked out from our cost and the labor markup. Type a rate only to override it." }] },
    { h: "After the job", f: [{ k: "actual_hours", label: "Actual hours", type: "number", step: "0.25" }] },
  ];
  const MAT_GROUPS = [
    { h: "Item", f: [{ k: "item", label: "Item", type: "material", wide: true }, { k: "qty", label: "Bid qty", type: "number", step: "0.5" }, { k: "unit", label: "Unit", type: "unit" }, { k: "cost", label: "Our cost / unit", type: "number", step: "0.01" }] },
    { h: "Pricing", f: [{ k: "category", label: "Markup", type: "select", options: ["Chemicals", "Other items", "Flowers - Wholesale", "Flowers - Retail"] }, { k: "qb_item", label: "QuickBooks item", type: "qb" }] },
    { h: "After the job", f: [{ k: "ordered", label: "Ordered", type: "number" }, { k: "used", label: "Used", type: "number" }] },
  ];
  // Same units as the time tracker's materials log (Stephanie's feedback)
  const MATERIAL_UNITS = ["tbsp", "tsp", "cup", "oz", "fl oz", "lb", "gallon", "quart", "ft", "yard", "each", "bag", "lid"];
  const SUN = ["", "Full sun", "Part sun", "Part shade", "Full shade", "Reflected sun"];
  const LOC_GROUPS = [
    { h: "Bed or pot", f: [{ k: "name", label: "Name", ph: "Pool palms, front door pots", wide: true }, { k: "type", label: "Type", type: "select", options: ["Bed", "Pot", "Planter"] },
      { k: "exposure", label: "Sun", type: "select", options: SUN.map((x) => [x, x || "Not set"]) }] },
    { h: "Size (for soil)", f: [{ k: "sqft", label: "Bed sq ft", type: "number" }, { k: "pots", label: "Number of", type: "number" }, { k: "notes", label: "Notes", ph: "Drip on, gate code, under the palms", wide: true }] },
  ];
  const LIST_HEAD = { plants: ["Plant", "How many", "Our cost", "Client price"], labor: ["Labor", "Hours", "Our cost", "Client price"], materials: ["Material", "Qty", "Our cost", "Client price"], locations: ["Bed or pot", "Sun", "Size", "Photos"] };
  const ADD_LABEL = { locations: "+ Add a bed or pot" };
  let openLine = null; // "plants:3": the line whose fields are showing

  function cell(col, v, full) {
    const val = v == null ? "" : v;
    const attrs = `data-k="${col.k}"${full ? "" : ` style="width:${col.w || 90}px"`}${col.ph ? ` placeholder="${esc(col.ph)}"` : ""}`;
    if (col.type === "select") return `<select ${attrs}>${col.options.map((o) => { const [ov, ol] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(ov)}" ${ov === val ? "selected" : ""}>${esc(ol)}</option>`; }).join("")}</select>`;
    if (col.type === "unit") {
      const opts = !val || MATERIAL_UNITS.includes(val) ? MATERIAL_UNITS : [val, ...MATERIAL_UNITS];
      return `<select ${attrs}><option value="">Unit…</option>${opts.map((u) => `<option value="${esc(u)}" ${u === val ? "selected" : ""}>${esc(u)}</option>`).join("")}</select>`;
    }
    if (col.type === "crew") return `<input ${attrs} list="crewList" value="${esc(val)}">`;
    if (col.type === "material") return `<input ${attrs} list="matList" value="${esc(val)}">`;
    if (col.type === "qb") return `<input ${attrs} list="qbList" value="${esc(val)}">`;
    if (col.type === "number") return `<input ${attrs} type="number" inputmode="decimal" step="${col.step || "1"}" value="${esc(val)}">`;
    return `<input ${attrs} value="${esc(val)}">`;
  }
  // One line per row; the summary is filled in by recalc()
  function lines(name, groups, rows, extra, opt = {}) {
    const head = LIST_HEAD[name];
    const idx = rows.map((r, i) => i).filter((i) => !opt.only || opt.only(rows[i]));
    return `<div class="fl-lines" data-table="${name}"${opt.group ? ` data-group="${opt.group}"` : ""}>
      ${idx.length ? `<div class="fl-line-head"><span>${head[0]}</span><span class="num">${head[1]}</span><span class="num">${head[2]}</span><span class="num">${head[3]}</span><span></span></div>` : ""}
      ${idx.map((i) => {
        const r = rows[i];
        const open = openLine === `${name}:${i}`;
        return `<div class="fl-line${open ? " open" : ""}" data-i="${i}">
          <button type="button" class="fl-sum" data-toggle aria-expanded="${open}">
            <span class="fl-what" data-sum="${name}:${i}"></span>
            ${[0, 1, 2].map((ci) => `<span class="num" data-l="${head[ci + 1]}" data-calc="${name}:${i}:${ci}"></span>`).join("")}
            <span class="fl-chev" aria-hidden="true">${open ? "▴" : "▾"}</span></button>
          <div class="fl-form${open ? "" : " hidden"}">
            ${groups.map((g) => `<div class="fl-group"><h3>${esc(g.h)}</h3><div class="fl-fields">${g.f.map((c) => `<div class="field${c.wide ? " wide" : ""}" data-f="${c.k}"><label>${esc(c.label)}</label>${cell(c, colVal(c, r), true)}${c.tip ? `<div class="small muted">${esc(c.tip)}</div>` : ""}</div>`).join("")}</div></div>`).join("")}
            ${extra ? extra(r, i) : ""}
            <div class="btn-row fl-form-foot"><button type="button" class="danger small" data-del>Remove this line</button><button type="button" class="small" data-toggle>Done</button></div>
          </div></div>`;
      }).join("")}</div>
      ${opt.empty && !idx.length ? `<p class="small muted" style="margin:4px 0 0">${esc(opt.empty)}</p>` : ""}
      <button type="button" class="secondary small" data-add="${name}"${opt.kind ? ` data-kind="${opt.kind}"` : ""} style="margin-top:8px">${opt.add || ADD_LABEL[name] || "+ Add a line"}</button>`;
  }
  // Inside an open plant line: save a plant typed by hand to the plant list
  const plantExtra = (r) => (r.plant && !plantList().some((p) => plantKey(p) === plantKey(r))
    ? `<div class="fl-group"><button type="button" class="ghost small" data-saveplant>+ Save to the plant list</button> <span class="small muted">So it can be picked next time.</span></div>` : "");
  // Inside an open bed or pot: its photos and its pin on the map
  const locExtra = (r, i) => `
    <div class="fl-group"><h3>Photos</h3><div class="fl-photos">
      ${(r.photos || []).map((ph, pi) => `<div class="fl-photo"><button type="button" class="fl-photo-img" data-view="${esc(ph)}" aria-label="Open photo ${pi + 1}"><img data-src="${esc(ph)}" alt=""></button><button type="button" class="fl-photo-del" data-delphoto="${pi}" aria-label="Remove photo">✕</button></div>`).join("")}
      <label class="fl-photo-add"><input type="file" accept="image/*" multiple data-addphoto hidden><span>+ Add photos</span><span class="small muted">Camera or library</span></label></div></div>
    <div class="fl-group"><h3>On the map</h3><div class="btn-row"><button type="button" class="secondary small" data-place>${r.lat != null ? "Move the pin" : "Put it on the map"}</button>${r.lat != null ? `<button type="button" class="ghost small" data-unpin>Take the pin off</button>` : ""}</div></div>`;

  function renderJob(id) {
    const job = state.jobs.find((j) => j.id === id);
    if (!job) { location.hash = ""; return; }
    if (state.openJob !== id) { openLine = null; state.openJob = id; }
    state.season = job.season;
    const s = sett();
    $("#view").innerHTML = `
      <div class="page-head"><div><p class="eyebrow"><a href="#">← ${esc(job.season)}</a></p><h1>${esc(job.client_name || "New client")}</h1></div>
        <div class="btn-row"><span class="small muted" id="saveState">${job.updated_at ? "Saved" : ""}</span>
          <button type="button" class="secondary" id="dlJob">Download Excel</button><button type="button" class="danger" id="delJob">Remove</button></div></div>
      <div class="stat-row" id="jobStats"></div>
      <div class="card">
        <h2 style="margin-top:0">Job details</h2>
        <div class="grid4">
          <div class="field fl-pick"><label>Client</label><input data-job="client_name" value="${esc(job.client_name)}"></div>
          <div class="field"><label>Job address</label><input data-job="address" value="${esc(job.address)}"></div>
          <div class="field"><label>Install date</label><input data-job="install_date" type="date" value="${esc(job.install_date)}"></div>
          <div class="field"><label>Status</label><select data-job="status">${C.STATUSES.map((x) => `<option ${x === job.status ? "selected" : ""}>${x}</option>`).join("")}</select></div>
          <div class="field"><label>QuickBooks estimate #</label><input data-job="qb_estimate" value="${esc(job.qb_estimate)}"></div>
          <div class="field"><label>Flowers markup % (this job)</label><input data-mk="Flowers - Wholesale" type="number" placeholder="${Math.round(s.markups["Flowers - Wholesale"] * 100)}" value="${job.markups && job.markups["Flowers - Wholesale"] != null ? Math.round(job.markups["Flowers - Wholesale"] * 1000) / 10 : ""}"></div>
          <div class="field" style="grid-column:span 2"><label>Notes</label><input data-job="notes" value="${esc(job.notes)}"></div>
        </div>
        <p class="small muted" id="jobWarn"></p>
      </div>
      <div class="card"><h2 style="margin-top:0">1. Property map, beds and pots</h2>
        <p class="small muted">Find the property, then add each bed or pot: tap <strong>+ Add a bed or pot</strong> and tap the map where it is. Add photos so anyone can find it on install day.</p>
        <div id="mapSlot"></div>
        ${lines("locations", LOC_GROUPS, job.locations || [], locExtra)}
        <p class="small muted" id="soilNote" style="margin-top:12px"></p>
        <button type="button" class="ghost small" id="addSoil">Put the compost bags in materials</button></div>
      <div class="card"><h2 style="margin-top:0">2. Plants</h2>
        <p class="small muted">One line per plant. Tap a line to see or change it. Type how many plants you need and the app works out the flats.</p>
        <h3 class="fl-kind-head">Flowers</h3>
        ${lines("plants", PLANT_GROUPS, job.plants, plantExtra, { group: "flowers", only: C.isFlower, kind: "Flower", add: "+ Add a flower", empty: "No flowers on this job yet." })}
        <h3 class="fl-kind-head">Herbs and vegetables</h3>
        ${lines("plants", PLANT_GROUPS, job.plants, plantExtra, { group: "edibles", only: (r) => !C.isFlower(r), kind: "Herb", add: "+ Add an herb or vegetable", empty: "No herbs or vegetables on this job." })}</div>
      <div class="card"><h2 style="margin-top:0">3. Labor</h2>${lines("labor", LABOR_GROUPS, job.labor)}</div>
      <div class="card"><h2 style="margin-top:0">4. Materials</h2>${lines("materials", MAT_GROUPS, job.materials)}</div>
      <div class="card"><div class="btn-row" style="margin-bottom:8px"><h2 style="margin:0;flex:1">5. QuickBooks estimate</h2><button type="button" class="secondary small" id="copyQB">Copy lines</button></div>
        <p class="small muted">Enter these lines on the estimate in QuickBooks, in this order.</p><div id="qbLines"></div></div>
      <datalist id="crewList">${s.crew.map((c) => `<option value="${esc(c.name)}">`).join("")}</datalist>
      <datalist id="matList">${state.materials.map((m) => `<option value="${esc(m.name)}">`).join("")}</datalist>
      <datalist id="qbList">${s.qb_items.map(([i]) => `<option value="${esc(i)}">`).join("")}</datalist>`;

    $$("[data-job]").forEach((el) => (el.onchange = () => {
      job[el.dataset.job] = el.value;
      if (el.dataset.job === "client_name") { job.client_id = matchClient(el.value); $("h1").textContent = el.value; }
      changed(job); recalc(job);
    }));
    clientPicker($('[data-job="client_name"]'), { onPick: (c) => {
      if (!c) return;
      $('[data-job="client_name"]').dispatchEvent(new Event("change"));
      if (!job.address && c.properties && c.properties[0]) { job.address = c.properties[0]; $('[data-job="address"]').value = job.address; changed(job); }
    } });
    $$("[data-mk]").forEach((el) => (el.onchange = () => { job.markups = job.markups || {}; job.markups[el.dataset.mk] = el.value === "" ? null : Number(el.value) / 100; changed(job); recalc(job); }));
    $$("[data-table]").forEach((t) => {
      const list = (job[t.dataset.table] = job[t.dataset.table] || []);
      $$("[data-toggle]", t).forEach((b) => (b.onclick = () => {
        const key = `${t.dataset.table}:${b.closest("[data-i]").dataset.i}`;
        openLine = openLine === key ? null : key;
        renderKeep(job);
      }));
      $$("[data-k]", t).forEach((el) => (el.onchange = () => {
        const row = list[Number(el.closest("[data-i]").dataset.i)];
        const k = el.dataset.k;
        row[k] = el.type === "number" ? (el.value === "" ? null : Number(el.value)) : el.value;
        // Picking a material fills its unit and cost; picking a person fills nothing (rates come from the crew list)
        if (t.dataset.table === "materials" && k === "item") {
          const m = state.materials.find((x) => x.name.toLowerCase() === el.value.toLowerCase());
          if (m) { row.unit = m.unit || row.unit || "each"; if (row.cost == null) row.cost = m.cost != null ? Number(m.cost) : m.price != null ? Number(m.price) : null; changed(job); return renderKeep(job); }
        }
        if (t.dataset.table === "plants" && (k === "unit" || k === "kind")) return (changed(job), renderKeep(job));
        changed(job); recalc(job);
      }));
      $$("[data-del]", t).forEach((b) => (b.onclick = () => { list.splice(Number(b.closest("[data-i]").dataset.i), 1); openLine = null; changed(job); renderKeep(job); }));
    });
    $$("[data-add]").forEach((b) => (b.onclick = () => {
      const name = b.dataset.add;
      const blank = { plants: { unit: "Flat", per_flat: 16, cost_basis: "Tax incl.", qb_item: "Flowers - Wholesale" }, labor: { hours: null }, materials: { qty: 1, category: "Other items", qb_item: "Other" }, locations: { type: "Bed" } }[name];
      (job[name] = job[name] || []).push({ ...blank, ...(b.dataset.kind ? { kind: b.dataset.kind } : {}) });
      openLine = `${name}:${job[name].length - 1}`;
      if (name === "locations") mapCtl.placing = job[name].length - 1;
      changed(job); renderKeep(job);
      if (name === "locations" && mapCtl.map) { $("#mapSlot").scrollIntoView({ behavior: "smooth", block: "center" }); return; }
      const opened = $(`[data-table="${name}"] .fl-line.open input`);
      if (opened) opened.focus();
    }));
    $("#addSoil").onclick = () => {
      const sl = C.soil(job, s);
      if (!sl.bags) return toast("Add beds or pots first.", true);
      const mat = state.materials.find((m) => /compost/i.test(m.name));
      const existing = (job.materials || []).find((m) => /compost/i.test(m.item));
      if (existing) existing.qty = sl.bags;
      else job.materials.push({ item: mat ? mat.name : "Omni Seed Cover / Compost", unit: "bag", qty: sl.bags, cost: mat ? Number(mat.cost != null ? mat.cost : mat.price) : null, category: "Other items", qb_item: "Compost" });
      changed(job); renderKeep(job); toast(`${sl.bags} bags of compost in materials.`);
    };
    $$('[data-table="plants"] [data-k="plant"]').forEach((inp) => {
      inp.parentElement.classList.add("fl-pick");
      const edible = inp.closest('[data-group="edibles"]') != null;
      plantPicker(inp, edible ? (p) => !C.isFlower(p) : C.isFlower, (p) => {
        if (!p) return;
        const row = job.plants[Number(inp.closest("[data-i]").dataset.i)];
        PLANT_KEYS.forEach((k) => (row[k] = p[k] === "" ? (k === "cost" || k === "per_flat" ? null : "") : p[k]));
        row.units = null;
        changed(job); renderKeep(job);
        const pl = $(`[data-table="plants"] .fl-line.open [data-k="plants"]`); if (pl) pl.focus();
      });
    });
    $$('[data-table="plants"] [data-saveplant]').forEach((b) => (b.onclick = () => {
      const r = job.plants[Number(b.closest("[data-i]").dataset.i)];
      const x = { id: uid(), season: "" };
      PLANT_KEYS.forEach((k) => (x[k] = r[k] == null ? "" : r[k]));
      plantList().push(x); plantList().sort((a, c) => plantName(a).localeCompare(plantName(c)));
      savePlantList(true); renderKeep(job); toast(`${plantName(x)} is on the plant list.`);
    }));
    const locOf = (el) => (job.locations || [])[Number(el.closest("[data-i]").dataset.i)];
    $$('[data-table="locations"] [data-addphoto]').forEach((inp) => (inp.onchange = async () => {
      const loc = locOf(inp), files = [...inp.files];
      if (!files.length) return;
      toast(files.length > 1 ? `Adding ${files.length} photos…` : "Adding the photo…");
      try {
        for (const f of files) { const path = await S.uploadPhoto(await shrinkPhoto(f, DEMO ? 900 : 1600)); (loc.photos = loc.photos || []).push(path); }
        changed(job); renderKeep(job); toast("Photo added.");
      } catch (e) { fail(e); }
    }));
    $$('[data-table="locations"] [data-delphoto]').forEach((b) => (b.onclick = () => { const loc = locOf(b); loc.photos.splice(Number(b.dataset.delphoto), 1); changed(job); renderKeep(job); }));
    $$('[data-table="locations"] [data-view]').forEach((b) => (b.onclick = () => { const src = photoCache[b.dataset.view]; if (src) modal(`<img src="${esc(src)}" alt="" class="fl-photo-big"><div class="btn-row" style="justify-content:flex-end;margin-top:12px"><button type="button" data-close>Close</button></div>`); }));
    $$('[data-table="locations"] [data-place]').forEach((b) => (b.onclick = () => { mapCtl.placing = Number(b.closest("[data-i]").dataset.i); mapHint(); if (mapCtl.map) $("#mapSlot").scrollIntoView({ behavior: "smooth", block: "center" }); }));
    $$('[data-table="locations"] [data-unpin]').forEach((b) => (b.onclick = () => { const loc = locOf(b); delete loc.lat; delete loc.lng; changed(job); renderKeep(job); }));
    showPhotos();
    mountMap(job).catch(fail);
    $("#copyQB").onclick = async () => {
      const t = C.jobTotals(job, state.settings);
      const text = t.qbLines.map((q) => [q.item, q.desc, q.qty, q.rate.toFixed(2), q.amount.toFixed(2)].join("\t")).join("\n");
      try { await navigator.clipboard.writeText(text); toast("Copied. Paste into a spreadsheet or keep it open next to QuickBooks."); } catch (e) { toast("Couldn't copy. Select the table instead.", true); }
    };
    $("#dlJob").onclick = () => downloadSeason([job]).catch(fail);
    $("#delJob").onclick = async () => {
      if (!confirm(`Remove ${job.client_name || "this client"} from ${job.season}?`)) return;
      try { await S.remove(job.id); state.jobs = state.jobs.filter((j) => j !== job); state.dirty.delete(job.id); location.hash = ""; } catch (e) { fail(e); }
    };
    recalc(job);
  }
  // Re-draw the job page but keep the scroll position (after opening, adding or removing lines)
  function renderKeep(job) { const y = window.scrollY; renderJob(job.id); window.scrollTo(0, y); }

  // Update the computed cells and totals without re-drawing the inputs
  function recalc(job) {
    const t = C.jobTotals(job, state.settings);
    const setCalc = (name, i, ci, v) => { const el = $(`[data-calc="${name}:${i}:${ci}"]`); if (el) el.innerHTML = v; };
    const setSum = (name, i, title, sub, flag) => { const el = $(`[data-sum="${name}:${i}"]`); if (el) el.innerHTML = `<strong>${esc(title) || `<span class="muted">New line</span>`}</strong>${flag ? ` <span class="badge pending">${esc(flag)}</span>` : ""}${sub ? `<span class="small muted">${esc(sub)}</span>` : ""}`; };
    const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
    t.plants.forEach((x, i) => {
      const p = x.p, each = p.unit === "Each";
      const left = x.c.leftover == null ? "" : `${x.c.leftover} left over`;
      setSum("plants", i, [p.plant, p.variety].filter(Boolean).join(" · "), [p.color, p.size, p.where, left].filter(Boolean).join(" · "), x.c.missingCost ? "No cost yet" : "");
      setCalc("plants", i, 0, each ? plural(x.c.units, "plant", "plants") : `${plural(x.c.units, "flat", "flats")}<span class="small muted">${plural(Number(p.plants) || 0, "plant", "plants")}${x.c.extra > 0 ? `, ${x.c.extra} spare` : ""}</span>`);
      setCalc("plants", i, 1, money(x.c.cost)); setCalc("plants", i, 2, money(x.c.price));
      // Inside the open line: hints that follow what's typed
      const line = $(`[data-table="plants"] [data-i="${i}"]`);
      if (line) {
        const f = (k) => $(`[data-f="${k}"]`, line);
        f("per_flat").classList.toggle("hidden", each);
        f("units").classList.toggle("hidden", each);
        $("input", f("units")).placeholder = `${x.c.auto} (worked out)`;
        $("label", f("cost")).textContent = each ? "Our cost per plant" : "Our cost per flat";
      }
    });
    (job.locations || []).forEach((l, i) => {
      setSum("locations", i, `${i + 1}. ${l.name || "New bed or pot"}`, [l.type, l.notes].filter(Boolean).join(" · "), l.lat == null ? "No pin" : "");
      setCalc("locations", i, 0, esc(l.exposure || ""));
      const word = String(l.type || "Bed").toLowerCase();
      setCalc("locations", i, 1, [l.sqft ? `${l.sqft} sq ft` : "", l.pots ? `${l.pots} ${word}${l.pots === 1 ? "" : "s"}` : ""].filter(Boolean).join(", "));
      // "Number of beds / pots / planters" follows the type
      const lab = $(`[data-table="locations"] [data-i="${i}"] [data-f="pots"] label`);
      if (lab) lab.textContent = `Number of ${word}s`;
      setCalc("locations", i, 2, (l.photos || []).length ? String(l.photos.length) : "");
    });
    t.labor.forEach((x, i) => {
      const l = x.l;
      setSum("labor", i, [l.person, l.task].filter(Boolean).join(" · "), l.actual_hours != null && l.actual_hours !== "" ? `Actual: ${l.actual_hours} hrs` : "", x.c.missingRate ? "No hourly cost" : "");
      // Show the marked-up client rate in the empty field, so it isn't blank
      const rl = $(`[data-table="labor"] [data-i="${i}"] [data-f="rate"] input`);
      if (rl) rl.placeholder = x.c.clientRate == null ? "fill in our cost first" : `${money(x.c.clientRate)}${!x.c.rateFromMarkup ? " from crew list" : x.c.laborMarkup ? ` (${Math.round(x.c.laborMarkup * 100)}% markup)` : " (labor markup is 0%)"}`;
      setCalc("labor", i, 0, `${x.c.hours} hrs`); setCalc("labor", i, 1, money(x.c.cost)); setCalc("labor", i, 2, money(x.c.price));
    });
    t.materials.forEach((x, i) => {
      const m = x.m;
      setSum("materials", i, m.item || "", [m.qb_item, x.c.leftover == null ? "" : `${x.c.leftover} left over`].filter(Boolean).join(" · "));
      // Like the time tracker: the unit and its price sit beside the quantity
      const known = state.materials.find((x) => x.name.toLowerCase() === String(m.item || "").toLowerCase());
      const ml = $(`[data-table="materials"] [data-i="${i}"] [data-f="unit"]`);
      if (ml) {
        let hint = $(".small", ml); if (!hint) { hint = document.createElement("div"); hint.className = "small muted"; ml.appendChild(hint); }
        hint.textContent = known ? `From the price list${known.price != null ? `: ${money(Number(known.price))} / ${known.unit || "each"}` : ""}` : m.item ? "Not on the price list: pick its unit" : "";
      }
      setCalc("materials", i, 0, `${m.qty == null ? "" : m.qty} ${esc(m.unit || "")}${m.unit && m.cost != null ? `<span class="small muted">${money(m.cost)} / ${esc(m.unit)}</span>` : ""}`); setCalc("materials", i, 1, money(x.c.cost)); setCalc("materials", i, 2, money(x.c.price));
    });
    $("#jobStats").innerHTML = `
      <div class="stat"><div class="label">Flats</div><div class="num">${t.flats}</div></div>
      <div class="stat"><div class="label">Plants</div><div class="num">${t.plantCount}</div></div>
      <div class="stat"><div class="label">Labor hours</div><div class="num">${t.hours}</div></div>
      <div class="stat"><div class="label">Our cost</div><div class="num">${money0(t.cost)}</div></div>
      <div class="stat"><div class="label">Client price</div><div class="num">${money0(t.price)}</div></div>
      <div class="stat"><div class="label">Profit</div><div class="num">${money0(t.profit)} <span class="small muted">${pct(t.margin)}</span></div></div>
      ${t.actualCost != null ? `<div class="stat"><div class="label">Actual cost so far</div><div class="num">${money0(t.actualCost)}</div></div>` : ""}`;
    $("#jobWarn").textContent = t.warnings.length ? "To fill in: " + t.warnings.join("; ") + "." : "";
    $("#soilNote").textContent = t.soil.cf ? `About ${t.soil.cf} cu ft of soil: ${t.soil.bags} bags of ${t.S.bag_cf} cu ft.` : "Add each bed (square feet) and pot so the app can work out compost bags.";
    $("#qbLines").innerHTML = t.qbLines.length ? `<div class="table-wrap"><table><thead><tr><th>Product / service</th><th>Description</th><th class="num">Qty</th><th class="num">Rate</th><th class="num">Amount</th><th class="num">Our cost</th></tr></thead>
      <tbody>${t.qbLines.map((q) => `<tr><td>${esc(q.item)}</td><td>${esc(q.desc)}</td><td class="num">${q.qty}</td><td class="num">${money(q.rate)}</td><td class="num">${money(q.amount)}</td><td class="num muted">${money(q.cost)}</td></tr>`).join("")}
      <tr><td colspan="4"><strong>Estimate total</strong></td><td class="num"><strong>${money(t.price)}</strong></td><td class="num muted">${money(t.cost)}</td></tr></tbody></table></div>` : `<p class="muted">Add plants, labor or materials.</p>`;
  }

  // =====================================================================
  // Property map: an aerial view with a numbered pin for each bed or pot.
  // Imagery and address lookup: Esri (ArcGIS Location Platform), with the
  // admin's free key saved in the flower settings. Sample mode uses Esri's
  // public imagery so the page can be tried without a key.
  // The map is made once and moved into each job page, so opening a line
  // doesn't redraw it.
  // =====================================================================
  const HOME = [33.5312, -111.9426]; // Paradise Valley, when there's no address yet
  const mapCtl = { el: null, map: null, pins: null, jobId: null, job: null, placing: null, ready: false, tileErrors: 0 };
  const photoCache = {};
  const mapKey = () => (state.settings && state.settings.map_key) || cfg.MAP_KEY || "";

  async function showPhotos() {
    const imgs = $$("img[data-src]");
    const need = [...new Set(imgs.map((i) => i.dataset.src).filter((x) => !photoCache[x]))];
    if (need.length) { try { Object.assign(photoCache, await S.photoUrls(need)); } catch (e) { console.warn(e); } }
    imgs.forEach((i) => { if (photoCache[i.dataset.src]) i.src = photoCache[i.dataset.src]; });
  }

  function mapHint(msg) {
    const h = mapCtl.el && $(".fl-map-hint", mapCtl.el);
    if (!h) return;
    const job = mapCtl.job, loc = job && mapCtl.placing != null ? (job.locations || [])[mapCtl.placing] : null;
    const text = msg || (loc ? `Tap the map where ${loc.name ? `“${esc(loc.name)}”` : `bed or pot ${mapCtl.placing + 1}`} is.` : "");
    h.innerHTML = text ? `<span>${text}</span>${loc ? ` <button type="button" class="ghost small" data-cancelplace>Cancel</button>` : ""}` : "";
    h.hidden = !text;
    const c = $("[data-cancelplace]", h);
    if (c) c.onclick = () => { mapCtl.placing = null; mapHint(); };
    mapCtl.el.classList.toggle("placing", !!loc);
  }

  async function geocode(addr) {
    const key = mapKey();
    const u = new URL(key ? "https://geocode-api.arcgis.com/arcgis/rest/services/World/GeocodeServer/findAddressCandidates" : "https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/findAddressCandidates");
    u.search = new URLSearchParams({ f: "json", singleLine: addr, maxLocations: "1", sourceCountry: "USA", location: `${HOME[1]},${HOME[0]}`, ...(key ? { token: key } : {}) }).toString();
    const r = await (await fetch(u)).json();
    if (r.error) throw new Error(/token|key/i.test(r.error.message || "") ? "The aerial map key doesn't work. Check it with Map setup." : r.error.message);
    const c = r.candidates && r.candidates[0];
    return c && c.score >= 75 ? { lat: c.location.y, lng: c.location.x } : null;
  }
  async function goToAddress(job, quiet) {
    if (!job.address) { if (!quiet) toast("Type the job address under Job details first.", true); return false; }
    try {
      const at = await geocode(job.address);
      if (!at) { if (!quiet) toast("Couldn't find that address. Drag the map to the property instead.", true); return false; }
      mapCtl.map.setView([at.lat, at.lng], 19);
      job.map = { lat: at.lat, lng: at.lng, zoom: 19 }; changed(job);
      return true;
    } catch (e) { if (!quiet) fail(e); return false; }
  }

  function openMapSetup() {
    const { m, close } = modal(`
      <h2>Set up the aerial map</h2>
      <p>The map uses Esri's satellite imagery and address search. It needs a free key, set up once:</p>
      <ol class="small">
        <li>Go to <a href="https://location.arcgis.com" target="_blank" rel="noopener">location.arcgis.com</a> and sign up for a free ArcGIS Location Platform account.</li>
        <li>Open the developer dashboard and create a new <strong>API key</strong>. Give it the <strong>Basemaps</strong> and <strong>Geocoding</strong> privileges. Limit it to the website <strong>harmony-horticulture.github.io</strong> and set it to expire in a year.</li>
        <li>Copy the key and paste it here.</li>
      </ol>
      <p class="small muted">The free plan covers far more map views and address look-ups than we use each month.</p>
      <div class="field"><label for="mkKey">Map key</label><input id="mkKey" value="${esc(mapKey())}" placeholder="AAPT…" autocomplete="off"></div>
      <div class="btn-row" style="justify-content:flex-end"><button type="button" class="secondary" data-close>Cancel</button><button type="button" id="mkSave">Save</button></div>`);
    $("#mkSave", m).onclick = async () => {
      const key = $("#mkKey", m).value.trim();
      const next = { ...(state.settings || {}), map_key: key };
      try {
        await S.saveSettings(next); state.settings = next; close();
        if (mapCtl.map) { mapCtl.map.remove(); }
        Object.assign(mapCtl, { el: null, map: null, pins: null, jobId: null, tileErrors: 0 });
        route(); toast(key ? "Map key saved." : "Map key removed.");
      } catch (e) { fail(e); }
    };
  }

  async function mountMap(job) {
    const slot = $("#mapSlot");
    if (!slot) return;
    const key = mapKey();
    if (!DEMO && !key) {
      slot.innerHTML = `<div class="fl-map-setup"><strong>Aerial map</strong><p class="small">See the property from above, with a numbered pin for each bed and pot. It takes a free map key, set up once.</p><button type="button" class="secondary small" id="mapSetup">Set up the aerial map</button></div>`;
      $("#mapSetup").onclick = openMapSetup;
      return;
    }
    await Promise.all([loadCss("vendor/leaflet/leaflet.css?v=1.9.4"), loadScript("vendor/leaflet/leaflet.js?v=1.9.4")]);
    if (!$("#mapSlot") || location.hash.indexOf(job.id) < 0) return; // moved on while loading
    const L = window.L;
    if (!mapCtl.el) {
      mapCtl.el = document.createElement("div");
      mapCtl.el.className = "fl-map-wrap";
      mapCtl.el.innerHTML = `<div class="fl-map-bar"><button type="button" class="secondary small" data-mapgo>Go to the address</button><button type="button" class="secondary small" data-mapme>Where am I</button><span style="flex:1"></span><button type="button" class="ghost small" data-mapsetup>Map setup</button></div>
        <div class="fl-map-hint" hidden></div><div class="fl-map"></div>`;
      const map = L.map($(".fl-map", mapCtl.el), { maxZoom: 21, zoomControl: true, tap: true });
      const url = key
        // World Imagery through the keyed basemap tile service (the static
        // basemap tiles service has no plain satellite style)
        ? `https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}?token=${encodeURIComponent(key)}`
        : "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";
      L.tileLayer(url, { maxNativeZoom: 19, maxZoom: 21, attribution: 'Powered by <a href="https://www.esri.com" target="_blank" rel="noopener">Esri</a> | Esri, Maxar, Earthstar Geographics' })
        .on("tileerror", () => { if (++mapCtl.tileErrors === 8 && key) mapHint("The aerial photos aren't loading. The map key may be wrong or expired: check it with Map setup."); })
        .addTo(map);
      map.attributionControl.setPrefix('<a href="https://leafletjs.com" target="_blank" rel="noopener">Leaflet</a>');
      mapCtl.pins = L.layerGroup().addTo(map);
      map.on("click", (e) => {
        const j = mapCtl.job;
        if (!j || mapCtl.placing == null) return;
        const loc = (j.locations || [])[mapCtl.placing];
        const i = mapCtl.placing;
        mapCtl.placing = null; mapHint();
        if (!loc) return;
        loc.lat = Math.round(e.latlng.lat * 1e7) / 1e7; loc.lng = Math.round(e.latlng.lng * 1e7) / 1e7;
        openLine = `locations:${i}`;
        changed(j); renderKeep(j);
        const line = $(`[data-table="locations"] [data-i="${i}"]`);
        if (line) line.scrollIntoView({ behavior: "smooth", block: "nearest" });
      });
      map.on("moveend", () => {
        const j = mapCtl.job;
        if (!mapCtl.ready || !j) return;
        const c = map.getCenter();
        j.map = { lat: Math.round(c.lat * 1e6) / 1e6, lng: Math.round(c.lng * 1e6) / 1e6, zoom: map.getZoom() };
        changed(j);
      });
      map.on("locationfound", (e) => { L.circleMarker(e.latlng, { radius: 8, color: "#FFFFFF", weight: 3, fillColor: "#2F80ED", fillOpacity: 1 }).addTo(mapCtl.pins); });
      map.on("locationerror", () => toast("Couldn't get your location. Allow location for this site and try again.", true));
      $("[data-mapgo]", mapCtl.el).onclick = () => goToAddress(mapCtl.job);
      $("[data-mapme]", mapCtl.el).onclick = () => map.locate({ setView: true, maxZoom: 19 });
      $("[data-mapsetup]", mapCtl.el).onclick = openMapSetup;
      $("[data-mapsetup]", mapCtl.el).hidden = DEMO && !key;
      mapCtl.map = map;
    }
    slot.appendChild(mapCtl.el);
    mapCtl.job = job;
    const map = mapCtl.map;
    map.invalidateSize();
    if (mapCtl.jobId !== job.id) {
      mapCtl.jobId = job.id; mapCtl.ready = false; mapCtl.placing = null;
      const pinned = (job.locations || []).filter((l) => l.lat != null);
      if (job.map) map.setView([job.map.lat, job.map.lng], job.map.zoom || 19);
      else if (pinned.length) map.fitBounds(L.latLngBounds(pinned.map((l) => [l.lat, l.lng])).pad(0.3), { maxZoom: 20 });
      else {
        map.setView(HOME, 13);
        if (job.address) await goToAddress(job, true);
      }
      setTimeout(() => { if (mapCtl.job === job) mapCtl.ready = true; }, 600);
    }
    drawPins(job);
    mapHint();
  }

  function drawPins(job) {
    const L = window.L;
    if (!L || !mapCtl.pins) return;
    mapCtl.pins.clearLayers();
    (job.locations || []).forEach((loc, i) => {
      if (loc.lat == null) return;
      const icon = L.divIcon({ className: `fl-pin ${String(loc.type || "Bed").toLowerCase()}`, html: `<span>${i + 1}</span>`, iconSize: [30, 30], iconAnchor: [15, 15] });
      const mk = L.marker([loc.lat, loc.lng], { icon, draggable: true, title: loc.name || `Bed or pot ${i + 1}` })
        .bindTooltip(`${i + 1}. ${esc(loc.name || "Bed or pot")}`, { direction: "top", offset: [0, -14] })
        .addTo(mapCtl.pins);
      mk.on("dragend", () => { const p = mk.getLatLng(); loc.lat = Math.round(p.lat * 1e7) / 1e7; loc.lng = Math.round(p.lng * 1e7) / 1e7; changed(job); });
      mk.on("click", () => {
        openLine = `locations:${i}`; renderKeep(job);
        const line = $(`[data-table="locations"] [data-i="${i}"]`);
        if (line) line.scrollIntoView({ behavior: "smooth", block: "nearest" });
      });
    });
  }

  // =====================================================================
  // Plant list page
  // =====================================================================
  const LIB_GROUPS = [
    { h: "The plant", f: [{ k: "plant", label: "Plant", wide: true }, { k: "variety", label: "Variety" }, { k: "color", label: "Color" }, { k: "size", label: "Pot size", ph: "4\", 1 gal" }, KIND_COL,
      { k: "season", label: "Season", type: "select", options: [["", "Any season"], ["Spring", "Spring"], ["Fall", "Fall"]] }] },
    { h: "How it comes", f: [{ k: "unit", label: "Comes as", type: "select", options: [["Flat", "Flats"], ["Each", "Single plants"]] }, { k: "per_flat", label: "Plants in a flat", type: "number" }] },
    { h: "Cost", f: [{ k: "cost", label: "Our cost per flat", type: "number", step: "0.01" }, { k: "cost_basis", label: "That cost", type: "select", options: [["Tax incl.", "Already includes tax"], ["Pre-tax", "Is before tax"]] },
      { k: "qb_item", label: "Bought", type: "select", options: [["Flowers - Wholesale", "Wholesale"], ["Flowers - Retail", "Retail"]] }] },
  ];
  let plFilter = { q: "", season: "", kind: "" }, plOpen = null;
  function renderPlantList() {
    const all = plantList();
    const words = plFilter.q.toLowerCase().split(/\s+/).filter(Boolean);
    const shown = all.map((p, i) => ({ p, i })).filter(({ p }) => (!plFilter.kind || (plFilter.kind === "Flower" ? C.isFlower(p) : !C.isFlower(p))) && (!plFilter.season || p.season === plFilter.season || !p.season) && words.every((w) => [p.plant, p.variety, p.color, p.size].join(" ").toLowerCase().includes(w)));
    const chip = (v, l) => `<button type="button" class="fl-chip${plFilter.season === v ? " on" : ""}" data-season="${v}">${l}</button>`;
    const kchip = (v, l) => `<button type="button" class="fl-chip${plFilter.kind === v ? " on" : ""}" data-kind="${v}">${l}</button>`;
    $("#view").innerHTML = `
      <div class="page-head"><div><p class="eyebrow"><a href="#">← ${esc(state.season || "Flower and garden planner")}</a></p><h1>Plant list</h1></div>
        <div class="btn-row"><span class="small muted" id="plSave"></span><button type="button" id="plAdd">+ Add a plant</button></div></div>
      <div class="card">
        <p class="small muted" style="margin-top:0">Every plant we use, to pick from on a job: start typing in a plant line's Plant box. It started with the Fall 2026 sheet. Add spring flowers here, and keep prices current.</p>
        <div class="fl-pl-tools"><input id="plSearch" type="search" placeholder="Search plants, colors, sizes" value="${esc(plFilter.q)}"><div class="fl-chips">${kchip("", "All plants")}${kchip("Flower", "Flowers")}${kchip("Edible", "Herbs and vegetables")}</div><div class="fl-chips">${chip("", "Any season")}${chip("Spring", "Spring")}${chip("Fall", "Fall")}</div></div>
        <p class="small muted">${shown.length} of ${all.length} plants</p>
        <div class="fl-lines" data-table="library">
          <div class="fl-line-head"><span>Plant</span><span class="num">Comes as</span><span class="num">Cost</span><span class="num">Season</span><span></span></div>
          ${shown.map(({ p, i }) => {
            const open = plOpen === p.id;
            return `<div class="fl-line${open ? " open" : ""}" data-i="${i}">
              <button type="button" class="fl-sum" data-toggle aria-expanded="${open}">
                <span class="fl-what"><strong>${esc(plantName(p)) || `<span class="muted">New plant</span>`}</strong><span class="small muted">${esc([C.kindOf(p), p.color, p.size].filter(Boolean).join(" · "))}</span></span>
                <span class="num" data-l="Comes as">${esc(comesAs(p))}</span><span class="num" data-l="Cost">${p.cost !== "" && p.cost != null ? money(Number(p.cost)) : `<span class="badge pending">No cost</span>`}</span><span class="num" data-l="Season">${esc(p.season || "Any")}</span>
                <span class="fl-chev" aria-hidden="true">${open ? "▴" : "▾"}</span></button>
              <div class="fl-form${open ? "" : " hidden"}">
                ${LIB_GROUPS.map((g) => `<div class="fl-group"><h3>${esc(g.h)}</h3><div class="fl-fields">${g.f.map((c) => `<div class="field${c.wide ? " wide" : ""}" data-f="${c.k}"><label>${esc(c.label)}</label>${cell(c, colVal(c, p), true)}</div>`).join("")}</div></div>`).join("")}
                <div class="btn-row fl-form-foot"><button type="button" class="danger small" data-del>Remove from the list</button><button type="button" class="small" data-toggle>Done</button></div>
              </div></div>`;
          }).join("") || `<p class="muted" style="padding:12px">No plants match.</p>`}
        </div>
      </div>`;
    const keep = () => { const y = window.scrollY; renderPlantList(); window.scrollTo(0, y); };
    $("#plSearch").oninput = (e) => { plFilter.q = e.target.value; const pos = e.target.selectionStart; renderPlantList(); const n = $("#plSearch"); n.focus(); n.setSelectionRange(pos, pos); };
    $$("[data-season]").forEach((b) => (b.onclick = () => { plFilter.season = b.dataset.season; renderPlantList(); }));
    $$(".fl-chip[data-kind]").forEach((b) => (b.onclick = () => { plFilter.kind = b.dataset.kind; renderPlantList(); }));
    $("#plAdd").onclick = () => {
      const x = { id: uid(), plant: "", variety: "", color: "", size: "", unit: "Flat", per_flat: 16, cost: "", cost_basis: "Tax incl.", qb_item: "Flowers - Wholesale", season: plFilter.season || "Spring", kind: plFilter.kind === "Edible" ? "Herb" : "Flower" };
      all.unshift(x); plOpen = x.id; plFilter.q = ""; renderPlantList();
      const n = $(`[data-table="library"] .fl-line.open [data-k="plant"]`); if (n) n.focus();
    };
    $$('[data-table="library"] [data-i]').forEach((line) => {
      const p = all[Number(line.dataset.i)];
      $$("[data-toggle]", line).forEach((b) => (b.onclick = () => {
        plOpen = plOpen === p.id ? null : p.id;
        if (!plOpen) all.sort((a, c) => plantName(a).localeCompare(plantName(c)));
        keep();
      }));
      $$("[data-k]", line).forEach((el) => (el.onchange = () => {
        const k = el.dataset.k;
        p[k] = el.type === "number" ? (el.value === "" ? "" : Number(el.value)) : el.value;
        if (k === "unit" && p.unit === "Each") p.per_flat = 1;
        savePlantList(); keep();
      }));
      const d = $("[data-del]", line);
      if (d) d.onclick = () => { all.splice(all.indexOf(p), 1); plOpen = null; savePlantList(true); keep(); };
      const unit = $('[data-k="unit"]', line);
      if (unit && unit.value === "Each") { $('[data-f="per_flat"]', line).classList.add("hidden"); $('[data-f="cost"] label', line).textContent = "Our cost per plant"; }
    });
  }

  // =====================================================================
  // Order list (season tally)
  // =====================================================================
  function renderOrder() {
    const jobs = seasonJobs();
    const T = C.seasonTally(jobs, state.settings);
    const short = (n) => esc(String(n).split(/[ ,]/)[0]);
    $("#view").innerHTML = `
      <div class="page-head"><div><p class="eyebrow"><a href="#">← ${esc(state.season)}</a></p><h1>Order list</h1></div>
        <div class="btn-row"><button type="button" class="secondary" id="dlOrder">Download Excel</button></div></div>
      ${[["Flowers", T.plants.filter((p) => p.kind === "Flower")], ["Herbs and vegetables", T.plants.filter((p) => p.kind !== "Flower")]].filter(([, rows]) => rows.length).map(([title, rows]) => `
      <div class="card"><h2 style="margin-top:0">${title} · ${rows.reduce((a, p) => a + (p.per > 1 ? p.units : 0), 0)} flats</h2>
        <div class="table-wrap"><table class="fl-order"><thead><tr><th>Plant</th><th>Variety</th><th>Color</th><th>Unit</th>${T.clients.map((c) => `<th class="num">${short(c)}</th>`).join("")}<th class="num">Total</th><th class="num">Plants</th><th class="num">Est. cost</th></tr></thead>
        <tbody>${rows.map((p) => `<tr><td>${esc(p.plant)}</td><td>${esc(p.variety)}</td><td>${esc(p.color)}</td><td class="small">${esc(p.unit)}</td>${T.clients.map((c) => `<td class="num">${p.by[c] || ""}</td>`).join("")}<td class="num"><strong>${p.units}</strong></td><td class="num">${p.plants}</td><td class="num">${money(p.cost)}</td></tr>`).join("")}</tbody></table></div></div>`).join("")}
      <div class="card"><h2 style="margin-top:0">Materials</h2>
        <div class="table-wrap"><table class="fl-order"><thead><tr><th>Item</th><th>Unit</th>${T.clients.map((c) => `<th class="num">${short(c)}</th>`).join("")}<th class="num">Total</th><th class="num">Est. cost</th></tr></thead>
        <tbody>${T.materials.map((m) => `<tr><td>${esc(m.item)}</td><td>${esc(m.unit)}</td>${T.clients.map((c) => `<td class="num">${m.by[c] || ""}</td>`).join("")}<td class="num"><strong>${Math.round(m.qty * 100) / 100}</strong></td><td class="num">${money(m.cost)}</td></tr>`).join("")}</tbody></table></div></div>`;
    $("#dlOrder").onclick = () => downloadSeason().catch(fail);
  }

  // =====================================================================
  // Branded Excel: summary, order list, materials, one tab per client
  // =====================================================================
  async function logoB64() {
    const buf = await (await fetch("assets/logo.png")).arrayBuffer();
    let bin = "";
    new Uint8Array(buf).forEach((b) => (bin += String.fromCharCode(b)));
    return btoa(bin);
  }
  async function downloadSeason(onlyJobs) {
    await loadScript("vendor/exceljs.min.js");
    const jobs = onlyJobs || seasonJobs();
    const wb = new window.ExcelJS.Workbook();
    wb.creator = "Harmony Horticulture";
    const logo = wb.addImage({ base64: await logoB64(), extension: "png" });
    const F = "Montserrat", BROWN = "FF5F351B", PINK = "FFF065A5", GREEN = "FF009344", PANEL = "FFF2F2F2";
    const used = new Set();
    function sheet(name, title, sub, cols, rows, totals) {
      let n = String(name).replace(/[\[\]:*?\/\\]/g, " ").slice(0, 31), k = 2;
      while (used.has(n.toLowerCase())) n = String(name).slice(0, 27) + ` (${k++})`;
      used.add(n.toLowerCase());
      const ws = wb.addWorksheet(n, { views: [{ state: "frozen", ySplit: 6, showGridLines: false }], pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
        headerFooter: { oddFooter: '&L&"Montserrat"&8Harmony Horticulture&R&"Montserrat"&8Page &P of &N' } });
      ws.columns = cols.map((c) => ({ width: c.w }));
      ws.addImage(logo, { tl: { col: 0.15, row: 0.15 }, ext: { width: 131, height: 96 } });
      for (let i = 1; i <= 5; i++) ws.getRow(i).height = i === 5 ? 12 : 21;
      const tc = cols.length > 2 ? 3 : 2;
      Object.assign(ws.getCell(2, tc), { value: title.toUpperCase(), font: { name: F, size: 16, color: { argb: BROWN } } });
      Object.assign(ws.getCell(3, tc), { value: sub.toUpperCase(), font: { name: F, size: 9, bold: true, color: { argb: PINK } } });
      Object.assign(ws.getCell(4, tc), { value: `Prepared ${new Date().toLocaleDateString("en-US")}`, font: { name: F, size: 8, color: { argb: "FF595959" } } });
      const h = ws.getRow(6);
      cols.forEach((c, i) => Object.assign(h.getCell(i + 1), { value: c.h, font: { name: F, size: 10, bold: true, color: { argb: "FFFFFFFF" } }, fill: { type: "pattern", pattern: "solid", fgColor: { argb: BROWN } }, alignment: { vertical: "middle", wrapText: true, horizontal: c.money || c.n ? "right" : "left" } }));
      h.height = 30;
      const all = totals ? rows.concat([Object.assign(totals, { total: true })]) : rows;
      all.forEach((row, ri) => {
        const xr = ws.getRow(7 + ri);
        cols.forEach((c, i) => {
          const cell = xr.getCell(i + 1);
          cell.value = row[i] === undefined || row[i] === "" ? null : row[i];
          cell.font = { name: F, size: 10, bold: !!row.total, color: { argb: row.total ? BROWN : "FF1A1A1A" } };
          cell.alignment = { vertical: "top", wrapText: !!c.wrap, horizontal: c.money || c.n ? "right" : "left" };
          if (c.money) cell.numFmt = '"$"#,##0.00';
          if (c.date) cell.numFmt = "mm/dd/yyyy";
          if (!row.total && ri % 2) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: PANEL } };
          if (row.total) cell.border = { top: { style: "medium", color: { argb: GREEN } } };
        });
      });
      return ws;
    }
    const season = jobs[0] ? jobs[0].season : state.season;
    const d = (iso) => (iso ? new Date(iso + "T12:00:00") : null);
    const tot = jobs.map((j) => ({ j, t: C.jobTotals(j, state.settings) }));
    const sum = (f) => tot.reduce((a, x) => a + (f(x) || 0), 0);
    if (!onlyJobs) {
      sheet("Summary", `${season} flowers and garden`, `${jobs.length} clients`, [{ h: "Client", w: 26 }, { h: "Install date", w: 13, date: true }, { h: "Status", w: 14 }, { h: "QuickBooks est. #", w: 14 }, { h: "Flats", w: 8, n: true },
        { h: "Plants", w: 9, n: true }, { h: "Labor hours", w: 10, n: true }, { h: "Our cost", w: 13, money: true }, { h: "Client price", w: 13, money: true }, { h: "Profit", w: 13, money: true }, { h: "Actual cost", w: 13, money: true }],
        tot.map(({ j, t }) => [j.client_name, d(j.install_date), j.status, j.qb_estimate, t.flats, t.plantCount, t.hours, t.cost, t.price, t.profit, t.actualCost]),
        ["Total", null, "", "", sum((x) => x.t.flats), sum((x) => x.t.plantCount), sum((x) => x.t.hours), sum((x) => x.t.cost), sum((x) => x.t.price), sum((x) => x.t.profit), null]);
      const T = C.seasonTally(jobs, state.settings);
      sheet("Order list", "Plant order list", season, [{ h: "Kind", w: 11 }, { h: "Plant", w: 24, wrap: true }, { h: "Variety", w: 20, wrap: true }, { h: "Color", w: 14 }, { h: "Unit", w: 16 },
        ...T.clients.map((c) => ({ h: c, w: 10, n: true })), { h: "Total", w: 9, n: true }, { h: "Plants", w: 9, n: true }, { h: "Est. cost", w: 12, money: true }],
        T.plants.map((p) => [p.kind, p.plant, p.variety, p.color, p.unit, ...T.clients.map((c) => p.by[c] || null), p.units, p.plants, p.cost]));
      sheet("Materials", "Materials order list", season, [{ h: "Item", w: 30, wrap: true }, { h: "Unit", w: 10 }, ...T.clients.map((c) => ({ h: c, w: 10, n: true })), { h: "Total", w: 9, n: true }, { h: "Est. cost", w: 12, money: true }],
        T.materials.map((m) => [m.item, m.unit, ...T.clients.map((c) => m.by[c] || null), Math.round(m.qty * 100) / 100, m.cost]));
    }
    tot.forEach(({ j, t }) => {
      const sub = `${season}${j.install_date ? " · install " + nice(j.install_date) : ""}${j.address ? " · " + j.address : ""}`;
      const ws = sheet(j.client_name || "Client", `${j.client_name} estimate`, sub, [{ h: "Section", w: 12 }, { h: "Item", w: 28, wrap: true }, { h: "Detail", w: 26, wrap: true }, { h: "Qty", w: 9, n: true }, { h: "Unit", w: 14 },
        { h: "Our cost", w: 12, money: true }, { h: "Client price", w: 12, money: true }, { h: "Ordered", w: 9, n: true }, { h: "Used", w: 9, n: true }],
        [...t.plants.map((x) => [C.isFlower(x.p) ? "Flowers" : "Herbs & veg", [x.p.plant, x.p.variety].filter(Boolean).join(" "), [x.p.color, x.p.size, x.p.where].filter(Boolean).join(" · "), x.c.units, x.p.unit === "Each" ? "each" : `flat of ${x.p.per_flat}`, x.c.cost, x.c.price, x.p.ordered, x.p.used]),
          ...t.labor.map((x) => ["Labor", x.l.person, x.l.task, x.c.hours, "hours", x.c.cost, x.c.price, x.l.actual_hours, null]),
          ...t.materials.map((x) => ["Materials", x.m.item, x.m.notes || "", x.m.qty, x.m.unit, x.c.cost, x.c.price, x.m.ordered, x.m.used]),
          [], ["QuickBooks", "Product / service", "Description", "Qty", "Rate", "Our cost", "Amount"],
          ...t.qbLines.map((q) => ["", q.item, q.desc, q.qty, q.rate, q.cost, q.amount])],
        ["Total", "", "", null, "", t.cost, t.price]);
      ws.getColumn(5).numFmt = "General";
    });
    const buf = await wb.xlsx.writeBuffer();
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
    a.download = onlyJobs ? `${onlyJobs[0].client_name} - ${season} Flowers Estimate.xlsx` : `Harmony Horticulture ${season} Flowers.xlsx`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }

  start();
})();
