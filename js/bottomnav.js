// =====================================================================
// Phone menu at the bottom: big buttons that are easy to tap in the
// field. The first four items stay on the bar; the rest open from
// "More" as a list of large rows. Works with whatever each page puts
// in #bottomNav (it watches for changes), so pages need no changes.
// =====================================================================
(function () {
  const KEEP = 4;
  function setup(nav) {
    let sheet = null;
    let busy = false;
    let obs = null;
    const close = () => { if (sheet) sheet.classList.remove("open"); document.body.classList.remove("bnav-locked"); };
    function build() {
      if (busy) return;
      busy = true;
      const items = Array.from(nav.children).filter((el) => !el.classList.contains("bnav-more"));
      nav.querySelectorAll(".bnav-more").forEach((el) => el.remove());
      if (!sheet) {
        sheet = document.createElement("div");
        sheet.className = "bnav-sheet";
        sheet.innerHTML = `<div class="bnav-backdrop"></div><div class="bnav-panel" role="menu" aria-label="More"><div class="bnav-grip"></div><div class="bnav-list"></div><button type="button" class="bnav-close">Close</button></div>`;
        document.body.appendChild(sheet);
        sheet.querySelector(".bnav-backdrop").onclick = close;
        sheet.querySelector(".bnav-close").onclick = close;
        sheet.querySelector(".bnav-list").addEventListener("click", (e) => { if (e.target.closest("a, button")) setTimeout(close, 0); });
      }
      const list = sheet.querySelector(".bnav-list");
      // Items moved to the sheet earlier belong to the old menu
      list.innerHTML = "";
      if (items.length > KEEP + 1) {
        const extra = items.slice(KEEP);
        extra.forEach((el) => list.appendChild(el));
        const more = document.createElement("button");
        more.type = "button";
        more.className = "bnav-more";
        more.setAttribute("aria-haspopup", "menu");
        more.innerHTML = `<span class="bnav-dots" aria-hidden="true">•••</span><span>More</span>`;
        more.onclick = () => { sheet.classList.add("open"); document.body.classList.add("bnav-locked"); };
        nav.appendChild(more);
      }
      markMore();
      if (obs) obs.takeRecords(); // our own moves are not a new menu
      busy = false;
    }
    // "More" lights up when the page you're on is in its list
    function markMore() {
      const more = nav.querySelector(".bnav-more");
      if (more && sheet) more.classList.toggle("active", !!sheet.querySelector(".bnav-list .active"));
    }
    obs = new MutationObserver(() => { if (!busy) build(); });
    obs.observe(nav, { childList: true });
    // Active-state changes inside the sheet
    const watchSheet = () => sheet && new MutationObserver(markMore).observe(sheet, { attributes: true, subtree: true, attributeFilter: ["class"] });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
    build();
    watchSheet();
  }
  function start() { const nav = document.getElementById("bottomNav"); if (nav) setup(nav); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
