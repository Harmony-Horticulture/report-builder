// =====================================================================
// Proposal emails: the "Next Steps for Your Landscaping and Plant
// Assessment" email we send homeowners, filled in from a short note.
// The wording and bolding match the email we've been sending; only the
// name, service, fees, consultant and estimate change.
//   HHProposal.parse(note, people)  -> fields from "Alexandro; Inspect 2 large
//                                      pine trees; Robbie; $350/ site visit; $150 per hour"
//   HHProposal.build(fields)        -> { subject, html, text }
// Used by the To-do list (todos.html): Draft a proposal email.
// =====================================================================
(function () {
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const INTAKE = "https://docs.google.com/forms/d/e/1FAIpQLSf2v8wIuM0btq4n0lreS6Ci7MeHyz0VLcCVT_MdQsTXGbnh8Q/viewform?usp=share_link&ouid=105702265910595883377";
  const SUBJECT = "Next Steps for Your Landscaping and Plant Assessment";
  const DEFAULTS = {
    to: "", first: "",
    service: "a basic diagnostic assessment",
    serviceRest: " (plant diagnosis and health), followed by a written diagnosis and recommendations for a solution or next steps to return your plants, if possible, to a healthy state.",
    siteFee: 375, siteMinutes: 90, rate: 150, consultant: "Robbie Stephens",
    newRate: 165, newRateDate: "January 1, 2027",
    estimate: "$700-800", estimateBasis: "(1.5 hr site + 1- hour report to plan the move)",
  };
  const money = (n) => "$" + Number(n || 0).toLocaleString("en-US");

  // "Alexandro; Inspect 2 large pine trees with brown patches; Robbie; $350/ site visit; $150 per hour (increase in 2027)"
  function parse(note, people) {
    const f = { ...DEFAULTS };
    const parts = String(note || "").replace(/^\s*new proposal needed:\s*/i, "").split(/;|\n/).map((s) => s.trim()).filter(Boolean);
    const rest = [];
    for (const p of parts) {
      const dollars = p.match(/\$\s*([\d,]+)/);
      const email = p.match(/[^\s@]+@[^\s@]+\.[^\s@]+/);
      const person = (people || []).find((x) => { const fn = String(x.full_name || "").split(" ")[0].toLowerCase(); return fn && new RegExp("^" + fn + "\\b", "i").test(p); });
      if (email) f.to = email[0];
      else if (dollars && /site|visit|minimum/i.test(p)) { f.siteFee = Number(dollars[1].replace(/,/g, "")); const mins = p.match(/(\d+)\s*min/i); if (mins) f.siteMinutes = Number(mins[1]); }
      else if (dollars && /hour|hr/i.test(p)) {
        f.rate = Number(dollars[1].replace(/,/g, ""));
        const yr = p.match(/(20\d\d)/); if (yr) f.newRateDate = "January 1, " + yr[1];
      }
      else if (dollars && /estimate|invest|total/i.test(p)) f.estimate = p.replace(/^.*?(\$)/, "$");
      else if (person && p.split(/\s+/).length <= 3) f.consultant = person.full_name;
      else rest.push(p);
    }
    if (rest.length) f.first = rest.shift().split(/\s+/)[0];
    if (rest.length) {
      let s = rest.join("; ");
      s = s.replace(/^inspect(ion of)?\s+/i, "an inspection of ").replace(/^assess(ment of)?\s+/i, "an assessment of ");
      if (!/^(a|an|the)\s/i.test(s)) s = (/^[aeiou]/i.test(s) ? "an " : "a ") + s.charAt(0).toLowerCase() + s.slice(1);
      f.service = s;
    }
    // A rough estimate: the site visit plus about an hour of reporting
    if (f.estimate === DEFAULTS.estimate && (f.siteFee !== DEFAULTS.siteFee || f.rate !== DEFAULTS.rate)) {
      const low = f.siteFee + f.rate; const high = low + 100;
      f.estimate = `${money(low)}-${Number(high).toLocaleString("en-US")}`;
      f.estimateBasis = `(${f.siteMinutes / 60} hr site + 1- hour report)`;
    }
    return f;
  }

  // The email, as Gmail shows it (same fonts, bolding and spacing)
  function build(v) {
    v = { ...DEFAULTS, ...v };
    const P = (inner, extra = "") => `<p dir="ltr" style="line-height:1.656;margin-top:0pt;margin-bottom:0pt;${extra}">${inner}</p>`;
    const n = (t, c = "0,0,0") => `<span style="font-family:Arial,sans-serif;color:rgb(${c});white-space:pre-wrap">${esc(t)}</span>`;
    const b = (t, c = "0,0,0") => `<span style="font-family:Arial,sans-serif;color:rgb(${c});font-weight:700;white-space:pre-wrap">${esc(t)}</span>`;
    const g = "33,33,33";
    const br = P("<br>");
    const consultantLine = `site visit minimum fee is ${money(v.siteFee)} (${v.siteMinutes} mins). After the first ${v.siteMinutes} minutes, the hourly rate is ${money(v.rate)}. ${v.consultant} will be your consultant.`;
    const rateNote = v.newRate && v.newRateDate ? `*Please note that the hourly rate will be increased to ${money(v.newRate)} on ${v.newRateDate}. ` : "";
    const li = (inner) => `<li dir="ltr" style="list-style-type:disc;font-family:Arial,sans-serif;color:rgb(${g});margin-left:11pt"><p dir="ltr" style="line-height:1.38;margin-top:0pt;margin-bottom:0pt"><span style="white-space:pre-wrap">${inner}</span></p></li>`;
    const html = `<div dir="ltr">
${P(n(`${v.first || "Hi"},`))}${br}
${P(n("Thank you for your interest in a landscaping and plant assessment.  Below is more information about our services."))}${br}
${P(n("Attached are our ", g) + b("fee schedule") + n(" and ", g) + b("services menu") + n(". The link to the intake form is also at the bottom of this email. If you don’t know the answer, move on to the next question.  It helps us gather key property details for diagnosis and reduces on-site consultation time.", g))}${br}
${P(n("Your service: ", g) + b(v.service) + n(v.serviceRest + "  ", g))}
${P(n("Reporting time generally mirrors the time spent on-site. "), "padding:10pt 0pt")}
${P(n("For your area, the ") + b(consultantLine))}
${rateNote ? P(b(rateNote, g)) : ""}${br}
${P(b(`We estimate your investment for your plant assessment to be ${v.estimate} (if you would like a written recap of our findings). ${v.estimateBasis}.`.replace(/\)\.\.$/, ").").replace(/\.\.$/, "."), g), "padding:0pt 0pt 10pt")}
${P(n("We will also provide vendor referrals for any treatment services you may need.  All our vendors undergo extensive vetting, and we ensure you receive good customer service and appropriate treatment. You can choose to have us manage the treatment (fees go through us) or request the service and work with them directly. "))}
${P(n("If you would like an agronomic program, we can provide a quote once we have the plant species count.  We can create the agronomic program annually or monthly.  We can provide both pricing options upon request. ", g), "padding:11pt 0pt")}
${P(n("We can also provide you with an annual irrigation schedule.  The time estimate is 0.5 hours per irrigation zone, with a 1-hour minimum.", g), "padding:0pt 0pt 11pt")}
<p dir="ltr" style="line-height:1.656;margin-top:0pt;margin-bottom:11pt">${b("Pathology, soil, and water samples ", g)}${n("vary depending on the requested test and the number of samples collected.  Here are a few common costs to provide you with estimates:", g)}</p>
<ul style="margin-top:0px;margin-bottom:0px">${li("Soil and water nutrition $80-100")}${li(`Plant pathology $<i>160-250, plus overnight shipping charges</i> <i>$25-100, depending on weight)</i>`)}${li("Soil Texture $45")}</ul>
<p dir="ltr" style="line-height:1.656;margin-top:10pt;margin-bottom:0pt">${n("To get started, please complete the ", g)}${b("Client Intake Form")}${n(" linked below.  ", g)}${b(v.consultant)}${n(", one of our seasoned consultants, will contact you to schedule the consultation.", g)}</p>
${P(n("👉", g) + n(" ") + b("[") + `<a href="${esc(INTAKE)}" style="text-decoration:none"><span style="font-family:Arial,sans-serif;color:rgb(0,120,212);font-weight:700;text-decoration:underline;white-space:pre-wrap">Client Intake Form – Click to Complete</span></a>` + b("]"), "padding:0pt 0pt 10pt")}
${P(n("We look forward to working with you and solving your plant health challenges."))}
</div>`;
    const text = [
      `${v.first || "Hi"},`, "",
      "Thank you for your interest in a landscaping and plant assessment.  Below is more information about our services.", "",
      "Attached are our fee schedule and services menu. The link to the intake form is also at the bottom of this email. If you don’t know the answer, move on to the next question.  It helps us gather key property details for diagnosis and reduces on-site consultation time.", "",
      `Your service: ${v.service}${v.serviceRest}`, "Reporting time generally mirrors the time spent on-site.",
      `For your area, the ${consultantLine}`, rateNote.trim(), "",
      `We estimate your investment for your plant assessment to be ${v.estimate} (if you would like a written recap of our findings). ${v.estimateBasis}.`,
      "We will also provide vendor referrals for any treatment services you may need.  All our vendors undergo extensive vetting, and we ensure you receive good customer service and appropriate treatment. You can choose to have us manage the treatment (fees go through us) or request the service and work with them directly.",
      "If you would like an agronomic program, we can provide a quote once we have the plant species count.  We can create the agronomic program annually or monthly.  We can provide both pricing options upon request.",
      "We can also provide you with an annual irrigation schedule.  The time estimate is 0.5 hours per irrigation zone, with a 1-hour minimum.",
      "Pathology, soil, and water samples vary depending on the requested test and the number of samples collected.  Here are a few common costs to provide you with estimates:",
      "* Soil and water nutrition $80-100", "* Plant pathology $160-250, plus overnight shipping charges $25-100, depending on weight)", "* Soil Texture $45", "",
      `To get started, please complete the Client Intake Form linked below.  ${v.consultant}, one of our seasoned consultants, will contact you to schedule the consultation.`,
      `👉 [Client Intake Form – Click to Complete] ${INTAKE}`,
      "We look forward to working with you and solving your plant health challenges.",
    ].filter((x, i, a) => !(x === "" && a[i - 1] === "")).join("\n");
    return { subject: SUBJECT, html, text };
  }

  // Copy as rich text, so pasting into Gmail keeps the bolding and link
  async function copy(v) {
    const { html, text } = build(v);
    if (window.ClipboardItem && navigator.clipboard && navigator.clipboard.write) {
      await navigator.clipboard.write([new ClipboardItem({ "text/html": new Blob([html], { type: "text/html" }), "text/plain": new Blob([text], { type: "text/plain" }) })]);
      return;
    }
    const box = document.createElement("div");
    box.contentEditable = "true"; box.innerHTML = html; box.style.cssText = "position:fixed;left:-9999px;top:0";
    document.body.appendChild(box);
    const r = document.createRange(); r.selectNodeContents(box);
    const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
    document.execCommand("copy"); sel.removeAllRanges(); box.remove();
  }
  // A new Gmail message with the address and subject filled in (paste the body)
  const gmailUrl = (v) => `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(v.to || "")}&su=${encodeURIComponent(SUBJECT)}`;

  window.HHProposal = { DEFAULTS, SUBJECT, parse, build, copy, gmailUrl };
})();
