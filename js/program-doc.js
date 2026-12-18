// =====================================================================
// The client's Annual Program Overview as a branded Word file: last
// year's spend by category (through us and other vendors), next year's
// budget with the reason for each change, and the program check-in.
// Same look as our SOPs and reports: logo, Montserrat, all-caps titles,
// Earth Brown table headers and the four brand colors.
// Needs vendor/docx.umd.js loaded first.
// =====================================================================
(function () {
  const BROWN = "5F351B", PINK = "F065A5", GREEN = "009344", LEAF = "8AC641", TEXT = "1A1A1A", GRAY = "595959", PANEL = "F2F2F2", WHITE = "FFFFFF";
  const LOGO = { path: "assets/logo.png", w: 844, h: 620 };
  const money0 = (n) => "$" + Math.round(n || 0).toLocaleString("en-US");
  const bytes = async (path) => { const r = await fetch(path); if (!r.ok) throw new Error(path); return new Uint8Array(await r.arrayBuffer()); };

  async function annual(o) {
    const d = window.docx;
    const FONT = "Montserrat", LIGHT = "Montserrat Light";
    const PAGE_W = 12240, PAGE_H = 15840, SIDE = 1080, W = PAGE_W - 2 * SIDE;
    const gap = { style: d.BorderStyle.SINGLE, size: 12, color: WHITE };
    const borders = { top: gap, bottom: gap, left: gap, right: gap, insideHorizontal: gap, insideVertical: gap };
    const shade = (f) => ({ fill: f, type: d.ShadingType.CLEAR, color: "auto" });
    const t = (text, x = {}) => new d.TextRun({ text: String(text), ...x });
    const P = (text, x = {}) => new d.Paragraph({ style: "HHBody", ...x, children: [t(text, x.run || {})] });
    const H1 = (text) => new d.Paragraph({ heading: d.HeadingLevel.HEADING_1, children: [t(text)] });
    const cell = (text, w, x = {}) => new d.TableCell({
      width: { size: w, type: d.WidthType.DXA }, shading: shade(x.fill || PANEL), margins: { top: 80, bottom: 80, left: 120, right: 120 }, verticalAlign: d.VerticalAlign.CENTER,
      children: [new d.Paragraph({ style: "HHBody", spacing: { after: 0, line: 252 }, alignment: x.right ? d.AlignmentType.RIGHT : d.AlignmentType.LEFT, children: [t(text, { bold: !!x.bold, color: x.white ? WHITE : TEXT, size: 18 })] })],
    });
    function table(head, rows, fr, right, total) {
      const ws = fr.map((x) => Math.round(x * W));
      const out = [new d.TableRow({ tableHeader: true, cantSplit: true, children: head.map((h, i) => cell(h, ws[i], { fill: BROWN, white: true, bold: true, right: right.includes(i) })) })];
      rows.forEach((r) => out.push(new d.TableRow({ cantSplit: true, children: r.map((v, i) => cell(v, ws[i], { right: right.includes(i) })) })));
      if (total) out.push(new d.TableRow({ cantSplit: true, children: total.map((v, i) => cell(v, ws[i], { fill: "E3F4EA", bold: true, right: right.includes(i) })) }));
      return new d.Table({ width: { size: W, type: d.WidthType.DXA }, columnWidths: ws, layout: d.TableLayoutType.FIXED, borders, rows: out });
    }
    const spacer = () => new d.Paragraph({ style: "HHBody", spacing: { after: 160 }, children: [] });
    const { client, py, budget, actual, outside, rv, cats, changeOf, CHANGE } = o;
    const ci = (rv.data && rv.data.checkin) || {};
    const next = (rv.data && rv.data.next) || {};
    const sum = (f) => cats.reduce((s, k) => s + f(k), 0);

    const children = [];
    try {
      const logo = await bytes(LOGO.path);
      children.push(new d.Paragraph({ spacing: { after: 160 }, children: [new d.ImageRun({ data: logo, type: "png", transformation: { width: 124, height: Math.round(124 * LOGO.h / LOGO.w) }, altText: { title: "Harmony Horticulture", description: "Harmony Horticulture logo", name: "logo" } })] }));
    } catch (e) { /* no logo */ }
    children.push(new d.Paragraph({ heading: d.HeadingLevel.TITLE, children: [t("Annual Program Overview")] }));
    children.push(new d.Paragraph({ style: "HHSubtitle", children: [t(`${client} · ${py.next}`)] }));
    children.push(P(ci.note || `Thank you for another year of caring for your landscape with us. Each March we look back at the year together: what we did, what it cost compared with the budget, and what we recommend for the year ahead so your landscape stays healthy, resilient and protected. Here is your overview for ${py.next}.`));

    children.push(H1("Last year at a glance"));
    children.push(P(`${py.label}. "Through Harmony" is our time, materials and the vendor work we arranged and billed. "Other vendors" is what you paid other companies directly.`, { run: { color: GRAY, size: 18 } }));
    children.push(table(["Service", "Budget", "Through Harmony", "Other vendors", "Total"],
      cats.filter((k) => budget[k].amount || actual[k].amount || outside[k]).map((k) => [k, money0(budget[k].amount), money0(actual[k].amount), outside[k] ? money0(outside[k]) : "", money0(actual[k].amount + outside[k])]),
      [0.32, 0.17, 0.19, 0.16, 0.16], [1, 2, 3, 4],
      ["Total", money0(sum((k) => budget[k].amount)), money0(sum((k) => actual[k].amount)), money0(sum((k) => outside[k])), money0(sum((k) => actual[k].amount + outside[k]))]));
    const over = cats.filter((k) => budget[k].amount && actual[k].amount > budget[k].amount * 1.05);
    if (over.length) children.push(P(`Over budget: ${over.join(", ")}. The reasons and what we recommend are below.`, { spacing: { before: 120 } }));
    (rv.data.outside || []).filter((l) => l.vendor && l.amount).length && children.push(P(`Other vendors included: ${(rv.data.outside || []).filter((l) => l.vendor && l.amount).map((l) => `${l.vendor} (${l.category}, ${money0(l.amount)})`).join("; ")}.`, { run: { size: 18, color: GRAY }, spacing: { before: 80 } }));

    children.push(H1("Your budget for the year ahead"));
    children.push(P(`${py.next}, by service. Materials are billed on top, at cost plus our standard markup.`, { run: { color: GRAY, size: 18 } }));
    const rows = cats.map((k) => {
      const n = next[k] || {};
      const amt = n.amount != null && n.amount !== "" ? Number(n.amount) : 0;
      const ch = n.change || changeOf({ amount: amt, change: "" }, budget[k].amount);
      return [k, money0(budget[k].amount), money0(amt), CHANGE[ch] || "", n.reason || ""];
    }).filter((r) => r[1] !== "$0" || r[2] !== "$0");
    children.push(table(["Service", "This year", "Next year", "Change", "Why"], rows, [0.24, 0.13, 0.13, 0.14, 0.36], [1, 2],
      ["Total", money0(sum((k) => budget[k].amount)), money0(cats.reduce((s, k) => s + Number((next[k] || {}).amount || 0), 0)), "", ""]));

    if (ci.working || ci.pricing || ci.recommend) {
      children.push(H1("Program check-in"));
      const block = (label, text) => { if (!text) return; children.push(new d.Paragraph({ style: "HHSub", children: [t(label)] })); String(text).split(/\n+/).forEach((l) => children.push(P(l))); };
      block("What's working:", ci.working);
      block("Pricing:", ci.pricing);
      block("What we recommend:", ci.recommend);
    }
    children.push(spacer());
    children.push(P("Questions, or want more or less time in any area? Reply to this email or call us, and we'll adjust the program together.", { run: { color: GREEN, bold: true } }));

    const footer = new d.Footer({ children: [new d.Paragraph({ alignment: d.AlignmentType.CENTER, children: [
      t("Harmony Horticulture", { allCaps: true, size: 14, color: GRAY }), t("   |   Science-backed plant care and landscape stewardship   |   ", { size: 14, color: GRAY }),
      new d.TextRun({ children: ["Page ", d.PageNumber.CURRENT, " of ", d.PageNumber.TOTAL_PAGES], size: 14, color: GRAY })] })] });
    let fonts = [];
    try { fonts = [{ name: FONT, data: await bytes("fonts/Montserrat_400Regular.ttf") }, { name: LIGHT, data: await bytes("fonts/Montserrat_300Light.ttf") }]; } catch (e) { fonts = []; }
    const rule = { bottom: { style: d.BorderStyle.SINGLE, size: 10, color: LEAF, space: 6 } };
    const file = new d.Document({
      creator: "Harmony Horticulture", title: `${client} - Annual Program Overview - ${py.next}`, fonts, features: { updateFields: false },
      styles: {
        default: {
          document: { run: { font: FONT, size: 20, color: TEXT }, paragraph: { spacing: { after: 100, line: 276, lineRule: d.LineRuleType.AUTO } } },
          title: { run: { font: LIGHT, size: 44, allCaps: true, color: BROWN, bold: false }, paragraph: { spacing: { before: 120, after: 40 } } },
          heading1: { run: { font: LIGHT, size: 28, allCaps: true, color: BROWN, bold: false }, paragraph: { spacing: { before: 320, after: 120 }, keepNext: true, keepLines: true } },
        },
        paragraphStyles: [
          { id: "HHBody", name: "HH Body", basedOn: "Normal", next: "HHBody", quickFormat: true, run: { font: FONT, size: 20, color: TEXT }, paragraph: { spacing: { after: 100, line: 276, lineRule: d.LineRuleType.AUTO } } },
          { id: "HHSubtitle", name: "HH Subtitle", basedOn: "Normal", next: "HHBody", quickFormat: true, run: { font: FONT, size: 18, allCaps: true, color: PINK }, paragraph: { spacing: { after: 240 }, border: rule } },
          { id: "HHSub", name: "HH Subheading", basedOn: "Normal", next: "HHBody", quickFormat: true, run: { font: FONT, size: 20, bold: true, color: BROWN }, paragraph: { spacing: { before: 160, after: 60 }, keepNext: true } },
        ],
      },
      sections: [{ properties: { page: { size: { width: PAGE_W, height: PAGE_H }, margin: { top: 1008, bottom: 1008, left: SIDE, right: SIDE, footer: 480 } } }, footers: { default: footer }, children }],
    });
    return d.Packer.toBlob(file);
  }

  window.ProgramDoc = { annual };
})();
