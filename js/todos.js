// =====================================================================
// To-do list
//   Anyone on the team can add a to-do, tag (assign) a teammate and set a
//   due date. The person tagged gets an email right away, and everyone
//   with open to-dos gets a reminder email each weekday at 7 AM.
//   "Proposals to review" are to-dos of the proposal kind, for example a
//   drafted email proposal waiting on Kasey's OK.
// Table, rules and the reminder job: supabase/23_todos.sql and
// supabase/functions/todo-reminders. Sample: todos.html?demo (or ?demo=kasey)
// =====================================================================
(function () {
  const cfg = window.HH_CONFIG || {};
  const params = new URLSearchParams(location.search);
  const DEMO = params.has("demo") || !(cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY);
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const q = DEMO ? "?demo" + (params.get("demo") ? "=" + encodeURIComponent(params.get("demo")) : "") : "";
  const DAY = 864e5;
  // Arizona time (no daylight saving), so "today" matches the reminder emails
  const today = () => new Date(Date.now() - 7 * 3600e3).toISOString().slice(0, 10);
  const addDays = (iso, n) => { const [y, m, d] = iso.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d) + n * DAY).toISOString().slice(0, 10); };
  const nice = (iso) => {
    if (!iso) return "";
    const [y, m, d] = String(iso).slice(0, 10).split("-").map(Number);
    return new Date(y, m - 1, d).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
  };
  const KINDS = { todo: "To-do", proposal: "Proposal to review" };
  const VIEWS = [["mine", "For me"], ["asked", "I asked for"], ["proposals", "Proposals to review"], ["all", "Everyone"]];
  let toastTimer;
  function toast(msg, isError) {
    const t = $("#toast");
    t.textContent = msg; t.className = "toast" + (isError ? " error" : "");
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.add("hidden"), isError ? 7000 : 3000);
  }
  function friendly(e) {
    const msg = (e && (e.message || String(e))) || "Something went wrong.";
    if (/todos|team_people/.test(msg) && /does not exist|Could not find/.test(msg)) return "The to-do list isn't set up in Supabase yet. Run supabase/23_todos.sql.";
    if (/row-level security|permission denied/i.test(msg)) return "Only the person tagged, the person who added it, or an admin can change this to-do.";
    if (/Failed to fetch|NetworkError/i.test(msg)) return "Can't reach the server. Check your connection and try again.";
    return msg;
  }

  function liveStore() {
    const sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true } });
    const ok = (res) => { if (res.error) throw new Error(res.error.message); return res.data; };
    const appUrl = () => location.origin + location.pathname.replace(/[^/]*$/, "");
    return {
      async me() {
        const { data } = await sb.auth.getSession();
        if (!data.session) return null;
        return ok(await sb.from("profiles").select("*").eq("id", data.session.user.id).single());
      },
      async signIn(email, password) { ok(await sb.auth.signInWithPassword({ email, password })); },
      async signOut() { await sb.auth.signOut(); },
      async load() {
        const since = new Date(Date.now() - 30 * DAY).toISOString();
        const [open, done, people, clients] = await Promise.all([
          sb.from("todos").select("*").is("done_at", null).order("due_date", { ascending: true, nullsFirst: false }).limit(1000),
          sb.from("todos").select("*").gte("done_at", since).order("done_at", { ascending: false }).limit(300),
          sb.rpc("team_people"),
          sb.from("clients").select("id, name").order("name"),
        ]);
        return { todos: [...ok(open), ...ok(done)], people: ok(people), clients: clients.error ? [] : clients.data };
      },
      async add(t) { return ok(await sb.from("todos").insert(t).select().single()); },
      async update(id, patch) { return ok(await sb.from("todos").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id).select().single()); },
      async remove(id) { ok(await sb.from("todos").delete().eq("id", id)); },
      // Email the person tagged (the function skips it if it already went, or if you tagged yourself)
      async tagged(id) {
        const { error } = await sb.functions.invoke("todo-reminders", { body: { action: "tagged", todo_id: id, app_url: appUrl() } });
        if (error) throw error;
      },
    };
  }

  function demoStore() {
    const kasey = params.get("demo") === "kasey";
    const people = [
      { id: "u1", full_name: "Kasey Harman", role: "admin" },
      { id: "u4", full_name: "Krista O'Malley", role: "admin" },
      { id: "u2", full_name: "Robbie Stephens", role: "consultant" },
      { id: "u3", full_name: "Stephanie Lara", role: "technician" },
    ];
    const me = kasey ? { id: "u1", full_name: "Kasey Harman", role: "admin", active: true } : { id: "u4", full_name: "Krista O'Malley", role: "admin", active: true };
    const clients = [{ id: 1, name: "Alexandro Residence" }, { id: 2, name: "Marigold Residence" }, { id: 3, name: "Palo Verde Estate" }];
    const name = (id) => (people.find((p) => p.id === id) || {}).full_name || "";
    const T = (i, o) => ({ id: "t" + i, notes: "", kind: "todo", client_id: null, link: "", due_date: null, done_at: null, done_by_name: "", created_at: new Date(Date.now() - i * 3600e3).toISOString(), ...o, assigned_name: name(o.assigned_to), created_by_name: name(o.created_by) });
    const KEY = "hh-todos-demo";
    const seed = () => [
      T(1, { title: "Review the email proposal: Alexandro, an inspection of 2 large pine trees with brown patches", kind: "proposal", assigned_to: "u1", created_by: "u4", client_id: 1, due_date: today(),
        email: window.HHProposal ? window.HHProposal.parse("Alexandro; Inspect 2 large pine trees with brown patches; Robbie; $350/ site visit; $150 per hour (increase in 2027)", people) : null }),
      T(2, { title: "Review the email proposal: homeowner assessment", kind: "proposal", assigned_to: "u1", created_by: "u4", due_date: today() }),
      T(3, { title: "Send Robbie's pine tree notes to Alexandro", assigned_to: "u2", created_by: "u1", client_id: 1, due_date: addDays(today(), 2) }),
      T(4, { title: "Order winter color for the Marigold courtyard pots", assigned_to: "u4", created_by: "u1", client_id: 2, due_date: addDays(today(), -1) }),
      T(5, { title: "Refill the EZ-FLO at Palo Verde", assigned_to: "u3", created_by: "u1", client_id: 3, due_date: addDays(today(), 5) }),
      T(6, { title: "Call Heartwood about the spring pruning bid", assigned_to: "u1", created_by: "u1" }),
      T(7, { title: "Upload the holiday light photos", assigned_to: "u4", created_by: "u1", done_at: new Date(Date.now() - DAY).toISOString(), done_by_name: "Krista O'Malley" }),
    ];
    const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || seed(); } catch (e) { return seed(); } };
    const write = (a) => { try { localStorage.setItem(KEY, JSON.stringify(a)); } catch (e) { /* private mode */ } };
    return {
      async me() { return me; }, async signIn() {}, async signOut() {},
      async load() { return { todos: read(), people, clients }; },
      async add(t) { const row = { id: "t" + Date.now(), created_at: new Date().toISOString(), done_at: null, done_by_name: "", created_by: me.id, ...t }; write([row, ...read()]); return row; },
      async update(id, patch) { const all = read(); const i = all.findIndex((x) => x.id === id); all[i] = { ...all[i], ...patch }; write(all); return all[i]; },
      async remove(id) { write(read().filter((x) => x.id !== id)); },
      async tagged() {},
    };
  }

  const S = DEMO ? demoStore() : liveStore();
  const state = { me: null, todos: [], people: [], clients: [], view: "mine", showDone: false };
  const isAdmin = () => state.me && state.me.role === "admin";
  const canEdit = (t) => isAdmin() || t.assigned_to === state.me.id || t.created_by === state.me.id;
  const first = (n) => String(n || "").split(" ")[0];
  const clientName = (id) => (state.clients.find((c) => String(c.id) === String(id)) || {}).name || "";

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

  async function reload() {
    const d = await S.load();
    state.todos = d.todos; state.people = d.people; state.clients = d.clients || [];
  }

  async function start() {
    try {
      state.me = await S.me();
      if (!state.me) return showAuth();
      if (!state.me.active) return showAuth("Your account is switched off. Ask an admin.");
      if (state.me.role === "marketing") { location.replace("photos.html" + q); return; }
      await reload();
    } catch (e) {
      $("#loading").classList.add("hidden");
      return showAuth(friendly(e));
    }
    $("#loading").classList.add("hidden");
    $("#authView").classList.add("hidden");
    $("#appView").classList.remove("hidden");
    $("#demoBanner").classList.toggle("hidden", !DEMO);
    $("#whoName").textContent = state.me.full_name || state.me.email || "";
    $("#whoRole").textContent = { admin: "Admin", consultant: "Consultant", technician: "Technician" }[state.me.role] || "";
    $("#sideNav").innerHTML = (isAdmin()
      ? `<a class="nav-link" href="home.html${q}">All apps</a><a class="nav-link" href="dashboard.html${q}">Dashboard</a><a class="nav-link active" href="todos.html${q}">To-do list</a><a class="nav-link" href="index.html${q}">Reports</a><a class="nav-link" href="programs.html${q}#clients">Client programs</a>`
      : `<a class="nav-link" href="home.html${q}">All apps</a><a class="nav-link active" href="todos.html${q}">To-do list</a><a class="nav-link" href="index.html${q}">Reports</a>`);
    $("#bottomNav").innerHTML = `${isAdmin() ? `<a class="nav-link" href="dashboard.html${q}">Dashboard</a>` : ""}<a class="nav-link active" href="todos.html${q}">To-dos</a><a class="nav-link" href="index.html${q}">Reports</a><a class="nav-link" href="home.html${q}">All apps</a>`;
    const out = async () => { await S.signOut(); location.reload(); };
    $("#signOutBtn").onclick = out; $("#signOutBtnMobile").onclick = out;
    const fromHash = () => { const h = location.hash.replace("#", ""); if (VIEWS.some(([k]) => k === h)) state.view = h; };
    fromHash();
    window.addEventListener("hashchange", () => { fromHash(); render(); });
    render();
    if (location.hash === "#new") openTodo(null);
    if (location.hash === "#propose") openProposal(null);
    // Keep it current while it's open
    if (!DEMO) setInterval(async () => { if (document.visibilityState === "visible" && !$("#modalRoot").innerHTML) { try { await reload(); render(); } catch (e) { /* try again next time */ } } }, 3 * 60 * 1000);
  }

  function inView(t) {
    const me = state.me.id;
    if (state.view === "mine") return t.assigned_to === me;
    if (state.view === "asked") return t.created_by === me && t.assigned_to !== me;
    if (state.view === "proposals") return t.kind === "proposal";
    return true;
  }
  // Overdue first, then by due date, undated last
  const order = (a, b) => (a.due_date ? 0 : 1) - (b.due_date ? 0 : 1) || String(a.due_date || "").localeCompare(String(b.due_date || "")) || String(a.created_at).localeCompare(String(b.created_at));

  function dueChip(t) {
    if (!t.due_date) return "";
    const d = today();
    if (t.done_at) return `<span>Due ${esc(nice(t.due_date))}</span>`;
    if (t.due_date < d) return `<span class="td-due late">Overdue · was due ${esc(nice(t.due_date))}</span>`;
    if (t.due_date === d) return `<span class="td-due today">Due today</span>`;
    if (t.due_date === addDays(d, 1)) return `<span class="td-due">Due tomorrow</span>`;
    return `<span class="td-due">Due ${esc(nice(t.due_date))}</span>`;
  }

  function row(t) {
    const me = state.me.id;
    const who = t.assigned_to === me ? "For you" : `For ${t.assigned_name || "nobody yet"}`;
    const from = t.created_by === me ? "from you" : `from ${first(t.created_by_name) || "a teammate"}`;
    const cl = clientName(t.client_id);
    return `<div class="td-row ${t.done_at ? "done" : ""}" data-id="${esc(t.id)}">
      <input type="checkbox" class="td-tick" ${t.done_at ? "checked" : ""} ${canEdit(t) ? "" : "disabled"} aria-label="Done: ${esc(t.title)}">
      <div class="td-main" role="button" tabindex="0">
        <div class="td-title">${esc(t.title)}</div>
        <div class="td-meta">${dueChip(t)}<span>${esc(who)}, ${esc(from)}</span>${cl ? `<span>${esc(cl)}</span>` : ""}${t.done_at ? `<span>Done ${esc(nice(t.done_at.slice(0, 10)))}${t.done_by_name ? " by " + esc(first(t.done_by_name)) : ""}</span>` : ""}${t.link ? `<a href="${esc(t.link)}" target="_blank" rel="noopener">Open link ↗</a>` : ""}</div>
        ${t.notes ? `<div class="td-notes">${esc(t.notes)}</div>` : ""}
      </div>
      <div class="td-tags">${t.kind === "proposal" ? `<span class="pg-tag pink">Proposal</span>` : ""}${t.email ? `<span class="pg-tag green">Email ready</span>` : ""}</div>
    </div>`;
  }

  function render() {
    const open = state.todos.filter((t) => !t.done_at);
    const count = (k) => { const v = state.view; state.view = k; const n = open.filter(inView).length; state.view = v; return n; };
    const list = open.filter(inView).sort(order);
    const done = state.todos.filter((t) => t.done_at && inView(t)).sort((a, b) => String(b.done_at).localeCompare(String(a.done_at)));
    const empty = { mine: "Nothing on your list. Nice.", asked: "You haven't tagged anyone on an open to-do.", proposals: "No proposals waiting for review.", all: "No open to-dos." }[state.view];
    $("#view").innerHTML = `
      <div class="page-head"><div><p class="eyebrow">Team</p><h1>To-do list</h1></div>
        <div class="btn-row"><button type="button" class="secondary" id="tdPropose">Draft a proposal email</button><button type="button" id="tdAdd">+ Add a to-do</button></div></div>
      <p class="pg-intro muted">Add a to-do and tag whoever should do it. They get an email right away, and everyone gets a reminder each weekday at 7 AM for anything due, overdue or with no date. Use <b>Proposal to review</b> for a drafted proposal waiting on an OK.</p>
      <div class="td-bar"><div class="td-seg" role="group" aria-label="Which to-dos">${VIEWS.map(([k, l]) => `<button type="button" class="small ${state.view === k ? "" : "secondary"}" data-view="${k}" aria-pressed="${state.view === k}">${esc(l)} (${count(k)})</button>`).join("")}</div></div>
      ${list.length ? `<div class="td-list">${list.map(row).join("")}</div>` : `<div class="card pg-empty"><p>${esc(empty)}</p></div>`}
      ${done.length ? `<div class="td-done-toggle"><button type="button" class="secondary small" id="tdDone">${state.showDone ? "Hide" : "Show"} done in the last 30 days (${done.length})</button></div>
        ${state.showDone ? `<div class="td-list" style="margin-top:10px">${done.map(row).join("")}</div>` : ""}` : ""}`;
    $("#tdAdd").onclick = () => openTodo(null);
    if (window.HHPush) window.HHPush.offer(null, $("#view"), "afterbegin", ".pg-intro");
    $("#tdPropose").onclick = () => openProposal(null);
    $$("[data-view]").forEach((b) => (b.onclick = () => { history.replaceState(null, "", "#" + b.dataset.view); state.view = b.dataset.view; render(); }));
    if ($("#tdDone")) $("#tdDone").onclick = () => { state.showDone = !state.showDone; render(); };
    $$(".td-row").forEach((r) => {
      const t = state.todos.find((x) => String(x.id) === r.dataset.id);
      $(".td-tick", r).onchange = (e) => tick(t, e.target.checked);
      const main = $(".td-main", r);
      const open = () => (t.email ? openProposal(t) : openTodo(t));
      main.onclick = (e) => { if (!e.target.closest("a")) open(); };
      main.onkeydown = (e) => { if (e.key === "Enter") open(); };
    });
  }

  async function tick(t, done) {
    try {
      const saved = await S.update(t.id, done ? { done_at: new Date().toISOString(), done_by_name: state.me.full_name || "" } : { done_at: null, done_by_name: "" });
      Object.assign(t, saved);
      render();
      toast(done ? "Done. Nice work." : "Back on the list.");
    } catch (e) { toast(friendly(e), true); render(); }
  }

  function openTodo(t) {
    const isNew = !t;
    const editable = isNew || canEdit(t);
    t = t || { title: "", notes: "", kind: state.view === "proposals" ? "proposal" : "todo", assigned_to: state.me.id, client_id: null, link: "", due_date: "" };
    const dis = editable ? "" : "disabled";
    const root = $("#modalRoot");
    root.innerHTML = `<div class="modal-back"><div class="modal td-form" role="dialog" aria-modal="true" aria-labelledby="tdH">
      <h2 id="tdH">${isNew ? "Add a to-do" : editable ? "Edit to-do" : "To-do"}</h2>
      <form id="tdForm">
        <div class="field"><label for="tdTitle">What needs doing</label><input id="tdTitle" required maxlength="300" value="${esc(t.title)}" ${dis}></div>
        <div class="row2">
          <div class="field"><label for="tdWho">Tag (who does it)</label><select id="tdWho" ${dis}>
            <option value="">Nobody yet</option>
            ${state.people.map((p) => `<option value="${esc(p.id)}" ${p.id === t.assigned_to ? "selected" : ""}>${esc(p.full_name)}${p.id === state.me.id ? " (me)" : ""}</option>`).join("")}</select></div>
          <div class="field"><label for="tdDue">Due</label><input id="tdDue" type="date" value="${esc(t.due_date || "")}" ${dis}></div>
        </div>
        <div class="row2">
          <div class="field"><label for="tdKind">Kind</label><select id="tdKind" ${dis}>${Object.entries(KINDS).map(([k, l]) => `<option value="${k}" ${k === t.kind ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></div>
          <div class="field"><label for="tdClient">Client (optional)</label><select id="tdClient" ${dis}><option value="">None</option>${state.clients.map((c) => `<option value="${esc(c.id)}" ${String(c.id) === String(t.client_id) ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select></div>
        </div>
        <div class="field"><label for="tdLink">Link (optional)</label><input id="tdLink" type="url" placeholder="A Google Doc, email draft or report" value="${esc(t.link)}" ${dis}></div>
        <div class="field"><label for="tdNotes">Notes</label><textarea id="tdNotes" rows="4" ${dis}>${esc(t.notes)}</textarea></div>
        ${!isNew ? `<p class="small muted">Added by ${esc(t.created_by_name || "a teammate")}${t.created_at ? " on " + esc(nice(t.created_at.slice(0, 10))) : ""}.${editable ? "" : " Only the person tagged, the person who added it or an admin can change it."}</p>` : ""}
        <div class="btn-row">
          ${editable ? `<button type="submit">${isNew ? "Add" : "Save"}</button>` : ""}
          ${!isNew && (isAdmin() || t.created_by === state.me.id) ? `<button type="button" class="secondary" id="tdDel">Delete</button>` : ""}
          <button type="button" class="secondary" data-close>${editable ? "Cancel" : "Close"}</button>
        </div>
      </form>
    </div></div>`;
    const close = () => { root.innerHTML = ""; if (location.hash === "#new") history.replaceState(null, "", location.pathname + location.search); };
    $(".modal-back", root).onclick = (e) => { if (e.target.classList.contains("modal-back")) close(); };
    $$("[data-close]", root).forEach((b) => (b.onclick = close));
    if (editable) $("#tdTitle").focus();
    if ($("#tdDel")) $("#tdDel").onclick = async () => {
      if (!confirm("Delete this to-do?")) return;
      try { await S.remove(t.id); state.todos = state.todos.filter((x) => x.id !== t.id); close(); render(); toast("Deleted."); }
      catch (e) { toast(friendly(e), true); }
    };
    $("#tdForm").onsubmit = async (e) => {
      e.preventDefault();
      if (!editable) return close();
      const who = $("#tdWho").value || null;
      const person = state.people.find((p) => p.id === who);
      const v = {
        title: $("#tdTitle").value.trim(), notes: $("#tdNotes").value.trim(), kind: $("#tdKind").value,
        assigned_to: who, assigned_name: person ? person.full_name : "",
        client_id: $("#tdClient").value ? (DEMO ? Number($("#tdClient").value) : $("#tdClient").value) : null,
        link: $("#tdLink").value.trim(), due_date: $("#tdDue").value || null,
      };
      if (!v.title) return;
      const btn = $("#tdForm button[type=submit]"); btn.disabled = true;
      try {
        let saved;
        if (isNew) {
          saved = await S.add({ ...v, created_by_name: state.me.full_name || "" });
          state.todos.unshift(saved);
        } else {
          // Tagging someone new sends them the email again
          if (who !== t.assigned_to) v.tagged_sent_at = null;
          saved = await S.update(t.id, v);
          Object.assign(t, saved);
        }
        close(); render();
        const tagged = who && who !== state.me.id && (isNew || v.tagged_sent_at === null);
        if (tagged) {
          try { await S.tagged(saved.id); toast(`${isNew ? "Added" : "Saved"}. ${first(person.full_name)} gets an email now.`); }
          catch (err) { toast(`Saved, but the email to ${first(person.full_name)} didn't go. They'll see it in tomorrow's reminder.`, true); }
        } else toast(isNew ? "Added." : "Saved.");
      } catch (err) { btn.disabled = false; toast(friendly(err), true); }
    };
  }

  // ---------------------------------------------------------------------
  // Draft a proposal email: type a short note, check the fields, and it
  // goes on the list as a Proposal to review with the email ready to copy
  // into Gmail. Wording and bolding: js/proposal-email.js
  // ---------------------------------------------------------------------
  function openProposal(t) {
    const P = window.HHProposal;
    const isNew = !t;
    const editable = isNew || canEdit(t);
    const reviewer = state.people.find((p) => /^kasey\b/i.test(p.full_name)) || state.people.find((p) => p.role === "admin") || {};
    let f = { ...P.DEFAULTS, ...((t && t.email) || {}) };
    const FIELDS = [
      ["to", "Send to (email)", "email"], ["first", "First name", "text"],
      ["service", "Your service (bold part)", "text", true], ["consultant", "Consultant", "text"],
      ["siteFee", "Site visit minimum ($)", "number"], ["siteMinutes", "Minutes included", "number"],
      ["rate", "Hourly rate ($)", "number"], ["newRate", "New hourly rate ($, blank for none)", "number"],
      ["newRateDate", "New rate starts", "text"], ["estimate", "Estimate (for example $700-800)", "text"],
      ["estimateBasis", "How the estimate adds up", "text", true],
    ];
    const root = $("#modalRoot");
    root.innerHTML = `<div class="modal-back"><div class="modal wide td-form" role="dialog" aria-modal="true" aria-labelledby="tpH">
      <h2 id="tpH">${isNew ? "Draft a proposal email" : "Proposal email"}</h2>
      ${editable ? `<div class="field"><label for="tpNote">Quick note</label>
        <textarea id="tpNote" rows="2" placeholder="Alexandro; Inspect 2 large pine trees with brown patches; Robbie; $350/ site visit; $150 per hour"></textarea>
        <div class="btn-row" style="margin-top:6px"><button type="button" class="secondary small" id="tpFill">Fill in from the note</button></div></div>` : ""}
      <div class="tp-grid">
        <form id="tpForm" class="tp-fields">
          ${FIELDS.map(([k, l, type, wide]) => `<div class="field ${wide ? "wide" : ""}"><label for="tp_${k}">${esc(l)}</label><input id="tp_${k}" data-k="${k}" type="${type}" value="${esc(f[k] == null ? "" : f[k])}" ${editable ? "" : "disabled"}></div>`).join("")}
          ${isNew ? `<div class="field"><label for="tpWho">Who reviews it</label><select id="tpWho">${state.people.map((p) => `<option value="${esc(p.id)}" ${p.id === reviewer.id ? "selected" : ""}>${esc(p.full_name)}</option>`).join("")}</select></div>
            <div class="field"><label for="tpDue">Review by</label><input id="tpDue" type="date" value="${esc(today())}"></div>` : ""}
        </form>
        <div class="tp-preview"><p class="small muted" style="margin:0 0 6px">Subject: <b>${esc(P.SUBJECT)}</b>. Attach the <b>2026 HH Fee Schedule</b> and <b>2026 HH Consulting Services</b> PDFs.</p><div id="tpPrev" class="tp-mail"></div></div>
      </div>
      <div class="btn-row">
        ${editable ? `<button type="button" id="tpSave">${isNew ? "Add to Proposals to review" : "Save changes"}</button>` : ""}
        <button type="button" class="secondary" id="tpCopy">Copy email</button>
        <a class="btn secondary" id="tpGmail" target="_blank" rel="noopener">Open Gmail ↗</a>
        ${!isNew && !t.done_at && canEdit(t) ? `<button type="button" class="secondary" id="tpDone">Approved, mark done</button>` : ""}
        ${!isNew ? `<button type="button" class="secondary" id="tpDetails">To-do details</button>` : ""}
        <button type="button" class="secondary" data-close>Close</button>
      </div>
    </div></div>`;
    const read = () => { $$("[data-k]", root).forEach((i) => { f[i.dataset.k] = i.type === "number" ? (i.value === "" ? "" : Number(i.value)) : i.value.trim(); }); return f; };
    const paint = () => { read(); $("#tpPrev").innerHTML = P.build(f).html; $("#tpGmail").href = P.gmailUrl(f); };
    const fill = (vals) => { $$("[data-k]", root).forEach((i) => { i.value = vals[i.dataset.k] == null ? "" : vals[i.dataset.k]; }); paint(); };
    paint();
    $$("[data-k]", root).forEach((i) => (i.oninput = paint));
    const close = () => { root.innerHTML = ""; if (location.hash === "#propose") history.replaceState(null, "", location.pathname + location.search); };
    $(".modal-back", root).onclick = (e) => { if (e.target.classList.contains("modal-back")) close(); };
    $$("[data-close]", root).forEach((b) => (b.onclick = close));
    if ($("#tpFill")) $("#tpFill").onclick = () => { const note = $("#tpNote").value; if (!note.trim()) return; f = P.parse(note, state.people); fill(f); toast("Filled in. Check the estimate before you save."); };
    $("#tpCopy").onclick = async () => { try { await P.copy(read()); toast("Copied. Paste it into the Gmail message."); } catch (e) { toast("Couldn't copy. Select the email and copy it instead.", true); } };
    if ($("#tpDetails")) $("#tpDetails").onclick = () => openTodo(t);
    if ($("#tpDone")) $("#tpDone").onclick = async () => { close(); await tick(t, true); };
    if ($("#tpSave")) $("#tpSave").onclick = async () => {
      read();
      if (!f.first || !f.service) return toast("Add at least the first name and the service.", true);
      const email = { ...f };
      const btn = $("#tpSave"); btn.disabled = true;
      try {
        if (isNew) {
          const who = $("#tpWho").value || null;
          const person = state.people.find((p) => p.id === who);
          const saved = await S.add({ title: `Review the email proposal: ${f.first}, ${f.service}`, kind: "proposal", assigned_to: who, assigned_name: person ? person.full_name : "",
            due_date: $("#tpDue").value || null, email, notes: f.to ? `To: ${f.to}` : "", link: "", client_id: null, created_by_name: state.me.full_name || "" });
          state.todos.unshift(saved);
          close(); render();
          if (who && who !== state.me.id) {
            try { await S.tagged(saved.id); toast(`Added. ${first(person.full_name)} gets an email to review it.`); }
            catch (e) { toast(`Added, but the email to ${first(person.full_name)} didn't go.`, true); }
          } else toast("Added to Proposals to review.");
        } else {
          Object.assign(t, await S.update(t.id, { email, notes: f.to ? `To: ${f.to}` : t.notes }));
          close(); render(); toast("Saved.");
        }
      } catch (e) {
        btn.disabled = false;
        toast(/email/.test(e.message || "") && /column|schema/.test(e.message || "") ? "Proposal emails aren't set up in Supabase yet. Run supabase/24_proposal_emails.sql." : friendly(e), true);
      }
    };
  }

  start();
})();
