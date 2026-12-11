// =====================================================================
// What the client opens from their email (RC-27). No login: the link
// holds a long random code, so nobody can reach another client's report
// by changing the address.
// =====================================================================
(function () {
  const R = window.Report, S = window.Store, X = window.Exports;
  const params = new URLSearchParams(location.search);
  const token = params.get("r") || params.get("demo") || "";
  const body = document.getElementById("vBody");
  const actions = document.getElementById("vActions");
  const notFound = () => {
    body.innerHTML = `<div class="vmsg"><h1>Report not found</h1><p class="muted">This link may be incomplete. Please use the full link from your email, or reply to that email and we'll send it again.</p></div>`;
  };
  // A team member's or contractor's own copy (only their items)
  const part = params.get("p") || "";
  if (!/^[0-9a-f-]{36}$/i.test(token) || (part && !/^[0-9a-z-]{8,40}$/i.test(part))) return notFound();

  function show(report, photoUrl, pdfHref, pdfMake) {
    document.title = `${report.type_name} · ${report.property || report.client_name} · Harmony Horticulture`;
    body.innerHTML = R.reportHtml(report, photoUrl);
    // A photo tapped in the PDF opens here full size (#ph=<photo id>)
    const ph = (location.hash.match(/ph=([^&]+)/) || [])[1];
    if (ph) setTimeout(() => R.openPhotoById(decodeURIComponent(ph)), 300);
    const name = R.fileBase(report) + ".pdf";
    actions.innerHTML = `<a class="dl" id="vDl" href="${R.esc(pdfHref || "#")}" download="${R.esc(name)}">Download PDF</a><button class="pr" type="button" id="vPrint">Print</button>`;
    document.getElementById("vPrint").onclick = () => window.print();
    if (pdfMake) {
      document.getElementById("vDl").onclick = async (e) => {
        e.preventDefault();
        X.download(await pdfMake(), name);
      };
    }
  }

  // Live: ask the open-report check for the files. Reports with an access
  // code ask for it once; this browser remembers it for that report.
  const KEY = "hh_code_" + token;
  async function openLive(code) {
    const saved = code || localStorage.getItem(KEY) || "";
    const res = await fetch(S.functionUrl("open-report"), {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: S.anonKey() },
      body: JSON.stringify({ token, part, code: saved }),
    });
    const out = await res.json().catch(() => ({}));
    if (res.status === 401 || res.status === 429) {
      if (out.error === "wrong_code" && !code) localStorage.removeItem(KEY);
      return askCode(out.error === "wrong_code" && code ? "That code isn't right. Please check it and try again." : out.error === "locked" ? `Too many tries. Please wait ${out.minutes || 15} minutes and try again, or contact us for help.` : "", out.error === "locked");
    }
    if (!res.ok || !out.json_url) return notFound();
    if (code) { try { localStorage.setItem(KEY, code); } catch (e) { /* private browsing */ } }
    const data = await (await fetch(out.json_url, { cache: "no-store" })).json();
    show(data.report, (p) => p.dataUrl || "", "#", out.pdf_url ? async () => (await fetch(out.pdf_url)).blob() : null);
    // Items that need the owner's approval: the answer, or "waiting". Owners
    // approve in the client portal; the link to it is under the report.
    if (R.approvalItems(data.report).size) {
      R.addApprovals(body, data.report, out.approvals || [], false);
      // Every copy points to the portal, opened on this report
      const to = data.report.id ? `portal.html#/r/${encodeURIComponent(data.report.id)}` : "portal.html";
      body.insertAdjacentHTML("beforeend", `<p class="vportal no-print">To approve or decline items, <a href="${to}">sign in to approve</a>.</p>`);
    }
  }
  function askCode(msg, locked) {
    actions.innerHTML = "";
    body.innerHTML = `<div class="vmsg"><div class="vlock" aria-hidden="true">🔒</div><h1>Private report</h1>
      <p>This report is protected. Enter the 6-digit access code Harmony Horticulture gave you.</p>
      <form class="vcode" id="vCodeForm"><input id="vCode" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]*" maxlength="6" aria-label="Access code" ${locked ? "disabled" : ""}><button type="submit" ${locked ? "disabled" : ""}>Open report</button></form>
      <p class="error-text" id="vErr" role="alert">${R.esc(msg || "")}</p>
      <p class="small muted">Don't have the code? Reply to the email or text we sent you and we'll help.</p></div>`;
    const input = document.getElementById("vCode");
    if (!locked) input.focus();
    document.getElementById("vCodeForm").onsubmit = async (e) => {
      e.preventDefault();
      const c = input.value.replace(/\D/g, "");
      if (c.length !== 6) { document.getElementById("vErr").textContent = "The code has 6 digits."; return; }
      e.submitter && (e.submitter.disabled = true);
      try { await openLive(c); } catch (err) { console.error(err); notFound(); }
    };
  }

  (async () => {
    try {
      if (params.get("demo") && S.mode === "demo") {
        // Demo mode: the report lives in this browser
        const r = S.demoSharedReport(token, part);
        if (!r) return notFound();
        const urls = {};
        for (const ph of R.allPhotos(r)) urls[ph.id] = await S.photoUrl(ph);
        show(r, (p) => urls[p.id] || "", null, async () => X.buildPdf(r, await X.loadPhotos(r, S.photoUrl)));
        return;
      }
      if (S.mode !== "live") return notFound();
      await openLive();
    } catch (e) {
      console.error(e);
      notFound();
    }
  })();
})();
