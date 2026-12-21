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
  const ROLE_NAMES = { admin: "Admin", technician: "Technician", consultant: "Consultant", marketing: "Marketing" };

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
    calendar: svg('<rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4M8 14l2 2 4-4"/>'),
    todo: svg('<rect x="4" y="3.5" width="16" height="17" rx="2"/><path d="M8 8.5l1.5 1.5L12 7.5M8 14.5l1.5 1.5 2.5-2.5M14 9h3M14 15h3"/>'),
    photo: svg('<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="8.5" cy="10" r="1.8"/><path d="M21 16l-5-5-8 8"/>'),
    timereports: svg('<rect x="3.5" y="4.5" width="17" height="16" rx="2"/><path d="M3.5 9h17M8 3v3M16 3v3M8 13h3M8 16.5h6"/>'),
  };

  // Every app, and who can use it. "everyone" = consultants, technicians and admins.
  const APPS = [
    { group: "everyday", who: "everyone", icon: "time", name: "Time Tracker", what: "Log time, clock in and out, send in receipts and log mileage.", href: TT },
    { group: "everyday", who: "everyone", icon: "report", name: "Reports", what: "Write client property reports and punch lists, then send them.", href: "index.html" + q },
    { group: "everyday", who: "everyone", icon: "sops", name: "SOPs", what: "How we do things, step by step. Read or download any SOP.", href: "sops.html" + q },
    { group: "everyday", who: "everyone", icon: "todo", name: "To-do list", what: "Tag a teammate on a to-do and get email reminders. Proposals to review live here too.", href: "todos.html" + q },
    { group: "quick", who: "everyone", icon: "plus", name: "Log time", what: "Clock in or out, or log hours for a client.", href: TT + "#log" },
    { group: "quick", who: "everyone", icon: "newreport", name: "New report", what: "Start a report for the property you're at.", href: "index.html" + q + "#/new" },
    { group: "quick", who: "everyone", icon: "receipt", name: "Send in a receipt", what: "Snap the receipt and say which client it's for.", href: TT + "#receipts" },
    { group: "quick", who: "everyone", icon: "car", name: "Log mileage", what: "Add a work drive and see what's been paid.", href: TT + "#mileage" },
    { group: "quick", who: "everyone", icon: "time", name: "My time", what: "Your week, your clock punches and your time card.", href: TT + "#mytime" },
    { group: "office", who: "admin", icon: "leads", name: "Harmony Leads", what: "The leads board: who to call today, next steps and the pipeline.", href: "leads-app/" + q },
    { group: "office", who: "admin", icon: "list", name: "Leads list", what: "Every lead with intake answers and photos, Copy for QuickBooks and Excel.", href: "leads.html" + q },
    { group: "office", who: "admin", icon: "dash", name: "Dashboard", what: "Items due, approvals waiting, leads to call and the week's work.", href: "dashboard.html" + q },
    { group: "office", who: "admin", icon: "calendar", name: "Client programs", what: "Each client's recurring services and who's due where this week.", href: "programs.html" + q + "#due" },
    { group: "office", who: "photos", icon: "photo", name: "Photo library", what: "Report photos marked Harmony, NDA or Personal. Marketing sees only Harmony photos.", href: "photos.html" + q },
    { group: "office", who: "admin", icon: "flower", name: "Flower and garden planner", what: "Seasonal flowers, herbs and vegetables: pricing and the order list.", href: "flowers.html" + q },
    { group: "office", who: "admin", icon: "people", name: "People and access", what: "Invite someone, set their role (admin, consultant, technician) or switch them off.", href: TT + "#people" },
    { group: "money", who: "admin", icon: "dash", name: "Finances", what: "Cash, money owed to us, what we owe and what's ready to bill.", href: "dashboard.html" + q + "#finances" },
    { group: "money", who: "admin", icon: "forecast", name: "Cash forecast", what: "What's coming in and going out over the next weeks.", href: "dashboard.html" + q + "#forecast" },
    { group: "money", who: "admin", icon: "statement", name: "Statement check", what: "Check a vendor statement against QuickBooks before paying.", href: "statements.html" + q },
    { group: "money", who: "admin", icon: "timereports", name: "Time reports", what: "Everyone's time, Not billed yet, and the QuickBooks files.", href: TT + "#review" },
  ];
  // Client reports live under Everyday (Reports); money and financial
  // reports have their own group, folded away for anyone who turned
  // money off on their dashboard
  const GROUPS = [
    { id: "everyday", title: "Everyday" },
    { id: "quick", title: "Shortcuts" },
    { id: "office", title: "Office", note: "Admins only" },
    { id: "money", title: "Finances and financial reports", note: "Admins only" },
  ];
  // "everyone" is the field team and admins; a marketing login only gets the photo library
  const canUse = (app, role) => (app.who === "everyone" && role !== "marketing") || app.who === role || (app.who === "photos" && (role === "admin" || role === "marketing"));

  // View as consultant: an admin can see the home page exactly as a
  // consultant does. Kept on this device until they switch back.
  const VKEY = "hh-home-as-consultant";
  const asConsultant = () => { try { return localStorage.getItem(VKEY) === "1"; } catch (e) { return false; } };
  function render(user) {
    const viewing = user.role === "admin" && asConsultant();
    const role = viewing ? "consultant" : user.role;
    const showMoney = user.show_finances !== false;
    const first = String(user.full_name || user.email || "").trim().split(/\s+/)[0];
    const h = new Date().getHours();
    $("#hello").textContent = `${h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening"}${first ? ", " + first : ""}`;
    $("#whoName").textContent = user.full_name || user.email || "";
    $("#whoRole").textContent = ROLE_NAMES[role] || "Consultant";
    const tiles = (apps) => `<div class="hm-grid">${apps.map((a) => `
          <a class="hm-tile" href="${esc(a.href)}" data-app="${esc(a.icon)}">
            <span class="hm-icon">${ICONS[a.icon]}</span>
            <span class="hm-text"><strong>${esc(a.name)}</strong><span>${esc(a.what)}</span></span>
          </a>`).join("")}
        </div>`;
    const viewBar = user.role !== "admin" ? "" : viewing
      ? `<div class="hm-viewas on"><span>You're seeing the apps as a consultant does.</span><button type="button" data-viewas="0">Back to my admin view</button></div>`
      : `<div class="hm-viewas"><button type="button" data-viewas="1">View as consultant</button></div>`;
    $("#tiles").innerHTML = viewBar + GROUPS.map((g) => {
      const apps = APPS.filter((a) => a.group === g.id && canUse(a, role));
      if (!apps.length) return "";
      const head = `${esc(g.title)}${g.note && role !== "marketing" ? ` <span class="hm-note">${esc(g.note)}</span>` : ""}`;
      if (g.id === "money" && !showMoney) {
        return `<details class="hm-group hm-fold"><summary><h2>${head}</h2><span class="hm-note">Tap to show</span></summary>${tiles(apps)}</details>`;
      }
      return `<section class="hm-group"><h2>${head}</h2>${tiles(apps)}</section>`;
    }).join("");
    document.querySelectorAll("[data-viewas]").forEach((b) => (b.onclick = () => {
      try { localStorage.setItem(VKEY, b.dataset.viewas); } catch (e) { /* private mode */ }
      render(user); window.scrollTo(0, 0);
    }));
  }

  // ------------------------------------------------------------------
  // Sign in (same login as every other app)
  // ------------------------------------------------------------------
  let sb = null;
  async function me() {
    if (DEMO) {
      const role = ["consultant", "technician", "marketing"].includes(params.get("demo")) ? params.get("demo") : "admin";
      if (params.get("demo") === "kasey") return { full_name: "Kasey Demo", role: "admin", active: true, show_finances: false, start_page: "dashboard" };
      return { full_name: role === "admin" ? "Krista Demo" : "Casey Consultant", role, active: true };
    }
    sb = sb || window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true } });
    const { data } = await sb.auth.getSession();
    if (!data.session) return null;
    const res = await sb.from("profiles").select("*").eq("id", data.session.user.id).single();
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
    // Opening the apps fresh (a bookmark or the phone icon, not a link from
    // another Harmony app) goes to the person's start page, once per visit
    let first = false;
    try { first = !sessionStorage.getItem("hh-dash-seen"); sessionStorage.setItem("hh-dash-seen", "1"); } catch (e) { /* private mode */ }
    const fromOurApps = document.referrer && new URL(document.referrer).origin === location.origin;
    if (!DEMO && first && !fromOurApps && user.role === "admin") {
      const sp = user.start_page; // empty until they pick one: stay here
      if (sp === "dashboard") { location.replace("dashboard.html"); return; }
      if (sp === "reports") { location.replace("index.html"); return; }
    }
    render(user);
    waiting(user).catch(() => { /* the list still works without the count */ });
    $("#signOutBtn").onclick = async () => { if (sb) await sb.auth.signOut(); location.reload(); };
  }
  // ------------------------------------------------------------------
  // Waiting on you: open to-dos and proposals tagged to this person. A
  // strip at the top, a count on the To-do list tile, and the number on
  // the phone's app icon (when the phone allows it).
  // ------------------------------------------------------------------
  async function waiting(user) {
    if (user.role === "marketing") return;
    let list;
    const today = new Date(Date.now() - 7 * 3600e3).toISOString().slice(0, 10);
    if (DEMO) list = [{ kind: "proposal", due_date: today }, { kind: "proposal", due_date: today }, { kind: "todo", due_date: null }];
    else {
      const { data: s } = await sb.auth.getSession();
      const res = await sb.from("todos").select("kind, due_date").is("done_at", null).eq("assigned_to", s.session.user.id);
      if (res.error) return;
      list = res.data || [];
    }
    try { if (navigator.setAppBadge) list.length ? navigator.setAppBadge(list.length) : navigator.clearAppBadge(); } catch (e) { /* not supported */ }
    pushOffer(user);
    if (!list.length) return;
    const props = list.filter((t) => t.kind === "proposal").length;
    const late = list.filter((t) => t.due_date && t.due_date < today).length;
    const dueToday = list.filter((t) => t.due_date === today).length;
    const bits = [props && `${props} proposal${props > 1 ? "s" : ""} to review`, late && `${late} overdue`, dueToday && `${dueToday} due today`].filter(Boolean);
    const tile = document.querySelector('[data-app="todo"] strong');
    if (tile && !tile.querySelector(".hm-count")) tile.insertAdjacentHTML("beforeend", ` <span class="hm-count">${list.length}</span>`);
    if (!document.querySelector(".hm-waiting") && list.length) {
      $("#tiles").insertAdjacentHTML("afterbegin", `<a class="hm-waiting" href="todos.html${q}#mine">
        <strong>Waiting on you: ${list.length} to-do${list.length > 1 ? "s" : ""}</strong>
        <span>${esc(bits.join(" · ") || "Open your list")}</span><span class="hm-go">Open my to-dos →</span></a>`);
    }
  }
  // ------------------------------------------------------------------
  // Phone notifications: one tap per device. iPhone needs the app added
  // to the home screen first (Share > Add to Home Screen).
  // ------------------------------------------------------------------
  const b64 = (s) => { const p = "=".repeat((4 - (s.length % 4)) % 4); const raw = atob((s + p).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(raw, (c) => c.charCodeAt(0)); };
  async function pushOffer(user) {
    if (DEMO || !cfg.VAPID_PUBLIC_KEY || document.querySelector(".hm-push")) return;
    const ios = /iPhone|iPad/.test(navigator.userAgent);
    const installed = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone;
    const can = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
    if (can && Notification.permission === "granted") {
      // Already on: make sure this device is saved (a new phone, or the key changed)
      try { await subscribe(); } catch (e) { /* try again next visit */ }
      return;
    }
    if (can && Notification.permission === "denied") return;
    let msg, btn = "";
    if (can) { msg = "Get a notification on this device when someone tags you on a to-do or proposal."; btn = `<button type="button" id="pushOn">Turn on notifications</button>`; }
    else if (ios && !installed) msg = "To get notifications on your iPhone, tap Share, then Add to Home Screen, and open Harmony from that icon.";
    else return;
    $("#tiles").insertAdjacentHTML("beforeend", `<div class="hm-push"><span>${esc(msg)}</span>${btn}</div>`);
    if ($("#pushOn")) $("#pushOn").onclick = async () => {
      try {
        const perm = await Notification.requestPermission();
        if (perm !== "granted") { $(".hm-push").innerHTML = "<span>Notifications are off. You'll still get the emails.</span>"; return; }
        await subscribe();
        $(".hm-push").innerHTML = "<span>Notifications are on for this device.</span>";
      } catch (e) { $(".hm-push").innerHTML = `<span>Couldn't turn on notifications: ${esc(e.message || e)}</span>`; }
    };
  }
  async function subscribe() {
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(cfg.VAPID_PUBLIC_KEY) });
    const j = sub.toJSON();
    const device = /iPhone|iPad/.test(navigator.userAgent) ? "iPhone" : /Android/.test(navigator.userAgent) ? "Android" : "Computer";
    const { data: s } = await sb.auth.getSession();
    const res = await sb.from("push_subscriptions").upsert({ user_id: s.session.user.id, endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, device }, { onConflict: "endpoint" });
    if (res.error) throw new Error(res.error.message);
  }
  start();
})();
