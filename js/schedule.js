// =====================================================================
// Service schedule math, shared by the Client programs page and the
// dashboard: when each recurring service is next due, from how often it
// runs and the last visit logged in the Time Tracker.
//
//   HHSchedule.due(service, visits, today) -> { last, next, status, offSeason }
//   status: "overdue" | "week" (next 7 days) | "soon" (8-14 days) | "later" | "off" | "done"
// =====================================================================
(function () {
  const DAY = 864e5;
  const CADENCES = [
    ["weekly", "Weekly", 7, 52 / 12],
    ["every_2_weeks", "Every 2 weeks", 14, 26 / 12],
    ["twice_a_month", "Twice a month", 15, 2],
    ["monthly", "Monthly", 30, 1],
    ["every_2_months", "Every 2 months", 61, 0.5],
    ["quarterly", "Quarterly", 91, 1 / 3],
    ["twice_a_year", "Twice a year", 182, 1 / 6],
    ["yearly", "Once a year", 365, 1 / 12],
    ["one_time", "One time", 0, 0],
  ];
  const BY = Object.fromEntries(CADENCES.map(([k, label, days, perMonth]) => [k, { label, days, perMonth }]));
  // The annual budget categories (Kasey's list)
  const CATEGORIES = ["Plant health and pest", "Tree care", "Flowers", "Water and irrigation", "Nutrition", "Consulting",
    "Horticultural services", "Landscape services", "Maintenance", "Enhancements and repairs", "Seasonal decor and events"];
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const SUMMER = [6, 7, 8, 9];

  const pad = (n) => String(n).padStart(2, "0");
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parse = (s) => { const [y, m, d] = String(s).slice(0, 10).split("-").map(Number); return new Date(y, m - 1, d); };
  const addDays = (s, n) => iso(new Date(parse(s).getTime() + n * DAY + 3600e3));
  const monthOf = (s) => Number(String(s).slice(5, 7));
  const runsIn = (sv, m) => !sv.months || !sv.months.length || sv.months.map(Number).includes(m);

  // First day on or after `date` in a month the service runs
  function intoSeason(sv, date) {
    let d = parse(date);
    for (let i = 0; i < 12 && !runsIn(sv, d.getMonth() + 1); i++) d = new Date(d.getFullYear(), d.getMonth() + 1, 1);
    return iso(d);
  }

  // Last visit: the newest time entry at this client, by the assigned
  // person when the service has one of us assigned
  function lastVisit(sv, visits) {
    let last = "";
    for (const v of visits || []) {
      if (String(v.client_id) !== String(sv.client_id)) continue;
      if (sv.user_id && v.user_id !== sv.user_id) continue;
      if (v.entry_date > last) last = v.entry_date;
    }
    return last;
  }

  function due(sv, visits, today) {
    today = today || iso(new Date());
    const c = BY[sv.cadence] || BY.monthly;
    const last = lastVisit(sv, visits);
    if (sv.active === false) return { last, next: "", status: "done" };
    let next;
    if (sv.cadence === "one_time") {
      next = sv.next_date || sv.start_date || "";
      if (!next) return { last, next: "", status: "later" };
      if (last && last >= next) return { last, next, status: "done" };
    } else {
      next = last ? addDays(last, c.days) : (sv.start_date && sv.start_date > today ? sv.start_date : today);
      if (sv.next_date && sv.next_date > next) next = sv.next_date;
      next = intoSeason(sv, next);
    }
    if (sv.end_date && next > sv.end_date) return { last, next: "", status: "done" };
    const off = !runsIn(sv, monthOf(today)) && next > today;
    const status = next < today ? "overdue" : next <= addDays(today, 6) ? "week" : next <= addDays(today, 13) ? "soon" : off ? "off" : "later";
    return { last, next, status, offSeason: off };
  }

  const hoursIn = (sv, month) => (SUMMER.includes(month) && sv.summer_hours != null && sv.summer_hours !== "" ? Number(sv.summer_hours) : Number(sv.hours_per_visit || 0));
  // Expected visits, hours and dollars in a month (1-12)
  function month(sv, m) {
    if (sv.active === false || !runsIn(sv, m)) return { visits: 0, hours: 0, amount: 0 };
    const c = BY[sv.cadence] || BY.monthly;
    let visits = c.perMonth;
    if (sv.cadence === "one_time" || sv.cadence === "yearly") visits = (sv.next_date || sv.start_date) && monthOf(sv.next_date || sv.start_date) === m ? 1 : 0;
    const hours = visits * hoursIn(sv, m);
    return { visits, hours, amount: hours * Number(sv.rate || 0) };
  }

  // Which budget category a Time Tracker service, receipt vendor or
  // QuickBooks product belongs in (best guess from its name; editable
  // where it matters)
  const RULES = [
    [/tree|arbor|prun|palm/i, "Tree care"],
    [/pest|treat|insect|mite|fung|weed|nutsedge|pre-?emergent|plant health|american tree|adaptive/i, "Plant health and pest"],
    [/fertil|nutri|ez-?flo|feed|mitogro|worm|humic|root ?works|helena|soil/i, "Nutrition"],
    [/water|irrigat|sprinkler|drip|controller|ewing|controlled rain|one fix|hunter|valve/i, "Water and irrigation"],
    [/flower|annual|rose|floral|pot|armstrong|berridge|sakaida|whitfill|nursery|herb|vegetable|veggie|garden/i, "Flowers"],
    [/holiday|christmas|light|decor|centerpiece|event/i, "Seasonal decor and events"],
    [/install|enhance|repair|redo|project|planting|cactus|agave/i, "Enhancements and repairs"],
    [/landscap|mitschele|luis|crew|mow/i, "Landscape services"],
    [/technician|labor|vine/i, "Horticultural services"],
    [/consult|inspect|site visit|report|education|travel|admin - client|oversight|punch/i, "Consulting"],
  ];
  const categoryFor = (text) => { for (const [re, cat] of RULES) if (re.test(String(text || ""))) return cat; return "Maintenance"; };

  // Vendor estimate steps (Client programs > Vendor estimates). days: how
  // long a card can sit at that step before it's flagged.
  const EST_STAGES = [
    { k: "needed", label: "Needed", tip: "Ask the vendor for an estimate", days: 3, next: "Asked the vendor" },
    { k: "asked", label: "Asked", tip: "Waiting on the vendor", days: 7, next: "Estimate received" },
    { k: "received", label: "Received", tip: "Send it to the consultant", days: 3, next: "Sent to the consultant" },
    { k: "to_consultant", label: "With consultant", tip: "Consultant checks it", days: 3, next: "Sent to the client" },
    { k: "to_client", label: "With client", tip: "Waiting on the client", days: 7, next: "Client approved" },
    { k: "approved", label: "Approved", tip: "Get it on the vendor's schedule", days: 7, next: "Scheduled" },
    { k: "scheduled", label: "Scheduled", tip: "Work is booked", days: 0, next: "Done" },
  ];
  const EST_CLOSED = [{ k: "done", label: "Done" }, { k: "declined", label: "Client declined" }, { k: "not_needed", label: "Not needed" }];
  const estOpen = (e) => EST_STAGES.some((s) => s.k === e.stage);
  const estSince = (e) => (e.stage_dates && e.stage_dates[e.stage]) || String(e.created_at || iso(new Date())).slice(0, 10);
  const estDays = (e, today) => Math.max(0, Math.round((new Date(today) - new Date(estSince(e))) / 864e5));
  // Sitting too long: past the step's days, or a scheduled date that has passed
  function estLate(e, today) {
    if (!estOpen(e)) return false;
    if (e.stage === "scheduled") return !!(e.scheduled_for && e.scheduled_for < today);
    const st = EST_STAGES.find((s) => s.k === e.stage);
    return !!st.days && estDays(e, today) > st.days;
  }

  // What we offer, for Sales: a client "has" one when a service or last
  // year's work matches it
  const OFFERINGS = [
    { k: "flowers", label: "Seasonal flowers", short: "Flowers", re: /flower|annual|armstrong|berridge|bloom/i },
    { k: "herbs", label: "Herb or vegetable garden", short: "Herbs", re: /herb|vegetable|veggie/i },
    { k: "trees", label: "Tree pruning", short: "Trees", re: /tree|prun|arbor|palm|heartwood/i },
    { k: "nutrition", label: "EZ-FLO nutrition", short: "EZ-FLO", re: /ez-?flo|fertigat|nutri/i },
    { k: "pest", label: "Plant health and pest care", short: "Plant health", re: /pest|treat|insect|mite|fung|plant health|american tree/i },
    { k: "irrigation", label: "Irrigation check", short: "Irrigation", re: /irrigat|drip|sprinkler|controller|valve/i },
    { k: "decor", label: "Holiday decor and lights", short: "Decor", re: /holiday|christmas|lights?\b|decor|centerpiece/i },
  ];
  const offeringFor = (text) => { const t = String(text || ""); for (const o of OFFERINGS) if (o.re.test(t)) return o.k; return ""; };

  window.HHSchedule = { OFFERINGS, offeringFor, EST_STAGES, EST_CLOSED, estOpen, estDays, estLate, categoryFor, CADENCES, BY, CATEGORIES, MONTHS, due, month, lastVisit, iso, addDays, runsIn,
    label: (k) => (BY[k] || BY.monthly).label };
})();
