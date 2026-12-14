// =====================================================================
// Branded suggestion lists. Any <input list="..."> on the page shows its
// <datalist> choices in a white list right under the field, in the brand
// style, instead of the browser's own (black, off to the side) dropdown.
// Type to narrow it; tap a choice, or use the arrow keys and Enter.
// Anything can still be typed. Picking fires the usual input and change
// events, so the page's own code doesn't need to change.
// =====================================================================
(function () {
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  let box = null, input = null, hits = [], at = -1;

  function ensureBox() {
    if (box) return box;
    box = document.createElement("div");
    box.className = "results hh-suggest";
    box.hidden = true;
    box.addEventListener("mousedown", (e) => {
      const b = e.target.closest("[data-pick]");
      e.preventDefault();
      if (b) pick(hits[Number(b.dataset.pick)]);
    });
    document.body.appendChild(box);
    return box;
  }
  function options(el) {
    const dl = document.getElementById(el.dataset.list);
    return dl ? [...dl.options].map((o) => o.value).filter(Boolean) : [];
  }
  function place() {
    if (!input || box.hidden) return;
    const r = input.getBoundingClientRect();
    if (r.bottom < 0 || r.top > window.innerHeight) { hide(); return; }
    const below = window.innerHeight - r.bottom - 12;
    box.style.left = r.left + "px";
    box.style.width = r.width + "px";
    if (below < 160 && r.top > below) { box.style.top = ""; box.style.bottom = (window.innerHeight - r.top + 4) + "px"; box.style.maxHeight = Math.min(280, r.top - 12) + "px"; }
    else { box.style.bottom = ""; box.style.top = (r.bottom + 4) + "px"; box.style.maxHeight = Math.min(280, below) + "px"; }
  }
  function draw() {
    ensureBox();
    const q = input.value.trim().toLowerCase();
    const all = options(input);
    const starts = (v) => (q && v.toLowerCase().startsWith(q) ? 1 : 0);
    hits = all.filter((v) => !q || v.toLowerCase().includes(q)).sort((a, b) => starts(b) - starts(a)).slice(0, 60);
    if (hits.length === 1 && hits[0].toLowerCase() === q) hits = all.slice(0, 60); // already picked: show the choices again
    at = Math.min(at, hits.length - 1);
    if (!hits.length) { hide(); return; }
    box.innerHTML = hits.map((v, i) => `<button type="button" data-pick="${i}" class="${i === at ? "focus" : ""}">${esc(v)}</button>`).join("");
    box.hidden = false;
    place();
  }
  function hide() { if (box) box.hidden = true; at = -1; }
  function pick(v) {
    if (v == null || !input) return;
    input.value = v;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
    hide();
  }
  // Take over an input the first time it's used
  function adopt(el) {
    if (!el || el.tagName !== "INPUT") return false;
    if (el.hasAttribute("list")) { el.dataset.list = el.getAttribute("list"); el.removeAttribute("list"); el.setAttribute("autocomplete", "off"); }
    return !!el.dataset.list;
  }
  document.addEventListener("focusin", (e) => { if (adopt(e.target)) { input = e.target; at = -1; draw(); } });
  document.addEventListener("pointerdown", (e) => { adopt(e.target); }, true); // before the browser opens its own list
  document.addEventListener("input", (e) => { if (e.target === input && e.isTrusted) { at = -1; draw(); } });
  document.addEventListener("focusout", (e) => { if (e.target === input) setTimeout(() => { if (document.activeElement !== input) hide(); }, 120); });
  document.addEventListener("keydown", (e) => {
    if (e.target !== input || !box) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (box.hidden) draw();
      at = Math.max(0, Math.min(hits.length - 1, at + (e.key === "ArrowDown" ? 1 : -1)));
      draw();
      const f = box.querySelector(".focus"); if (f) f.scrollIntoView({ block: "nearest" });
    } else if (e.key === "Enter" && !box.hidden && at >= 0) { e.preventDefault(); pick(hits[at]); }
    else if (e.key === "Escape" && !box.hidden) { e.stopPropagation(); hide(); }
  }, true);
  window.addEventListener("scroll", place, true);
  window.addEventListener("resize", place);
})();
