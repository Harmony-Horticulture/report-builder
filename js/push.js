// =====================================================================
// Phone notifications (web push): the "Turn on notifications" card.
// One tap per phone or computer; an iPhone needs Harmony added to the
// home screen first (Share > Add to Home Screen). Saves the device in
// push_subscriptions; todo-reminders sends to it when someone is tagged.
//   HHPush.offer(sb, container, where, after)
//     sb: the page's Supabase client (or null to use the saved login); container: element to put the card
//     in; where: "afterbegin" or "beforeend"; after: optional selector of
//     an element inside container to place the card right after.
// Used on the home page and the dashboard.
// =====================================================================
(function () {
  const cfg = window.HH_CONFIG || {};
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const b64 = (s) => { const p = "=".repeat((4 - (s.length % 4)) % 4); const raw = atob((s + p).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(raw, (c) => c.charCodeAt(0)); };
  const DISMISS = "hh-push-later";
  const DEMO = new URLSearchParams(location.search).has("demo") || !(cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY);
  let own = null;
  // The page's own signed-in client, or one that shares its saved login
  const client = (sb) => sb || own || (own = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true } }));

  async function subscribe(sb) {
    if (!navigator.serviceWorker.controller) await navigator.serviceWorker.register("sw.js");
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(cfg.VAPID_PUBLIC_KEY) });
    const j = sub.toJSON();
    const device = /iPhone|iPad/.test(navigator.userAgent) ? "iPhone" : /Android/.test(navigator.userAgent) ? "Android" : "Computer";
    const { data: s } = await sb.auth.getSession();
    const res = await sb.from("push_subscriptions").upsert({ user_id: s.session.user.id, endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, device }, { onConflict: "endpoint" });
    if (res.error) throw new Error(res.error.message);
  }

  async function offer(sb, container, where, after) {
    if (DEMO || !container || !cfg.VAPID_PUBLIC_KEY || container.querySelector(".hm-push")) return;
    sb = client(sb);
    const { data: ses } = await sb.auth.getSession();
    if (!ses.session) return;
    const ios = /iPhone|iPad/.test(navigator.userAgent);
    const installed = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone;
    const can = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
    if (can && Notification.permission === "granted") {
      // Already on: make sure this device is saved (a new phone, or the key changed)
      try { await subscribe(sb); } catch (e) { /* try again next visit */ }
      return;
    }
    if (can && Notification.permission === "denied") return;
    try { if (Number(localStorage.getItem(DISMISS) || 0) > Date.now()) return; } catch (e) { /* private mode */ }
    let msg, btn = "";
    if (can) { msg = "Get a notification on this device when someone tags you on a to-do or proposal."; btn = `<button type="button" data-push-on>Turn on notifications</button>`; }
    else if (ios && !installed) msg = "To get notifications on your iPhone: tap Share, then Add to Home Screen, and open Harmony from that icon.";
    else return;
    const html = `<div class="hm-push"><span>${esc(msg)}</span>${btn}<button type="button" class="secondary small" data-push-later>Not now</button></div>`;
    const anchor = after && container.querySelector(after);
    if (anchor) anchor.insertAdjacentHTML("afterend", html); else container.insertAdjacentHTML(where || "afterbegin", html);
    const card = container.querySelector(".hm-push");
    card.querySelector("[data-push-later]").onclick = () => { try { localStorage.setItem(DISMISS, String(Date.now() + 7 * 864e5)); } catch (e) { /* private mode */ } card.remove(); };
    const on = card.querySelector("[data-push-on]");
    if (on) on.onclick = async () => {
      try {
        const perm = await Notification.requestPermission();
        if (perm !== "granted") { card.innerHTML = "<span>Notifications are off. You'll still get the emails.</span>"; return; }
        await subscribe(sb);
        card.innerHTML = "<span>Notifications are on for this device.</span>";
      } catch (e) { card.innerHTML = `<span>Couldn't turn on notifications: ${esc(e.message || e)}</span>`; }
    };
  }
  window.HHPush = { offer, subscribe };
})();
