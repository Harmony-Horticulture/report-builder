// =====================================================================
// Shared report helpers: simple formatting (bold and bullets), priority
// tiers, file names and the branded on-screen report. Used by the app
// (preview) and by view.html (what the client opens).
// =====================================================================
(function () {
  // Priority is how important an item is. When it has to happen is its own
  // Due date, so the priority names carry no timing words.
  const TIERS = [
    { key: "p1", label: "Priority 1", sub: "" },
    { key: "p2", label: "Priority 2", sub: "" },
    { key: "p3", label: "Priority 3", sub: "" },
    { key: "p4", label: "Priority 4", sub: "" },
    { key: "p5", label: "Priority 5", sub: "" },
    { key: "future", label: "Future / ongoing", sub: "" },
  ];

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  // "**bold**" and lines starting with "- " (bullets) are the only formatting.
  function parseRuns(line) {
    const runs = [];
    const parts = String(line).split(/(\*\*[^*]+\*\*)/g);
    for (const p of parts) {
      if (!p) continue;
      if (/^\*\*[^*]+\*\*$/.test(p)) runs.push({ text: p.slice(2, -2), bold: true });
      else runs.push({ text: p.replace(/\*\*/g, ""), bold: false });
    }
    return runs;
  }
  function parseRich(text) {
    const blocks = [];
    for (const raw of String(text || "").split("\n")) {
      const line = raw.replace(/\s+$/, "");
      if (!line.trim()) continue;
      const m = line.match(/^\s*[-•*]\s+(.*)$/);
      if (m) blocks.push({ type: "li", runs: parseRuns(m[1]) });
      else blocks.push({ type: "p", runs: parseRuns(line.trim()) });
    }
    return blocks;
  }
  function richHtml(text) {
    const blocks = parseRich(text);
    let html = "";
    let inList = false;
    for (const b of blocks) {
      const inner = b.runs.map((r) => (r.bold ? `<strong>${esc(r.text)}</strong>` : esc(r.text))).join("");
      if (b.type === "li") {
        if (!inList) { html += "<ul>"; inList = true; }
        html += `<li>${inner}</li>`;
      } else {
        if (inList) { html += "</ul>"; inList = false; }
        html += `<p>${inner}</p>`;
      }
    }
    if (inList) html += "</ul>";
    return html;
  }
  const plain = (text) => parseRich(text).map((b) => (b.type === "li" ? "• " : "") + b.runs.map((r) => r.text).join("")).join("\n");

  function niceDate(iso) {
    if (!iso) return "";
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
  }

  function fileBase(r) {
    const safe = (s) => String(s || "").replace(/[\\/:*?"<>|]+/g, "").replace(/\s+/g, " ").trim();
    return [safe(r.client_name || r.property || "Client"), safe(r.type_name), r.report_date, r.items_for ? `For ${safe(r.items_for)}` : ""].filter(Boolean).join(" - ");
  }

  function sectionHasContent(sec, c) {
    if (!c) return false;
    if (sec.kind === "notes") return !!String(c.text || "").trim();
    return !!(c.items && c.items.some((i) => (i.photo || String(i.text || i.note || i.recommendation || "").trim())));
  }

  // Items with a "group" (the automatic Next Steps: "Waiting on your
  // decision", "Coming up: February 2027") keep their groups in order;
  // the rest are grouped by priority tier.
  function groupPriorities(items) {
    const list = (items || []).filter((i) => String(i.text || "").trim());
    if (list.some((i) => i.group)) {
      const groups = [];
      for (const it of list) {
        const label = it.group || tierShort(it.tier) || "Other";
        let g = groups.find((x) => x.label === label);
        if (!g) groups.push((g = { key: label, label, sub: "", items: [] }));
        g.items.push(it);
      }
      return groups;
    }
    return TIERS.map((t) => ({ ...t, items: list.filter((i) => (i.tier || "p1") === t.key) })).filter((g) => g.items.length);
  }

  // Several photos on one item: the first is it.photo, the rest are in
  // it.more (wide view, close-up...). One note covers them all.
  const photosOf = (it) => [it && it.photo, ...((it && it.more) || [])].filter(Boolean);
  function allPhotos(r) {
    const out = [];
    for (const s of (r && r.sections) || []) for (const it of (((r.content || {})[s.key] || {}).items || [])) out.push(...photosOf(it));
    return out;
  }
  // "2027-02" -> "February 2027"
  function monthLabel(ym) {
    const m = String(ym || "").match(/^(\d{4})-(\d{2})/);
    if (!m) return "";
    return new Date(Number(m[1]), Number(m[2]) - 1, 1).toLocaleDateString("en-US", { month: "long", year: "numeric" });
  }
  const monthShort = (ym) => { const m = String(ym || "").match(/^(\d{4})-(\d{2})/); return m ? new Date(Number(m[1]), Number(m[2]) - 1, 1).toLocaleDateString("en-US", { month: "short", year: "numeric" }) : ""; };

  // Punch list: status, short date, groups by inspection date and a count line
  const STATUSES = [
    { key: "open", label: "Open" },
    { key: "progress", label: "In progress" },
    { key: "done", label: "Complete" },
  ];
  const statusLabel = (k) => (STATUSES.find((x) => x.key === k) || STATUSES[0]).label;
  const tierShort = (k) => { const t = TIERS.find((x) => x.key === k); return t ? t.label : ""; };
  // "Priority 1" for a photo or observation
  const tierFull = (k) => { const t = TIERS.find((x) => x.key === k); return t ? t.label : ""; };
  function shortDate(iso) {
    if (!iso) return "";
    const [y, m, d] = iso.split("-").map(Number);
    return `${m}/${d}/${String(y).slice(-2)}`;
  }
  // "12/15/26", plus "overdue" when the date has passed and the item isn't complete
  function dueLabel(it) {
    if (!it.due) return "";
    const d = new Date(), today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    return shortDate(it.due) + (it.due < today && (it.status || "open") !== "done" ? " (overdue)" : "");
  }
  const punchVisible = (items) => (items || []).filter((i) => i.photo || String(i.text || i.note || "").trim());
  // by: "date" (default) groups by inspection date; "priority" groups by
  // priority (Priority 1 first), each sorted by due date
  const tierRank = (k) => { const i = TIERS.findIndex((x) => x.key === k); return i < 0 ? TIERS.length : i; };
  const dueRank = (it) => it.due || "9999-12-31";
  function groupPunch(items, by) {
    const groups = [];
    if (by === "person") {
      // One list per person ("Landscaper's list"), Priority 1 first. Someone
      // with two names on an item sees it on both lists.
      const list = punchVisible(items).slice().sort((a, b) => tierRank(a.tier) - tierRank(b.tier) || dueRank(a).localeCompare(dueRank(b)));
      for (const it of list) {
        const names = assignees(it.assigned);
        for (const n of names.length ? names : [""]) {
          let g = groups.find((x) => norm(x.who) === norm(n));
          if (!g) groups.push((g = { who: n, date: "", items: [], title: n ? `${n}${/s$/i.test(n) ? "'" : "'s"} list` : "Not assigned yet" }));
          g.items.push(it);
        }
      }
      groups.sort((a, b) => (a.who ? (b.who ? 0 : -1) : 1));
      return groups;
    }
    if (by === "priority") {
      const list = punchVisible(items).slice().sort((a, b) => tierRank(a.tier) - tierRank(b.tier) || dueRank(a).localeCompare(dueRank(b)) || String(a.date || "").localeCompare(String(b.date || "")));
      for (const it of list) {
        const key = tierRank(it.tier);
        let g = groups.find((x) => x.rank === key);
        if (!g) groups.push((g = { rank: key, date: "", items: [], title: tierShort(it.tier) || "No priority set" }));
        g.items.push(it);
      }
      return groups;
    }
    for (const it of punchVisible(items)) {
      const key = it.date || "";
      let g = groups.find((x) => x.date === key);
      if (!g) groups.push((g = { date: key, items: [] }));
      g.items.push(it);
    }
    groups.sort((a, b) => (a.date ? (b.date ? a.date.localeCompare(b.date) : -1) : 1));
    for (const g of groups) {
      g.carried = g.items.every((i) => i.carried);
      g.title = (g.date ? `Inspection ${niceDate(g.date)}` : "Inspection date not set") + (g.carried ? " (carried over)" : "");
    }
    return groups;
  }
  function punchCounts(items) {
    const v = punchVisible(items);
    const n = (k) => v.filter((i) => (i.status || "open") === k).length;
    const parts = [`${v.length} item${v.length === 1 ? "" : "s"}`];
    for (const s of STATUSES) if (n(s.key)) parts.push(`${n(s.key)} ${s.label.toLowerCase()}`);
    return parts.join(" · ");
  }
  // "Completed by Robbie on 12/11/26"
  const completedLine = (it) => ["Completed", it.done_by ? `by ${it.done_by}` : "", it.done_on ? `on ${shortDate(it.done_on)}` : ""].filter(Boolean).join(" ");
  // The small notes under a punch item's task (approval, carried over)
  // Billable, No charge or Recommendation only, set on each punch list item
  const BILLING = [["billable", "Billable"], ["nb", "No charge"], ["rec", "Recommendation only"]];
  const billingLabel = (k) => (BILLING.find((b) => b[0] === k) || [, ""])[1];
  function punchTags(it) {
    const tags = [];
    if (billingLabel(it.bill)) tags.push(billingLabel(it.bill));
    if (it.approval === "yes" && it.owner_decision) tags.push(`${it.owner_decision.decision === "approved" ? "Approved" : "Declined"}${it.owner_decision.decided_name ? ` by ${it.owner_decision.decided_name}` : ""}${it.owner_decision.decided_at ? ` on ${shortDate(String(it.owner_decision.decided_at).slice(0, 10))}` : ""}`);
    else if (it.approval === "yes") tags.push(it.approver ? `Approval needed from ${it.approver}` : "Approval needed");
    if (it.carried) tags.push(`Carried over from ${shortDate(it.carried)}`);
    if (it.status === "done" && (it.done_by || it.done_on)) tags.push(completedLine(it));
    return tags;
  }

  // Punch list items in the order the report shows them, numbered 1, 2, 3...
  // The numbers match the pins on the overview map.
  function numberPunch(items, by) {
    const nums = new Map();
    let n = 0;
    for (const g of groupPunch(items, by)) for (const it of g.items) nums.set(it.id, ++n);
    return nums;
  }
  const PIN_COLORS = { open: "e8644a", progress: "f3a33a", done: "009344" };
  // Satellite image with a numbered pin per item that has a location.
  // Pins far from the rest (a wrong location) are left off so the map stays on the property.
  // The map key is saved by an admin in Settings (Mapbox public token)
  let mapToken = "";
  const setMapToken = (t) => { mapToken = String(t || "").trim(); };
  function overviewMap(items, w = 680, h = 360, by) {
    const token = mapToken;
    if (!token) return null;
    const nums = numberPunch(items, by);
    let pts = punchVisible(items).filter((i) => i.loc && isFinite(i.loc.lat) && isFinite(i.loc.lng)).map((i) => ({ n: nums.get(i.id), lat: +i.loc.lat, lng: +i.loc.lng, st: i.status || "open" }));
    if (!pts.length) return null;
    const med = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
    const cLat = med(pts.map((p) => p.lat)), cLng = med(pts.map((p) => p.lng));
    const meters = (p) => Math.hypot((p.lat - cLat) * 111320, (p.lng - cLng) * 111320 * Math.cos((cLat * Math.PI) / 180));
    const near = pts.filter((p) => meters(p) <= 1500);
    const left = pts.length - near.length;
    pts = near.sort((a, b) => b.n - a.n); // lower numbers drawn last, on top
    const fx = (x) => Number(x.toFixed(6));
    const overlay = pts.filter((p) => p.n <= 99).map((p) => `pin-s-${p.n}+${PIN_COLORS[p.st] || PIN_COLORS.open}(${fx(p.lng)},${fx(p.lat)})`).join(",");
    const view = pts.length === 1 ? `${fx(pts[0].lng)},${fx(pts[0].lat)},18` : "auto";
    const url = `https://api.mapbox.com/styles/v1/mapbox/satellite-streets-v12/static/${overlay}/${view}/${w}x${h}@2x?padding=48&access_token=${encodeURIComponent(token)}`;
    return { url, w, h, count: pts.length, left };
  }

  // Link that opens an item's spot in the phone's or computer's map app
  const mapUrl = (loc) => (loc && isFinite(loc.lat) && isFinite(loc.lng) ? `https://www.google.com/maps/search/?api=1&query=${loc.lat},${loc.lng}` : "");

  function signatureLines(cons) {
    cons = cons || {};
    return [cons.name, cons.title, cons.credentials, cons.email, cons.phone].filter((x) => x && String(x).trim());
  }


  // ---------------------------------------------------------------------
  // Site visit: arrival and departure, kept as the wall-clock time on the
  // phone ("09:07"), shown rounded to the nearest quarter hour.
  // content._visit = { date, start: "HH:MM", end: "HH:MM", show: true }
  // ---------------------------------------------------------------------
  const toMins = (hhmm) => { const m = String(hhmm || "").match(/^(\d{1,2}):(\d{2})/); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
  const roundQ = (mins) => (mins == null ? null : Math.round(mins / 15) * 15);
  function clock12(mins) {
    if (mins == null) return "";
    mins = ((mins % 1440) + 1440) % 1440;
    const h = Math.floor(mins / 60), m = mins % 60;
    return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
  }
  const fmtHours = (h) => (Math.round(h * 100) / 100).toFixed(2).replace(/\.?0+$/, "");
  function visitInfo(r) {
    const v = ((r && r.content) || {})._visit;
    if (!v || toMins(v.start) == null) return null;
    const start = roundQ(toMins(v.start));
    const endRaw = toMins(v.end);
    let end = endRaw == null ? null : roundQ(endRaw);
    let hours = null;
    if (end != null) {
      let diff = end - start;
      if (diff < 0) diff += 1440; // left after midnight
      hours = Math.min(24, Math.max(0.25, diff / 60));
      if (diff === 0) end = start + 15;
    }
    const text = end == null ? `Arrived ${clock12(start)}` : `${clock12(start)} to ${clock12(end)} (${fmtHours(hours)} ${hours === 1 ? "hour" : "hours"})`;
    return { start, end, hours, text, show: v.show !== false, date: v.date || r.report_date, startText: clock12(start), endText: end == null ? "" : clock12(end) };
  }

  // ---------------------------------------------------------------------
  // Assigned to: who will do each item. One name, or several separated by
  // commas ("Stephanie, Landscaper").
  // ---------------------------------------------------------------------
  const ASSIGNABLE = ["observations", "photos", "punchlist"];
  const norm = (s) => String(s || "").toLowerCase().replace(/\s+/g, " ").trim();
  const assignees = (v) => String(v || "").split(/\s*(?:,|;|\/|&|\band\b)\s*/i).map((x) => x.trim()).filter(Boolean);
  // Does an item's "Assigned to" mean this person? Full name or first name.
  function assignedTo(it, name) {
    const n = norm(name);
    if (!n) return false;
    const first = n.split(" ")[0];
    // "Stephanie" matches "Stephanie Lara" either way round
    return assignees(it.assigned).some((a) => { const x = norm(a); return x === n || (!x.includes(" ") && x === first) || (!n.includes(" ") && x.split(" ")[0] === n); });
  }
  const itemHasContent = (it) => !!(it.photo || String(it.text || it.note || it.recommendation || "").trim());
  function itemsFor(r, name) {
    const out = [];
    for (const s of (r && r.sections) || []) {
      if (!ASSIGNABLE.includes(s.kind)) continue;
      for (const it of (((r.content || {})[s.key] || {}).items || [])) if (itemHasContent(it) && assignedTo(it, name)) out.push(it);
    }
    return out;
  }
  // A copy of the report with only the items assigned to one person, for a
  // team member or contractor. Notes and priorities stay with the client copy.
  function forRecipient(r, rec) {
    const copy = JSON.parse(JSON.stringify(r));
    const name = rec.match || rec.name;
    copy.sections = copy.sections.filter((s) => ASSIGNABLE.includes(s.kind));
    for (const s of copy.sections) {
      const c = copy.content[s.key] || { items: [] };
      c.items = (c.items || []).filter((it) => assignedTo(it, name));
    }
    copy.items_for = rec.name || name;
    return copy;
  }

  // ---------------------------------------------------------------------
  // One entry page: a report is filled in once (Summary, one list of items,
  // Follow-up) and shown in any layout (report type) at the end. Such a
  // report has content._entry; its stored sections are the entry page's.
  // applyLayout(r, type) gives the same report laid out as that type, so
  // everything that shows, downloads or sends a report works as before.
  // ---------------------------------------------------------------------
  const ENTRY_SECTIONS = [
    { key: "summary", title: "Summary", kind: "notes", help: "Optional: a few sentences about the visit." },
    { key: "items", title: "Items", kind: "punchlist", help: "One item for each thing you saw or that needs doing. Tap an item to add a photo, notes, who it's assigned to, a due date, and tick Done when it's finished." },
    { key: "followup", title: "Follow-up", kind: "notes", help: "Optional: next visit, open questions and anything the client needs to do." },
  ];
  const isEntry = (r) => !!(r && r.content && r.content._entry);
  const joinText = (...parts) => parts.map((x) => String(x || "").trim()).filter(Boolean).join("\n");

  // What each report includes (chosen on the assessment's second step).
  // Everything is on unless it's been turned off.
  const INCLUDE = [
    { key: "glance", label: "At a glance", help: "A few lines up top: open items, decisions waiting, completed, carried over" },
    { key: "next", label: "Next steps", help: "Written for you from the items: Priority 1, Priority 2, decisions waiting" },
    { key: "coming", label: "Coming up", help: "Items planned for a later month, by month (\"Coming up: February 2027\")" },
    { key: "done", label: "Completed items", help: "Items marked Done, with who did them and when" },
  ];
  const includes = (r, key) => (((r && r.content) || {})._include || {})[key] !== false;

  // The Executive Summary: built in, for the homeowner or property manager.
  // Each person's list (no photos, a "View photos" link instead), what's
  // waiting on the owner, and what's coming up.
  const EXEC_TYPE = {
    id: "exec-summary", name: "Executive Summary", builtin: true, active: true,
    description: "Short overview for the owner or property manager: each person's list, decisions waiting and what's coming up. Photos open from a link.",
    sections: [
      { key: "summary", title: "Visit Summary", kind: "notes" },
      { key: "people", title: "Who's Doing What", kind: "punchlist", by: "person", compact: true },
      { key: "next", title: "Next Steps", kind: "priorities" },
      { key: "followup", title: "Follow-up", kind: "notes" },
    ],
  };

  const firstLineOf = (t) => String(t || "").split("\n").map((l) => l.replace(/^\s*[-•*]\s+/, "").replace(/\*\*/g, "").trim()).find(Boolean) || "";
  const isOpen = (it) => (it.status || "open") !== "done";
  const waitingOnOwner = (it) => it.approval === "yes" && !it.owner_decision && isOpen(it);
  const monthOf = (iso) => String(iso || "").slice(0, 7);
  // Planned for a month after this visit's month
  const later = (it, r) => !!it.month && it.month > monthOf((r && r.report_date) || new Date().toISOString());

  // Next Steps, written from the items: decisions waiting, Priority 1 to 5,
  // Future / ongoing, then Coming up by month. Completed items are left out.
  function nextSteps(items, r) {
    const open = (items || []).filter((it) => isOpen(it) && firstLineOf(it.text || it.note));
    const line = (it) => {
      const meta = [it.assigned, it.due ? `due ${dueLabel(it)}` : "", it.approval === "yes" && !it.owner_decision && it.approver ? `approval: ${it.approver}` : ""].filter(Boolean).join(" · ");
      return firstLineOf(it.text || it.note) + (meta ? ` (${meta})` : "");
    };
    const out = [];
    const used = new Set();
    const add = (group, list) => { for (const it of list) { if (used.has(it.id)) continue; used.add(it.id); out.push({ id: it.id + "-n", group, tier: it.tier || "", text: line(it) }); } };
    if (includes(r, "next")) {
      add("Waiting on your decision", open.filter(waitingOnOwner));
      for (const t of TIERS) add(t.label, open.filter((it) => (it.tier || "") === t.key && !later(it, r)));
    }
    if (includes(r, "coming")) {
      const months = [...new Set(open.filter((it) => later(it, r)).map((it) => it.month))].sort();
      for (const m of months) add(`Coming up: ${monthLabel(m)}`, open.filter((it) => it.month === m).sort((a, b) => tierRank(a.tier) - tierRank(b.tier)));
    }
    return out;
  }

  // "At a glance": a few lines for the top of the report
  function glanceText(items, r) {
    const v = (items || []).filter(itemHasContent);
    if (!v.length) return "";
    const open = v.filter(isOpen), done = v.filter((it) => !isOpen(it));
    const p1 = open.filter((it) => it.tier === "p1").length;
    const wait = v.filter(waitingOnOwner).length;
    const carried = open.filter((it) => it.carried).length;
    const coming = open.filter((it) => later(it, r)).length;
    const people = [...new Set(open.flatMap((it) => assignees(it.assigned)))];
    const n = (k, one, many) => `**${k}** ${k === 1 ? one : many}`;
    const lines = [
      `- ${n(open.length, "open item", "open items")}${p1 ? `, ${p1} of them Priority 1` : ""}`,
      people.length ? `- Being handled by ${people.join(", ")}` : "",
      wait ? `- ${n(wait, "item is", "items are")} waiting on your decision` : "",
      done.length ? `- ${n(done.length, "item", "items")} completed` : "",
      carried ? `- ${n(carried, "item", "items")} carried over from earlier visits` : "",
      coming ? `- ${n(coming, "item", "items")} planned for the coming months` : "",
    ];
    return lines.filter(Boolean).join("\n");
  }

  // The layout (report type) for a report: its own (content._layout for the
  // built-in Executive Summary, otherwise type_id) or the one named by id.
  const layoutIdOf = (r) => (((r && r.content) || {})._layout) || (r && r.type_id) || "";
  function findLayout(types, r, id) {
    const want = id || layoutIdOf(r);
    if (want === EXEC_TYPE.id) return EXEC_TYPE;
    return (types || []).find((t) => t.id === want) || (!id ? (types || []).find((t) => t.name === (r && r.type_name)) : null) || null;
  }
  function applyLayout(r, type) {
    if (!isEntry(r) || !type) return r;
    const src = r.content || {};
    const notes = (r.sections || []).filter((s) => s.kind === "notes");
    const summary = notes.length ? String((src[notes[0].key] || {}).text || "") : "";
    const followup = notes.length > 1 ? String((src[notes[notes.length - 1].key] || {}).text || "") : "";
    const itemSec = (r.sections || []).find((s) => s.kind === "punchlist");
    const all = itemSec ? ((src[itemSec.key] || {}).items || []).filter(itemHasContent) : [];
    // Priority 1 first, then 2, 3 and so on (Future last, no priority after
    // that); within a priority the soonest due date first, finished items last
    const items = (includes(r, "done") ? all : all.filter(isOpen)).map((it, i) => [it, i])
      .sort(([a, i], [b, j]) => tierRank(a.tier) - tierRank(b.tier) || (a.status === "done") - (b.status === "done") ||
        dueRank(a).localeCompare(dueRank(b)) || String(a.month || "9999").localeCompare(String(b.month || "9999")) || i - j)
      .map(([it]) => it);
    const copy = JSON.parse(JSON.stringify(r));
    const content = {};
    for (const k of Object.keys(copy.content || {})) if (k.startsWith("_")) content[k] = copy.content[k];
    const sections = [];
    const noteSecs = (type.sections || []).filter((s) => s.kind === "notes");
    const clone = (x) => JSON.parse(JSON.stringify(x));
    const extra = (it) => ({ assigned: it.assigned || "", due: it.due || "", month: it.month || "", status: it.status || "open", loc: it.loc, approval: it.approval, approver: it.approver, owner_decision: it.owner_decision, from: it.from, carried: it.carried, done_by: it.done_by, done_on: it.done_on, more: clone(it.more || []) });
    const steps = nextSteps(all, r);
    let holdsItems = false, hasNext = false;
    for (const s of type.sections || []) {
      const sec = { ...s };
      if (s.kind === "notes") {
        const i = noteSecs.indexOf(s);
        content[s.key] = { text: i === 0 ? summary : i === noteSecs.length - 1 ? followup : "" };
      } else if (s.kind === "observations") {
        holdsItems = true;
        content[s.key] = { items: items.map((it) => ({ id: it.id, photo: clone(it.photo), text: it.text || "", recommendation: it.note || "", tier: it.tier || "", ...extra(it) })) };
      } else if (s.kind === "photos") {
        holdsItems = true;
        content[s.key] = { items: items.map((it) => ({ id: it.id, photo: clone(it.photo), note: joinText(it.text, it.note), tier: it.tier || "", ...extra(it) })) };
      } else if (s.kind === "punchlist") {
        holdsItems = true;
        content[s.key] = { items: clone(items) };
      } else if (s.kind === "priorities") {
        // Next steps are written from the items (nothing to type twice)
        hasNext = true;
        content[s.key] = { items: steps };
      } else content[s.key] = clone(src[s.key] || { items: [] });
      sections.push(sec);
    }
    // Nothing is left out when a layout has no place for it
    if (items.length && !holdsItems) { sections.push({ key: "_items", title: "Observations", kind: "observations" }); content._items = { items: items.map((it) => ({ id: it.id, photo: clone(it.photo), text: it.text || "", recommendation: it.note || "", tier: it.tier || "", ...extra(it) })) }; }
    if (!hasNext && steps.length) {
      // After the items, before the closing notes
      const at = sections.length && sections[sections.length - 1].kind === "notes" && noteSecs.length > 1 ? sections.length - 1 : sections.length;
      sections.splice(at, 0, { key: "_next", title: "Next Steps", kind: "priorities" });
      content._next = { items: steps };
    }
    if (!noteSecs.length && summary.trim()) { sections.unshift({ key: "_summary", title: "Summary", kind: "notes" }); content._summary = { text: summary }; }
    if (noteSecs.length < 2 && followup.trim()) { sections.push({ key: "_followup", title: "Follow-up", kind: "notes" }); content._followup = { text: followup }; }
    // At a glance, right after the summary
    const glance = includes(r, "glance") || type.id === EXEC_TYPE.id ? glanceText(all, r) : "";
    if (glance) {
      const first = sections.findIndex((s) => s.kind === "notes");
      const at = first >= 0 && String((content[sections[first].key] || {}).text || "").trim() ? first + 1 : 0;
      sections.splice(at, 0, { key: "_glance", title: "At a Glance", kind: "notes" });
      content._glance = { text: glance };
    }
    copy.type_id = type.id || copy.type_id;
    copy.type_name = type.name || copy.type_name;
    copy.sections = sections;
    copy.content = content;
    return copy;
  }
  // "Due 12/15/26 · Complete" under an observation or photo
  // Several photos of one thing, side by side (wide view, close-up...)
  // pics: [{ u: url, id: photo id }]. Tap any photo to see it full size.
  const imgTag = (x) => `<img src="${esc(x.u)}" data-ph="${esc(x.id || "")}" alt="" title="Tap to see it larger">`;
  const picsOf = (it, photoUrl, from = 0) => photosOf(it).slice(from).map((p) => ({ u: photoUrl(p), id: p.id })).filter((x) => x.u);
  function clusterHtml(pics) {
    if (!pics.length) return "";
    if (pics.length === 1) return `<div class="rp-photo">${imgTag(pics[0])}</div>`;
    return `<div class="rp-photo rp-cluster n${Math.min(pics.length, 4)}">${pics.map(imgTag).join("")}</div>`;
  }
  // Full-size photo viewer for the report on screen (team app, client link, portal)
  function openPhoto(src) {
    if (!src || typeof document === "undefined") return;
    const box = document.createElement("div");
    box.className = "rp-lightbox";
    box.innerHTML = `<img src="${esc(src)}" alt=""><button type="button" aria-label="Close">✕</button>`;
    // Fit the box to what's on screen, even on a phone page that is
    // zoomed or wider than the screen
    const vv = window.visualViewport;
    const fit = () => { if (vv) Object.assign(box.style, { left: vv.offsetLeft + "px", top: vv.offsetTop + "px", width: vv.width + "px", height: vv.height + "px" }); };
    const close = () => { box.remove(); document.removeEventListener("keydown", onKey); if (vv) { vv.removeEventListener("resize", fit); vv.removeEventListener("scroll", fit); } };
    const onKey = (e) => { if (e.key === "Escape") close(); };
    box.onclick = close;
    document.addEventListener("keydown", onKey);
    if (vv) { vv.addEventListener("resize", fit); vv.addEventListener("scroll", fit); }
    fit();
    document.body.appendChild(box);
  }
  function openPhotoById(id) {
    const img = id && [...document.querySelectorAll(".rp img[data-ph]")].find((i) => i.dataset.ph === id);
    if (img) { const d = img.closest("details"); if (d) d.open = true; openPhoto(img.src); }
  }
  if (typeof document !== "undefined") document.addEventListener("click", (e) => {
    const img = e.target.closest && e.target.closest(".rp img[data-ph]");
    if (img) { e.preventDefault(); openPhoto(img.src); }
  });
  function itemStatusLine(it) {
    const out = [];
    if (it.month && (it.status || "open") !== "done") out.push(`Planned for ${monthLabel(it.month)}`);
    if (it.due && (it.status || "open") !== "done") out.push(`Due ${dueLabel(it)}`);
    if (it.status === "done") out.push(it.done_by || it.done_on ? completedLine(it) : "Complete");
    else if (it.status === "progress") out.push("In progress");
    return out.join(" · ");
  }

  // photoUrl(photo) returns a URL string for a photo object
  function reportHtml(r, photoUrl) {
    const content = r.content || {};
    const head = [
      ["Property", r.property || r.client_name],
      ["Community", r.community],
      ["Contact", r.contact_name],
      // Who signs off on the items marked "Approval: Needed"
      ["Approver", [...new Set([...approvalItems(r).values()].map((it) => it.approver || "Owner"))].join(", ")],
      ["Consultant", (r.consultant && r.consultant.name) || ""],
      ["Date", niceDate(r.report_date)],
      ["Time on site", visitInfo(r) && visitInfo(r).show ? visitInfo(r).text : ""],
      ["Items for", r.items_for || ""],
    ].filter(([, v]) => v && String(v).trim());

    let body = "";
    for (const sec of r.sections || []) {
      const c = content[sec.key];
      if (!sectionHasContent(sec, c)) continue;
      body += `<section class="rp-section"><h2>${esc(sec.title)}</h2>`;
      if (sec.kind === "notes") body += `<div class="rp-rich">${richHtml(c.text)}</div>`;
      if (sec.kind === "observations" || sec.kind === "photos") {
        for (const it of c.items) {
          const text = sec.kind === "photos" ? it.note : it.text;
          if (!it.photo && !String(text || "").trim() && !String(it.recommendation || "").trim()) continue;
          const urls = picsOf(it, photoUrl);
          body += `<div class="rp-obs ${urls.length ? "" : "no-photo"}" data-item="${esc(it.id)}">`;
          if (urls.length) body += clusterHtml(urls);
          body += `<div class="rp-obs-text">`;
          if (tierFull(it.tier)) body += `<p class="rp-prio rp-prio-${esc(it.tier)}">${esc(tierFull(it.tier))}</p>`;
          if (sec.kind === "observations") {
            if (String(it.text || "").trim()) body += `<p class="rp-label">Observation:</p><div class="rp-rich">${richHtml(it.text)}</div>`;
            if (String(it.recommendation || "").trim()) body += `<p class="rp-label">Recommendation:</p><div class="rp-rich">${richHtml(it.recommendation)}</div>`;
          } else if (String(text || "").trim()) {
            body += `<div class="rp-rich">${richHtml(text)}</div>`;
          }
          if (String(it.assigned || "").trim()) body += `<p class="rp-assigned"><span class="rp-label">Assigned to:</span> ${esc(it.assigned)}</p>`;
          if (itemStatusLine(it)) body += `<p class="rp-assigned rp-itemstatus ${it.status === "done" ? "is-done" : ""}">${esc(itemStatusLine(it))}</p>`;
          body += `</div></div>`;
        }
      }
      if (sec.kind === "punchlist" && sec.compact) {
        // Executive Summary: one short list per person, photos behind a link
        body += `<p class="rp-count">${esc(punchCounts(c.items))}</p>`;
        let n = 0;
        for (const g of groupPunch(c.items, sec.by || "person")) {
          body += `<h3 class="rp-h3">${esc(g.title)}</h3><table class="rp-table rp-punch rp-compact"><thead><tr><th>Item</th><th>Priority</th><th>Due</th><th>Status</th></tr></thead><tbody>`;
          for (const it of g.items) {
            const urls = picsOf(it, photoUrl);
            const tags = punchTags(it);
            body += `<tr class="st-${esc(it.status || "open")}" data-item="${esc(it.id)}"><td><span class="rp-num">${++n}</span>${String(it.text || "").trim() ? `<div class="rp-rich rp-task">${richHtml(firstLineOf(it.text))}</div>` : ""}${it.month && it.status !== "done" ? `<span class="rp-tag">Planned for ${esc(monthLabel(it.month))}</span>` : ""}${tags.map((x) => `<span class="rp-tag">${esc(x)}</span>`).join("")}
              ${urls.length ? `<details class="rp-photolink"><summary>View ${urls.length === 1 ? "photo" : `${urls.length} photos`}</summary>${String(it.note || "").trim() ? `<div class="rp-rich rp-pnote">${richHtml(it.note)}</div>` : ""}${clusterHtml(urls)}</details>` : ""}</td>
              <td data-label="Priority">${esc(tierShort(it.tier))}</td><td data-label="Due" class="${/overdue/.test(dueLabel(it)) ? "rp-overdue" : ""}">${esc(dueLabel(it))}</td><td class="rp-status" data-label="Status">${esc(statusLabel(it.status))}</td></tr>`;
          }
          body += `</tbody></table>`;
        }
      }
      if (sec.kind === "punchlist" && !sec.compact) {
        body += `<p class="rp-count">${esc(punchCounts(c.items))}</p>`;
        // A sent report carries its map as a picture, so the client's link needs no map key
        const map = c.mapImage ? { url: c.mapImage } : overviewMap(c.items, 680, 360, content._punchSort);
        if (map) body += `<figure class="rp-map-fig"><img src="${esc(map.url)}" alt="Map of the property with numbered pins for the punch list items" onerror="this.parentNode.style.display='none'">
          <figcaption>Pin numbers match the item numbers below. <span class="pin-key"><i style="background:#e8644a"></i>Open <i style="background:#f3a33a"></i>In progress <i style="background:#009344"></i>Complete</span></figcaption></figure>`;
        const by = content._punchSort;
        const nums = numberPunch(c.items, by);
        for (const g of groupPunch(c.items, by)) {
          body += `<h3 class="rp-h3">${esc(g.title)}</h3><table class="rp-table rp-punch"><thead><tr><th>Photo</th><th>Item</th><th>Priority</th><th>Assigned</th><th>Due</th><th>Status</th></tr></thead><tbody>`;
          for (const it of g.items) {
            const url = it.photo ? photoUrl(it.photo) : "";
            const tags = punchTags(it);
            const extraPhotos = photosOf(it).length - 1;
            if (it.month && it.status !== "done") tags.unshift(`Planned for ${monthLabel(it.month)}`);
            body += `<tr class="st-${esc(it.status || "open")}" data-item="${esc(it.id)}"><td class="rp-pphoto">${url ? imgTag({ u: url, id: it.photo.id }) : ""}${extraPhotos > 0 ? `<details class="rp-photolink"><summary>+${extraPhotos} more</summary>${clusterHtml(picsOf(it, photoUrl, 1))}</details>` : ""}</td>
              <td><span class="rp-num">${nums.get(it.id)}</span>${String(it.text || "").trim() ? `<div class="rp-rich rp-task">${richHtml(it.text)}</div>` : ""}${String(it.note || "").trim() ? `<div class="rp-rich rp-pnote">${richHtml(it.note)}</div>` : ""}${tags.map((x) => `<span class="rp-tag">${esc(x)}</span>`).join("")}${mapUrl(it.loc) ? `<a class="rp-tag rp-map" href="${esc(mapUrl(it.loc))}" target="_blank" rel="noopener">📍 View on map</a>` : ""}</td>
              <td data-label="Priority">${esc(tierShort(it.tier))}</td><td data-label="Assigned">${esc(it.assigned || "")}</td><td data-label="Due" class="${/overdue/.test(dueLabel(it)) ? "rp-overdue" : ""}">${esc(dueLabel(it))}</td><td class="rp-status" data-label="Status">${esc(statusLabel(it.status))}</td></tr>`;
          }
          body += `</tbody></table>`;
        }
      }
      if (sec.kind === "priorities") {
        body += `<table class="rp-table"><thead><tr><th>Priority</th><th>What needs to happen</th></tr></thead><tbody>`;
        for (const g of groupPriorities(c.items)) {
          g.items.forEach((it, i) => {
            body += `<tr>${i === 0 ? `<td class="rp-tier" rowspan="${g.items.length}"><strong>${esc(g.label)}</strong></td>` : ""}<td><div class="rp-rich">${richHtml(it.text)}</div></td></tr>`;
          });
        }
        body += `</tbody></table>`;
      }
      body += `</section>`;
    }

    const sig = signatureLines(r.consultant);
    return `
      <article class="rp">
        <header class="rp-head">
          <img class="rp-logo" src="assets/logo.png" alt="Harmony Horticulture">
        </header>
        <h1 class="rp-title">${esc(r.type_name)}</h1>
        <p class="rp-sub">${esc(r.property || r.client_name)}</p>
        <table class="rp-info"><tbody>
          ${head.map(([k, v]) => `<tr><th>${esc(k)}:</th><td>${esc(v)}</td></tr>`).join("")}
        </tbody></table>
        ${body || `<p class="rp-empty">Nothing added yet.</p>`}
        ${awaitingHtml(r)}
        ${sig.length ? `<div class="rp-sig"><p class="rp-label">Prepared by:</p>${sig.map((l, i) => `<div class="${i === 0 ? "rp-sig-name" : ""}">${esc(l)}</div>`).join("")}</div>` : ""}
        <footer class="rp-foot">Harmony Horticulture</footer>
      </article>`;
  }

  // Owner approval on a sent report. Items marked "Approval: Needed" get a
  // box under them: the answer when there is one, buttons for the owner
  // (canDecide) and "Waiting for the owner's approval" for everyone else.
  // approvals: [{ item_id, decision, decided_name, decided_at }]
  // An item keeps one approval key across months: carried-over items keep
  // the key of the item they came from, so an answer follows the item.
  const approvalKey = (it) => it.from || it.id;
  function approvalItems(r) {
    const out = new Map();
    for (const s of r.sections || []) for (const it of ((r.content || {})[s.key] || {}).items || []) if (it.approval === "yes" && it.status !== "done") out.set(it.id, it);
    return out;
  }
  // Still waiting: needs approval, not complete, and no answer yet
  const awaiting = (r, approvals) => {
    const by = new Map((approvals || []).map((a) => [a.item_id, a]));
    return [...approvalItems(r).values()].filter((it) => !it.owner_decision && !by.has(approvalKey(it)));
  };
  function approvalBoxHtml(it, a, canDecide) {
    const when = a && a.decided_at ? new Date(a.decided_at).toLocaleDateString() : "";
    const key = esc(approvalKey(it));
    if (a && a.decision) {
      const ok = a.decision === "approved";
      return `<div class="rp-approve ${ok ? "is-ok" : "is-no"}"><b>${ok ? "✓ Approved" : "✕ Declined"}</b>${a.decided_name ? ` by ${esc(a.decided_name)}` : ""}${when ? ` on ${esc(when)}` : ""}${a.note ? `<div class="rp-approve-note">“${esc(a.note)}”</div>` : ""}${canDecide ? ` <button type="button" class="rp-approve-undo no-print" data-undo="${key}">Change</button>` : ""}</div>`;
    }
    const who = it.approver ? esc(it.approver) : "the owner";
    if (!canDecide) return `<div class="rp-approve is-wait"><span class="rp-approve-dot"></span>Waiting on ${who === "the owner" ? "the owner's" : `${who}'s`} approval</div>`;
    return `<div class="rp-approve is-ask no-print"><span>Your approval is needed</span>
      <button type="button" class="rp-approve-yes" data-yes="${key}">Approve</button>
      <button type="button" class="rp-approve-no" data-no="${key}">Decline</button></div>`;
  }
  // Puts the approval boxes on a shown report and updates "Items awaiting
  // approval" at the bottom (answered items drop off that list)
  function addApprovals(root, r, approvals, canDecide) {
    const items = approvalItems(r);
    const by = new Map((approvals || []).map((a) => [a.item_id, a]));
    root.querySelectorAll("[data-item]").forEach((el) => {
      const it = items.get(el.dataset.item);
      if (!it) return;
      // Under the item's own words: the observation text, or the Item
      // column of a list (the 2nd cell when the 1st is the photo)
      const first = el.children[0];
      const host = el.querySelector(".rp-obs-text") || (first && first.classList.contains("rp-pphoto") ? el.children[1] : first) || el;
      const old = host.querySelector(".rp-approve");
      if (old) old.remove();
      // The live box replaces the printed "Approval needed from …" tag
      host.querySelectorAll(".rp-tag").forEach((t) => { if (/^Approval needed/.test(t.textContent)) t.remove(); });
      host.insertAdjacentHTML("beforeend", approvalBoxHtml(it, by.get(approvalKey(it)) || it.owner_decision, canDecide));
    });
    root.querySelectorAll("[data-await]").forEach((row) => { row.hidden = by.has(row.dataset.await); });
    const sec = root.querySelector(".rp-awaiting");
    if (sec) sec.hidden = ![...sec.querySelectorAll("[data-await]")].some((x) => !x.hidden);
    return items;
  }
  // "Items awaiting approval" at the bottom of the report
  function awaitingHtml(r) {
    const list = [...approvalItems(r).values()].filter((it) => !it.owner_decision && String(it.text || it.note || "").trim());
    if (!list.length) return "";
    const seen = new Set();
    const rows = list.filter((it) => !seen.has(approvalKey(it)) && seen.add(approvalKey(it))).map((it) => `<tr data-await="${esc(approvalKey(it))}"><td><div class="rp-rich">${richHtml(firstText(it))}</div>${it.carried ? `<span class="rp-tag">Waiting since ${esc(shortDate(it.carried))}</span>` : ""}</td><td>${esc(tierShort(it.tier))}</td><td>${esc(it.approver || "Owner")}</td><td>${esc(dueLabel(it))}</td></tr>`).join("");
    return `<section class="rp-section rp-awaiting"><h2>Items awaiting approval</h2>
      <table class="rp-table rp-await-table"><thead><tr><th>Item</th><th>Priority</th><th>To approve</th><th>Due</th></tr></thead><tbody>${rows}</tbody></table></section>`;
  }
  const firstText = (it) => String(it.text || it.note || "").trim();

  window.Report = { BILLING, billingLabel, approvalItems, addApprovals, approvalKey, awaiting, awaitingHtml, TIERS, esc, parseRich, richHtml, plain, niceDate, fileBase, sectionHasContent, groupPriorities, signatureLines, reportHtml, STATUSES, statusLabel, tierShort, tierFull, completedLine, tierRank, shortDate, dueLabel, groupPunch, punchCounts, punchTags, punchVisible, mapUrl, numberPunch, overviewMap, setMapToken, visitInfo, toMins, roundQ, clock12, fmtHours, assignees, assignedTo, itemsFor, forRecipient, ASSIGNABLE, ENTRY_SECTIONS, isEntry, applyLayout, itemStatusLine, itemHasContent, photosOf, allPhotos, monthLabel, monthShort, INCLUDE, includes, EXEC_TYPE, nextSteps, glanceText, findLayout, layoutIdOf, openPhoto, openPhotoById };
})();
