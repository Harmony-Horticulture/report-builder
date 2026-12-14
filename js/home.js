// =====================================================================
// Harmony Horticulture: one home page for every app.
//
// Signs in with the same login as the Time Tracker, Reports, SOPs and
// Harmony Leads, reads the person's role from their profile, and shows a
// tile for each app that role can use. Admins see the office apps too.
// Showing or hiding a tile is only for tidiness: each app and the
// database's security rules still check the role themselves.
//
//   home.html                    live
//   home.html?demo               sample admin view, nothing real
//   home.html?demo=consultant    sample consultant view
// =====================================================================
(function () {
  const cfg = window.HH_CONFIG || {};
  const params = new URLSearchParams(location.search);
  const DEMO = params.has("demo") || !(cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY);
  const $ = (sel) => document.querySelector(sel);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const TT = (cfg.TIME_TRACKER_URL || "https://harmony-horticulture.github.io/time-tracker/").replace(/\/?$/, "/");
  const q = DEMO ? "?demo" : "";
  const ROLE_NAMES = { admin: "Admin", technician: "Technician", consultant: "Consultant" };

  const svg = (p) => `<svg viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`;
  const ICONS = {
    time: svg('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>'),
    report: svg('<path d="M14 3H6.5A1.5 1.5 0 0 0 5 4.5v15A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>'),
    sops: svg('<path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H10a2 2 0 0 1 2 2v14a1.5 1.5 0 0 0-1.5-1.5h-5A1.5 1.5 0 0 1 4 17z"/><path d="M20 5.5A1.5 1.5 0 0 0 18.5 4H14a2 2 0 0 0-2 2v14a1.5 1.5 0 0 1 1.5-1.5h5a1.5 1.5 0 0 0 1.5-1.5z"/>'),
    leads: svg('<rect x="3" y="4" width="5" height="16" rx="1.2"/><rect x="9.5" y="4" width="5" height="11" rx="1.2"/><rect x="16" y="4" width="5" height="7" rx="1.2"/>'),
    list: svg('<path d="M9 6h12M9 12h12M9 18h12"/><circle cx="4" cy="6" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="18" r="1"/>'),
    dash: svg('<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'),
    forecast: svg('<path d="M3 17l5-5 4 3 8-8"/><path d="M15 7h5v5"/>'),
    statement: svg('<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 9l2 2 4-4M9 15h6"/>'),
    flower: svg('<circle cx="12" cy="9" r="2.2"/><path d="M12 6.8c0-2.5 3-3.3 3.6-1.2.4 1.6-1.3 3-3.6 3.4M14.2 9c2.5 0 3.3 3 1.2 3.6-1.6.4-3-1.3-3.4-3.6M12 11.2c0 2.5-3 3.3-3.6 1.2-.4-1.6 1.3-3 3.6-3.4M9.8 9c-2.5 0-3.3-3-1.2-3.6 1.6-.4 3 1.3 3.4 3.6"/><path d="M12 12v9M12 17c-2 0-3.5-1-4-2.5M12 18c2 0 3.5-1 4-2.5"/>'),
    people: svg('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.3c2.1.7 3.5 2.8 3.5 5.7"/>'),
    plus: svg('<circle cx="12" cy="12" r="8.5"/><path d="M12 8v8M8 12h8"/>'),
    receipt: svg('<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6M9 16h3"/>'),
    car: svg('<path d="M5 17h14M6.5 17l1.6-5.2A2 2 0 0 1 10 10.4h4a2 2 0 0 1 1.9 1.4L17.5 17"/><circle cx="8" cy="18.5" r="1.5"/><circle cx="16" cy="18.5" r="1.5"/>'),
    newreport: svg('<path d="M14 3H6.5A1.5 1.5 0 0 0 5 4.5v15A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5V8z"/><path d="M14 3v5h5M12 11v6M9 14h6"/>'),
    timereports: svg('<rect x="3.5" y="4.5" width="17" height="16" rx="2"/><path d="M3.5 9h17M8 3v3M16 3v3M8 13h3M8 16.5h6"/>'),
  };

  // Every app, and who can use it. "everyone" = consultants, technicians and admins.
  const APPS = [
    { group: "everyday", who: "everyone", icon: "time", name: "Time Tracker", what: "Log time, clock in and out, send in receipts and log mileage.", href: TT },
    { group: "everyday", who: "everyone", icon: "report", name: "Reports", what: "Write client property reports and punch lists, then send them.", href: "index.html" + q },
    { group: "everyday", who: "everyone", icon: "sops", name: "SOPs", what: "How we do things, step by step. Read or download any SOP.", href: "sops.html" + q },
    { group: "quick", who: "everyone", icon: "plus", name: "Log time", what: "Clock in or out, or log hours for a client.", href: TT + "#log" },
    { group: "quick", who: "everyone", icon: "newreport", name: "New report", what: "Start a report for the property you're at.", href: "index.html" + q + "#/new" },
    { group: "quick", who: "everyone", icon: "receipt", name: "Send in a receipt", what: "Snap the receipt and say which client it's for.", href: TT + "#receipts" },
    { group: "quick", who: "everyone", icon: "car", name: "Log mileage", what: "Add a work drive and see what's been paid.", href: TT + "#mileage" },
    { group: "quick", who: "everyone", icon: "time", name: "My time", what: "Your week, your clock punches and your time card.", href: TT + "#mytime" },
    { group: "office", who: "admin", icon: "leads", name: "Harmony Leads", what: "The leads board: who to call today, next steps and the pipeline.", href: "leads-app/" + q },
    { group: "office", who: "admin", icon: "list", name: "Leads list", what: "Every lead with intake answers and photos, Copy for QuickBooks and Excel.", href: "leads.html" + q },
    { group: "office", who: "admin", icon: "dash", name: "Admin dashboard", what: "Cash, money owed to us and what we owe, at a glance.", href: "dashboard.html" + q },
    { group: "office", who: "admin", icon: "forecast", name: "Cash forecast", what: "What's coming in and going out over the next weeks.", href: "dashboard.html" + q + "#forecast" },
    { group: "office", who: "admin", icon: "statement", name: "Statement check", what: "Check a vendor statement against QuickBooks before paying.", href: "statements.html" + q },
    { group: "office", who: "admin", icon: "flower", name: "Flower and garden planner", what: "Seasonal flowers, herbs and vegetables: pricing and the order list.", href: "flowers.html" + q },
    { group: "office", who: "admin", icon: "timereports", name: "Time reports", what: "Everyone's time, Not billed yet, and the QuickBooks files.", href: TT + "#review" },
    { group: "office", who: "admin", icon: "people", name: "People and access", what: "Invite someone, set their role (admin, consultant, technician) or switch them off.", href: TT + "#people" },
  ];
  const GROUPS = [
    { id: "everyday", title: "Everyday" },
    { id: "quick", title: "Shortcuts" },
    { id: "office", title: "Office", note: "Admins only" },
  ];
  const canUse = (app, role) => app.who === "everyone" || app.who === role;

  function render(user) {
    const role = user.role;
    const first = String(user.full_name || user.email || "").trim().split(/\s+/)[0];
    const h = new Date().getHours();
    $("#hello").textContent = `${h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening"}${first ? ", " + first : ""}`;
    $("#whoName").textContent = user.full_name || user.email || "";
    $("#whoRole").textContent = ROLE_NAMES[role] || "Consultant";
    $("#tiles").innerHTML = GROUPS.map((g) => {
      const apps = APPS.filter((a) => a.group === g.id && canUse(a, role));
      if (!apps.length) return "";
      return `<section class="hm-group">
        <h2>${esc(g.title)}${g.note ? ` <span class="hm-note">${esc(g.note)}</span>` : ""}</h2>
        <div class="hm-grid">${apps.map((a) => `
          <a class="hm-tile" href="${esc(a.href)}">
            <span class="hm-icon">${ICONS[a.icon]}</span>
            <span class="hm-text"><strong>${esc(a.name)}</strong><span>${esc(a.what)}</span></span>
          </a>`).join("")}
        </div>
      </section>`;
    }).join("");
  }

  // ------------------------------------------------------------------
  // Sign in (same login as every other app)
  // ------------------------------------------------------------------
  let sb = null;
  async function me() {
    if (DEMO) {
      const role = params.get("demo") === "consultant" ? "consultant" : params.get("demo") === "technician" ? "technician" : "admin";
      return { full_name: role === "admin" ? "Krista Demo" : "Casey Consultant", role, active: true };
    }
    sb = sb || window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true } });
    const { data } = await sb.auth.getSession();
    if (!data.session) return null;
    const res = await sb.from("profiles").select("id, email, full_name, role, active").eq("id", data.session.user.id).single();
    if (res.error) throw new Error(res.error.message);
    return res.data;
  }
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
      <p class="small muted" style="text-align:center;margin-top:14px">Same email and password as the Time Tracker and the Reports app. Forgot it? Use <a href="${esc(TT)}">Forgot password</a> on the Time Tracker.</p>`;
    $("#signInForm").onsubmit = async (e) => {
      e.preventDefault();
      const r = await sb.auth.signInWithPassword({ email: $("#em").value.trim(), password: $("#pw").value });
      if (r.error) return showAuth(/Invalid login/i.test(r.error.message) ? "That email and password don't match." : r.error.message);
      start();
    };
  }
  async function start() {
    let user;
    try { user = await me(); } catch (e) { return showAuth(e.message); }
    if (!user) return showAuth();
    if (!user.active) return showAuth("Your account is switched off. Ask an admin.");
    $("#loading").classList.add("hidden");
    $("#authView").classList.add("hidden");
    $("#appView").classList.remove("hidden");
    if (DEMO) {
      $("#demoBanner").classList.remove("hidden");
      $("#demoBanner").innerHTML = `Demo: ${user.role === "admin" ? `the admin view. <a href="home.html?demo=consultant">See the consultant view</a>` : `the consultant view. <a href="home.html?demo">See the admin view</a>`}`;
    }
    render(user);
    $("#signOutBtn").onclick = async () => { if (sb) await sb.auth.signOut(); location.reload(); };
  }
  start();
})();
