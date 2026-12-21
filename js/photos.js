// =====================================================================
// Photo library
//   Admins: every report photo, marked Harmony (fine for marketing), NDA
//   or Personal. A marketing login (Erin) sees only Harmony photos from
//   clients without an NDA, and nothing else in the apps.
// Each photo's use is set on its report item (Photo use) and a client's
// NDA tick makes all of that client's photos NDA.
// Table and rules: supabase/22_photo_privacy.sql. Sample: photos.html?demo
// =====================================================================
(function () {
  const cfg = window.HH_CONFIG || {};
  const params = new URLSearchParams(location.search);
  const DEMO = params.has("demo") || !(cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY);
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const q = DEMO ? "?demo" + (params.get("demo") ? "=" + encodeURIComponent(params.get("demo")) : "") : "";
  const USES = { harmony: ["Harmony", "green", "Fine for marketing"], nda: ["NDA", "pink", "Never shared outside Harmony"], personal: ["Personal", "brown", "Admins only, never shared"] };
  const nice = (iso) => {
    if (!iso) return "";
    const [y, m, d] = String(iso).slice(0, 10).split("-").map(Number);
    return new Date(y, m - 1, d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  };
  let toastTimer;
  function toast(msg, isError) {
    const t = $("#toast");
    t.textContent = msg; t.className = "toast" + (isError ? " error" : "");
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.add("hidden"), isError ? 7000 : 3000);
  }
  function friendly(e) {
    const msg = (e && (e.message || String(e))) || "Something went wrong.";
    if (/marketing_photos/.test(msg) && /does not exist|Could not find/.test(msg)) return "The photo library isn't set up in Supabase yet. Run supabase/22_photo_privacy.sql.";
    if (/Failed to fetch|NetworkError/i.test(msg)) return "Can't reach the server. Check your connection and try again.";
    return msg;
  }

  function liveStore() {
    const sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true } });
    const ok = (res) => { if (res.error) throw new Error(res.error.message); return res.data; };
    return {
      async me() {
        const { data } = await sb.auth.getSession();
        if (!data.session) return null;
        return ok(await sb.from("profiles").select("*").eq("id", data.session.user.id).single());
      },
      async signIn(email, password) { ok(await sb.auth.signInWithPassword({ email, password })); },
      async signOut() { await sb.auth.signOut(); },
      async photos() {
        const out = [];
        for (let from = 0; ; from += 1000) {
          const page = ok(await sb.from("marketing_photos").select("*").order("taken_on", { ascending: false }).range(from, from + 999));
          out.push(...page);
          if (page.length < 1000) break;
        }
        return out;
      },
      // Signed links, a page at a time
      async urls(paths) {
        if (!paths.length) return {};
        const data = ok(await sb.storage.from("report-photos").createSignedUrls(paths, 3600));
        return Object.fromEntries(data.filter((x) => x.signedUrl).map((x) => [x.path, x.signedUrl]));
      },
    };
  }

  function demoStore() {
    const role = params.get("demo") === "marketing" ? "marketing" : "admin";
    const art = (hue, label) => "data:image/svg+xml;utf8," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="hsl(${hue},45%,72%)"/><stop offset="1" stop-color="hsl(${hue + 30},40%,38%)"/></linearGradient></defs><rect width="640" height="480" fill="url(#g)"/><circle cx="480" cy="120" r="60" fill="hsla(45,90%,80%,0.7)"/><path d="M0 380 Q160 300 320 370 T640 340 V480 H0Z" fill="hsla(${hue + 60},35%,28%,0.8)"/><text x="32" y="450" font-family="Montserrat,Arial" font-size="28" fill="#fff">${label}</text></svg>`);
    const P = (i, client, use, caption, hue, daysAgo) => ({ id: "d" + i, path: "demo/" + i, client_name: client, property: client, photo_use: use, caption, taken_on: new Date(Date.now() - daysAgo * 864e5).toISOString().slice(0, 10), w: 640, h: 480, _url: art(hue, caption.split(" ").slice(0, 3).join(" ")) });
    const all = [
      P(1, "Marigold Residence", "harmony", "Winter flowers in the front courtyard pots", 330, 4),
      P(2, "Marigold Residence", "harmony", "New lantana along the entry walk", 20, 9),
      P(3, "Palo Verde Estate", "nda", "Pool terrace before the redo", 190, 6),
      P(4, "Agave Residence", "harmony", "Agave and golden barrel bed after cleanup", 100, 12),
      P(5, "Desert Bloom Residence", "personal", "Owner's family garden party setup", 280, 15),
      P(6, "Ocotillo Residence", "harmony", "Citrus grove after fertilizing", 60, 21),
      P(7, "Saguaro Heights HOA", "harmony", "Entry monument with holiday lights", 220, 30),
      P(8, "Palo Verde Estate", "nda", "Courtyard fountain beds", 150, 33),
    ];
    return {
      async me() { return { id: "u1", full_name: role === "marketing" ? "Erin Demo" : "Kasey Demo", role, active: true }; },
      async signIn() {}, async signOut() {},
      async photos() { return role === "marketing" ? all.filter((p) => p.photo_use === "harmony") : all; },
      async urls(paths) { return Object.fromEntries(all.filter((p) => paths.includes(p.path)).map((p) => [p.path, p._url])); },
    };
  }

  const S = DEMO ? demoStore() : liveStore();
  const state = { me: null, photos: [], urls: {}, use: "harmony", client: "", q: "", shown: 60 };
  const isAdmin = () => state.me && state.me.role === "admin";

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
      </form>`;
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
      if (!["admin", "marketing"].includes(state.me.role)) return showAuth("The photo library is for admins and marketing.");
      state.photos = await S.photos();
    } catch (e) {
      $("#loading").classList.add("hidden");
      return showAuth(friendly(e));
    }
    $("#loading").classList.add("hidden");
    $("#authView").classList.add("hidden");
    $("#appView").classList.remove("hidden");
    $("#demoBanner").classList.toggle("hidden", !DEMO);
    $("#whoName").textContent = state.me.full_name || state.me.email || "";
    $("#whoRole").textContent = isAdmin() ? "Admin" : "Marketing";
    $("#sideNav").innerHTML = isAdmin()
      ? `<a class="nav-link" href="home.html${q}">All apps</a><a class="nav-link" href="dashboard.html${q}">Dashboard</a><a class="nav-link active" href="photos.html${q}">Photo library</a><a class="nav-link" href="index.html${q}">Reports</a><a class="nav-link" href="programs.html${q}#clients">Client programs</a>`
      : `<a class="nav-link active" href="photos.html${q}">Photo library</a>`;
    $("#bottomNav").innerHTML = isAdmin() ? `<a class="nav-link" href="dashboard.html${q}">Dashboard</a><a class="nav-link active" href="photos.html${q}">Photos</a><a class="nav-link" href="index.html${q}">Reports</a><a class="nav-link" href="home.html${q}">All apps</a>` : "";
    const out = async () => { await S.signOut(); location.reload(); };
    $("#signOutBtn").onclick = out; $("#signOutBtnMobile").onclick = out;
    render();
  }

  function filtered() {
    const words = state.q.toLowerCase().split(/\s+/).filter(Boolean);
    return state.photos.filter((p) => (!isAdmin() || state.use === "all" || p.photo_use === state.use)
      && (!state.client || p.client_name === state.client)
      && words.every((w) => `${p.caption} ${p.client_name} ${p.property}`.toLowerCase().includes(w)));
  }

  async function render() {
    const list = filtered();
    const shown = list.slice(0, state.shown);
    const need = shown.map((p) => p.path).filter((x) => !state.urls[x]);
    const clients = [...new Set(state.photos.map((p) => p.client_name).filter(Boolean))].sort();
    const count = (u) => state.photos.filter((p) => p.photo_use === u).length;
    $("#view").innerHTML = `
      <div class="page-head"><div><p class="eyebrow">${isAdmin() ? "Office" : "Marketing"}</p><h1>Photo library</h1></div></div>
      <p class="pg-intro muted">${isAdmin()
        ? "Every photo from our reports. <b>Harmony</b> photos are fine for marketing, and they're all a marketing login can see. <b>NDA</b> photos (any client with the NDA tick, or marked NDA on the report item) and <b>Personal</b> photos never leave Harmony. Change a photo's use on its report item, under Photo use."
        : "Photos from our client work that are cleared for marketing. Tap a photo to see it full size and download it. Please don't post a client's name or address with a photo."}</p>
      <div class="ph-filters">
        ${isAdmin() ? `<div class="ph-seg" role="group" aria-label="Photo use">${[["harmony", `Harmony (${count("harmony")})`], ["nda", `NDA (${count("nda")})`], ["personal", `Personal (${count("personal")})`], ["all", "All"]].map(([k, l]) => `<button type="button" class="small ${state.use === k ? "" : "secondary"}" data-use="${k}" aria-pressed="${state.use === k}">${esc(l)}</button>`).join("")}</div>` : ""}
        <select id="phClient" aria-label="Client"><option value="">Every client</option>${clients.map((c) => `<option ${c === state.client ? "selected" : ""}>${esc(c)}</option>`).join("")}</select>
        <input id="phFind" type="search" placeholder="Search captions" value="${esc(state.q)}">
      </div>
      ${list.length ? `<div class="ph-grid">${shown.map((p, i) => `<button type="button" class="ph-card" data-i="${i}">
          <span class="ph-img">${state.urls[p.path] ? `<img src="${esc(state.urls[p.path])}" alt="${esc(p.caption)}" loading="lazy">` : ""}</span>
          <span class="ph-cap"><strong>${esc(p.caption || "No caption")}</strong><span>${esc([isAdmin() || p.photo_use === "harmony" ? p.client_name : "", nice(p.taken_on)].filter(Boolean).join(" · "))}</span></span>
          ${isAdmin() ? `<span class="pg-tag ${USES[p.photo_use][1]} ph-use">${esc(USES[p.photo_use][0])}</span>` : ""}
        </button>`).join("")}</div>
        ${list.length > shown.length ? `<div class="btn-row" style="justify-content:center;margin-top:16px"><button type="button" class="secondary" id="phMore">Show more (${list.length - shown.length})</button></div>` : ""}`
        : `<div class="card pg-empty"><p>No photos match.</p></div>`}`;
    $$("[data-use]").forEach((b) => (b.onclick = () => { state.use = b.dataset.use; state.shown = 60; render(); }));
    $("#phClient").onchange = (e) => { state.client = e.target.value; state.shown = 60; render(); };
    let t; $("#phFind").oninput = (e) => { clearTimeout(t); t = setTimeout(() => { state.q = e.target.value; state.shown = 60; render().then(() => { const f = $("#phFind"); f.focus(); f.setSelectionRange(f.value.length, f.value.length); }); }, 250); };
    if ($("#phMore")) $("#phMore").onclick = () => { state.shown += 60; render(); };
    $$("[data-i]").forEach((b) => (b.onclick = () => openPhoto(shown[Number(b.dataset.i)])));
    if (need.length) {
      try { Object.assign(state.urls, await S.urls(need)); } catch (e) { toast(friendly(e), true); return; }
      shown.forEach((p, i) => { const box = $(`[data-i="${i}"] .ph-img`); if (box && state.urls[p.path] && !box.firstChild) box.innerHTML = `<img src="${esc(state.urls[p.path])}" alt="${esc(p.caption)}" loading="lazy">`; });
    }
  }

  function openPhoto(p) {
    const url = state.urls[p.path];
    const root = $("#modalRoot");
    const name = `${(p.client_name && (isAdmin() || p.photo_use === "harmony") ? p.client_name + " " : "")}${p.taken_on || ""}`.replace(/[\\/:*?"<>|]+/g, "").trim() || "photo";
    root.innerHTML = `<div class="modal-back"><div class="modal wide ph-modal" role="dialog" aria-modal="true">
      <img src="${esc(url || "")}" alt="${esc(p.caption)}">
      <p><strong>${esc(p.caption || "No caption")}</strong></p>
      <p class="small muted">${esc([p.client_name, p.property !== p.client_name ? p.property : "", nice(p.taken_on)].filter(Boolean).join(" · "))}${isAdmin() ? ` · <span class="pg-tag ${USES[p.photo_use][1]}">${esc(USES[p.photo_use][0])}</span> ${esc(USES[p.photo_use][2])}` : ""}</p>
      <div class="btn-row">${p.photo_use === "harmony" ? `<button type="button" id="phDl">Download</button>` : ""}
        ${isAdmin() && p.report_id ? `<a class="btn secondary" href="index.html${q}#/report/${esc(p.report_id)}">Open the report</a>` : ""}
        <button type="button" class="secondary" data-close>Close</button></div>
    </div></div>`;
    const close = () => { root.innerHTML = ""; };
    $(".modal-back", root).onclick = (e) => { if (e.target.classList.contains("modal-back")) close(); };
    $$("[data-close]", root).forEach((b) => (b.onclick = close));
    if ($("#phDl")) $("#phDl").onclick = async () => {
      try {
        const blob = await (await fetch(url)).blob();
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob); a.download = `Harmony Horticulture ${name}.${/png/.test(blob.type) ? "png" : /svg/.test(blob.type) ? "svg" : "jpg"}`;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      } catch (e) { toast("Couldn't download that photo. Try again.", true); }
    };
  }

  start();
})();
