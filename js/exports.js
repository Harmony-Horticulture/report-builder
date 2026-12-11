// =====================================================================
// Branded Word (.docx) and PDF files (RC-21, RC-22, RC-23).
// Both are built in the browser from the same report data.
// photos is a Map: photo.id -> { dataUrl, w, h }
// =====================================================================
(function () {
  const R = window.Report;
  const BROWN = "5F351B", PINK = "F065A5", GREEN = "009344", LEAF = "8AC641";
  const TEXT = "1A1A1A", GRAY = "595959", PANEL = "F2F2F2";

  // --- shared loaders ---------------------------------------------------
  const cache = {};
  async function fetchAsDataUrl(url) {
    const blob = await (await fetch(url)).blob();
    return blobToDataUrl(blob);
  }
  function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(fr.result);
      fr.onerror = () => reject(fr.error);
      fr.readAsDataURL(blob);
    });
  }
  function dataUrlToBytes(dataUrl) {
    const b64 = dataUrl.split(",")[1];
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function imageSize(dataUrl) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
      img.onerror = () => resolve({ w: 4, h: 3 });
      img.src = dataUrl;
    });
  }
  async function logo() {
    if (!cache.logo) cache.logo = await fetchAsDataUrl("assets/logo.png");
    return cache.logo;
  }
  // Fit inside a box, never stretching (keeps the photo's proportions)
  function fit(w, h, maxW, maxH) {
    const s = Math.min(maxW / w, maxH / h, 1e9);
    return { w: w * s, h: h * s };
  }

  // Photos go into the Word file, PDF and shared copy at a size that still
  // prints sharp at report size (about 1200 px on the long side) but keeps
  // the files small enough to text and email (a 25-photo report is ~5 MB, not ~28 MB)
  const PHOTO_MAX = 1200, PHOTO_Q = 0.72;
  async function shrink(dataUrl, size) {
    const long = Math.max(size.w || 0, size.h || 0);
    // Drawn (SVG) pictures always become a JPEG: Word and PDF can't take SVG
    const svg = /^data:image\/svg/.test(dataUrl);
    if (!svg && long && long <= PHOTO_MAX && dataUrl.length < 400000) return { dataUrl, ...size };
    try {
      const img = await new Promise((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = reject; i.src = dataUrl; });
      const s = Math.min(1, PHOTO_MAX / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.round(img.naturalWidth * s), h = Math.round(img.naturalHeight * s);
      const c = document.createElement("canvas");
      c.width = w; c.height = h;
      const g = c.getContext("2d");
      g.fillStyle = "#FFFFFF"; g.fillRect(0, 0, w, h);
      g.drawImage(img, 0, 0, w, h);
      const out = c.toDataURL("image/jpeg", PHOTO_Q);
      return svg || out.length < dataUrl.length ? { dataUrl: out, w, h } : { dataUrl, ...size };
    } catch (e) { return { dataUrl, ...size }; }
  }

  // Collect every photo in the report as a data URL with its size
  async function loadPhotos(report, photoUrl) {
    const map = new Map();
    for (const sec of report.sections || []) {
      const c = (report.content || {})[sec.key];
      if (!c || !c.items) continue;
      for (const it of c.items) for (const ph of R.photosOf(it)) {
        if (map.has(ph.id)) continue;
        let dataUrl = ph.dataUrl;
        if (!dataUrl) {
          const url = await photoUrl(ph);
          if (!url) continue;
          dataUrl = await fetchAsDataUrl(url);
        }
        const size = ph.w && ph.h ? { w: ph.w, h: ph.h } : await imageSize(dataUrl);
        map.set(ph.id, await shrink(dataUrl, size));
      }
    }
    return map;
  }

  // The punch list overview map as an image (null if off, no pins or offline)
  // "- **Prune the olive** · Priority 1 · Approve: Krista · Due 1/15/27" for each item still waiting
  function awaitingLines(report) {
    const seen = new Set();
    return [...R.approvalItems(report).values()]
      .filter((it) => !it.owner_decision && String(it.text || it.note || "").trim() && !seen.has(R.approvalKey(it)) && seen.add(R.approvalKey(it)))
      .map((it) => `- **${String(it.text || it.note).split("\n")[0].replace(/\*\*/g, "").replace(/^\s*[-•*]\s+/, "").trim()}**` +
        [R.tierShort(it.tier), `Approve: ${it.approver || "Owner"}`, it.due ? `Due ${R.dueLabel(it)}` : "", it.carried ? `Waiting since ${R.shortDate(it.carried)}` : ""].filter(Boolean).map((x) => ` · ${x}`).join(""))
      .join("\n");
  }
  async function mapImage(items, saved, by) {
    if (saved) { const size = await imageSize(saved); return { dataUrl: saved, w: size.w, h: size.h }; }
    const m = R.overviewMap(items, undefined, undefined, by);
    if (!m) return null;
    try {
      const res = await fetch(m.url);
      if (!res.ok) return null;
      return { ...m, dataUrl: await blobToDataUrl(await res.blob()) };
    } catch (e) { return null; }
  }

  function headerRows(r) {
    return [
      ["Property", r.property || r.client_name],
      ["Community", r.community],
      ["Contact", r.contact_name],
      ["Approver", [...new Set([...R.approvalItems(r).values()].map((it) => it.approver || "Owner"))].join(", ")],
      ["Consultant", (r.consultant && r.consultant.name) || ""],
      ["Date", R.niceDate(r.report_date)],
      ["Time on site", R.visitInfo(r) && R.visitInfo(r).show ? R.visitInfo(r).text : ""],
      ["Items for", r.items_for || ""],
    ].filter(([, v]) => v && String(v).trim());
  }

  function visibleItems(sec, c) {
    return (c.items || []).filter((it) => it.photo || String(it.text || it.note || it.recommendation || "").trim());
  }

  // =====================================================================
  // Word: modeled on brand/samples/sample-fall-care-checklist.docx.
  // Everything is real Word text, tables and inline pictures, with named
  // styles (Title, Subtitle, Heading 1...), so it all stays editable.
  // =====================================================================
  async function fontBytes(file) {
    cache.fontBytes = cache.fontBytes || {};
    if (!cache.fontBytes[file]) cache.fontBytes[file] = new Uint8Array(await (await fetch("fonts/" + file)).arrayBuffer());
    return cache.fontBytes[file];
  }

  async function buildDocx(report, photos, opts = {}) {
    const d = window.docx;
    const FONT = "Montserrat", LIGHT = "Montserrat Light";
    const PAGE_W = 12240, PAGE_H = 15840, SIDE = 1224, CONTENT_W = PAGE_W - 2 * SIDE; // twips (1/1440 in)
    const PX = 15; // twips per picture pixel
    const none = { style: d.BorderStyle.NONE, size: 0, color: "FFFFFF" };
    const noBorders = { top: none, bottom: none, left: none, right: none, insideHorizontal: none, insideVertical: none };
    const gap = { style: d.BorderStyle.SINGLE, size: 12, color: "FFFFFF" };
    const gapBorders = { top: gap, bottom: gap, left: gap, right: gap, insideHorizontal: gap, insideVertical: gap };
    const rule = (color = LEAF, size = 8) => ({ bottom: { style: d.BorderStyle.SINGLE, size, color, space: 4 } });
    const shade = (fill) => ({ fill, type: d.ShadingType.CLEAR, color: "auto" });
    const cellPad = { top: 100, bottom: 100, left: 160, right: 160 };
    const property = String(report.property || report.client_name || "");
    const cons = report.consultant || {};
    const isPhotoReport = (report.sections || []).some((s) => s.kind === "photos");
    const isPunch = (report.sections || []).some((s) => s.kind === "punchlist");

    const t = (text, o = {}) => new d.TextRun({ text, ...o });
    const runs = (rr, o = {}) => rr.map((r) => t(r.text, { bold: r.bold || o.bold, color: o.color }));
    function rich(text, o = {}) {
      return R.parseRich(text).map((b) =>
        b.type === "li"
          ? new d.Paragraph({ style: "HHBody", numbering: { reference: "hh-bullets", level: 0 }, spacing: { after: 60 }, children: runs(b.runs, o) })
          : new d.Paragraph({ style: "HHBody", children: runs(b.runs, o) })
      );
    }
    const label = (text, o = {}) => new d.Paragraph({ style: "HHLabel", keepNext: true, ...o, children: [t(text)] });
    const kicker = (text) => new d.Paragraph({ style: "HHKicker", keepNext: true, children: [t(text)] });
    function picture(p, maxW, maxH, alt) {
      const s = fit(p.w, p.h, maxW, maxH);
      return new d.Paragraph({
        spacing: { after: 0 },
        children: [new d.ImageRun({
          type: /^data:image\/png/.test(p.dataUrl) ? "png" : "jpg",
          data: dataUrlToBytes(p.dataUrl),
          transformation: { width: Math.round(s.w), height: Math.round(s.h) },
          altText: { title: alt, description: alt, name: alt },
        })],
      });
    }
    // The other photos of an item, small and side by side under the first
    function pictureRow(list, maxW, maxH, alt) {
      const each = Math.floor((maxW - 8 * (Math.min(list.length, 3) - 1)) / Math.min(list.length, 3));
      const runs = [];
      list.forEach((p, i) => {
        const sz = fit(p.w, p.h, each, maxH);
        if (i) runs.push(t(i % 3 === 0 ? "" : " "));
        if (i && i % 3 === 0) runs.push(new d.TextRun({ break: 1 }));
        runs.push(new d.ImageRun({ type: /^data:image\/png/.test(p.dataUrl) ? "png" : "jpg", data: dataUrlToBytes(p.dataUrl),
          transformation: { width: Math.round(sz.w), height: Math.round(sz.h) }, altText: { title: alt, description: alt, name: alt } }));
      });
      return new d.Paragraph({ spacing: { before: 60, after: 0 }, children: runs });
    }
    // Brown label cell + light gray body cell, like the "Peace of Mind" box in the sample
    function labelBox(rows, labelW = 2300) {
      return new d.Table({
        width: { size: CONTENT_W, type: d.WidthType.DXA }, columnWidths: [labelW, CONTENT_W - labelW],
        layout: d.TableLayoutType.FIXED, borders: gapBorders,
        rows: rows.map(([k, body]) => new d.TableRow({ cantSplit: true, children: [
          new d.TableCell({ width: { size: labelW, type: d.WidthType.DXA }, shading: shade(BROWN), margins: cellPad, verticalAlign: d.VerticalAlign.CENTER,
            children: [new d.Paragraph({ style: "HHBody", spacing: { after: 0 }, children: [t(k, { bold: true, color: "FFFFFF" })] })] }),
          new d.TableCell({ width: { size: CONTENT_W - labelW, type: d.WidthType.DXA }, shading: shade(PANEL), margins: cellPad, verticalAlign: d.VerticalAlign.CENTER,
            children: Array.isArray(body) ? body : [new d.Paragraph({ style: "HHBody", spacing: { after: 0 }, children: [t(String(body))] })] }),
        ] })),
      });
    }
    const spacer = (after = 120) => new d.Paragraph({ spacing: { before: 0, after }, children: [] });

    const children = [];
    const logoUrl = await logo();

    // Top band: logo left, report label right (as in the sample)
    const LOGO_COL = 3400;
    children.push(new d.Table({
      width: { size: CONTENT_W, type: d.WidthType.DXA }, columnWidths: [LOGO_COL, CONTENT_W - LOGO_COL],
      layout: d.TableLayoutType.FIXED, borders: noBorders,
      rows: [new d.TableRow({ children: [
        new d.TableCell({ width: { size: LOGO_COL, type: d.WidthType.DXA }, margins: { top: 0, bottom: 0, left: 0, right: 0 },
          children: [new d.Paragraph({ children: [new d.ImageRun({ type: "png", data: dataUrlToBytes(logoUrl), transformation: { width: 140, height: Math.round(140 * 620 / 844) }, altText: { title: "Harmony Horticulture", description: "Harmony Horticulture logo", name: "Logo" } })] })] }),
        new d.TableCell({ width: { size: CONTENT_W - LOGO_COL, type: d.WidthType.DXA }, margins: { top: 0, bottom: 0, left: 0, right: 0 },
          children: [new d.Paragraph({ alignment: d.AlignmentType.RIGHT, children: [t(`Client Report  |  ${R.niceDate(report.report_date)}`, { allCaps: true, size: 18, color: GRAY })] })] }),
      ] })],
    }));

    // Title, subtitle and a short welcome in the Harmony voice (editable)
    children.push(new d.Paragraph({ heading: d.HeadingLevel.TITLE, children: [t(report.type_name)] }));
    children.push(new d.Paragraph({ style: "HHSubtitle", children: [t(property)] }));
    const greet = String(report.contact_name || "").trim();
    const when = R.niceDate(report.report_date);
    children.push(new d.Paragraph({ style: "HHBody", spacing: { after: 200 }, children: [t(
      report.items_for
        ? `Prepared for ${report.items_for}. These are the items from our visit to ${property} on ${when} that are assigned to you.`
        : isPunch
        ? `${greet ? `Prepared for ${greet}. ` : ""}Thank you for trusting us with the care of ${property}. Below is the punch list from our inspections, with the priority, who it is assigned to and where each item stands as of ${when}.`
        : isPhotoReport
        ? `${greet ? `Prepared for ${greet}. ` : ""}Thank you for trusting us with the care of ${property}. Below are the photos and notes from our visit on ${when}, so you can see exactly what we saw and what comes next.`
        : `${greet ? `Prepared for ${greet}. ` : ""}Thank you for trusting us with the care of ${property}. This report summarizes what we observed on our visit on ${when}, with our recommendations and priorities so you know exactly what to tackle first.`
    )] }));

    const hr = headerRows(report).map(([k, v]) => [k === "Date" ? "Visit date" : k, v]);
    if (hr.length) children.push(labelBox(hr, 2300));

    for (const sec of report.sections || []) {
      const c = (report.content || {})[sec.key];
      if (!R.sectionHasContent(sec, c)) continue;
      children.push(new d.Paragraph({ heading: d.HeadingLevel.HEADING_1, children: [t(sec.title)] }));

      if (sec.kind === "notes") children.push(...rich(c.text));

      if (sec.kind === "observations" || sec.kind === "photos") {
        const photoCol = sec.kind === "photos" ? 4500 : 4300;
        const maxW = Math.floor((photoCol - 240) / PX), maxH = sec.kind === "photos" ? 300 : 280;
        const items = visibleItems(sec, c);
        items.forEach((it, n) => {
          const all = R.photosOf(it).map((x) => photos.get(x.id)).filter(Boolean);
          const p = all[0] || null, rest = all.slice(1);
          const name = sec.kind === "photos" ? `Photo ${n + 1}` : `Observation ${n + 1}`;
          const text = [kicker(name)];
          if (R.tierFull(it.tier)) text.push(new d.Paragraph({ style: "HHBody", spacing: { before: 0, after: 80 }, children: [t("Priority: ", { bold: true, color: BROWN }), t(R.tierFull(it.tier), { bold: true, color: PINK })] }));
          if (sec.kind === "observations") {
            if (String(it.text || "").trim()) text.push(label("Observation:"), ...rich(it.text));
            if (String(it.recommendation || "").trim()) text.push(label("Recommendation:", { spacing: { before: 120, after: 40 } }), ...rich(it.recommendation));
          } else if (String(it.note || "").trim()) text.push(...rich(it.note));
          if (String(it.assigned || "").trim()) text.push(new d.Paragraph({ style: "HHBody", spacing: { before: 120, after: 40 }, children: [t("Assigned to: ", { bold: true, color: BROWN }), t(it.assigned)] }));
          if (R.itemStatusLine(it)) text.push(new d.Paragraph({ style: "HHBody", spacing: { before: 60, after: 40 }, children: [t(R.itemStatusLine(it), { bold: it.status === "done", color: it.status === "done" ? GREEN : BROWN })] }));
          const last = n === items.length - 1;
          const rowBorder = last ? none : { style: d.BorderStyle.SINGLE, size: 4, color: "E2E2E2" };
          const cells = p
            ? [
                new d.TableCell({ width: { size: photoCol, type: d.WidthType.DXA }, margins: { top: 160, bottom: 200, left: 0, right: 240 }, borders: { bottom: rowBorder, top: none, left: none, right: none },
                  children: [picture(p, maxW, rest.length ? Math.round(maxH * 0.75) : maxH, `${name}, ${property}`), ...(rest.length ? [pictureRow(rest, maxW, 90, `${name}, ${property}`)] : [])] }),
                new d.TableCell({ width: { size: CONTENT_W - photoCol, type: d.WidthType.DXA }, margins: { top: 160, bottom: 200, left: 0, right: 0 }, borders: { bottom: rowBorder, top: none, left: none, right: none },
                  children: text }),
              ]
            : [new d.TableCell({ columnSpan: 2, width: { size: CONTENT_W, type: d.WidthType.DXA }, margins: { top: 160, bottom: 200, left: 0, right: 0 }, borders: { bottom: rowBorder, top: none, left: none, right: none }, children: text })];
          children.push(new d.Table({
            width: { size: CONTENT_W, type: d.WidthType.DXA }, columnWidths: [photoCol, CONTENT_W - photoCol],
            layout: d.TableLayoutType.FIXED, borders: noBorders,
            rows: [new d.TableRow({ cantSplit: true, children: cells })],
          }));
        });
      }

      if (sec.kind === "punchlist") {
        // Compact table per inspection date: photo, task (with notes), priority, assigned to, status
        // Executive Summary (compact): one list per person, no photo or assigned column
        const compact = !!sec.compact;
        const by = sec.by || (report.content || {})._punchSort;
        const COLS = compact ? [CONTENT_W - 1150 - 1050 - 1100, 1150, 1050, 1100] : [1600, CONTENT_W - 1600 - 1150 - 1250 - 1050 - 1100, 1150, 1250, 1050, 1100];
        const pad = { top: 70, bottom: 70, left: 90, right: 90 };
        const small = (text, o = {}) => new d.Paragraph({ style: "HHBody", spacing: { after: 0 }, children: [t(text, { size: 17, ...o })] });
        const cell = (i, children, o = {}) => new d.TableCell({ width: { size: COLS[i], type: d.WidthType.DXA }, shading: shade(PANEL), margins: pad, children, ...o });
        const smallRich = (text, o = {}) => R.parseRich(text).map((b) => new d.Paragraph({ style: "HHBody", spacing: { after: 30 },
          ...(b.type === "li" ? { numbering: { reference: "hh-bullets", level: 0 } } : {}), children: b.runs.map((r) => t(r.text, { bold: r.bold || o.bold, size: o.size || 17, color: o.color })) }));
        const maxW = Math.floor((COLS[0] - 180) / PX), maxH = 90;
        children.push(new d.Paragraph({ style: "HHBody", children: [t(R.punchCounts(c.items), { size: 17, color: GRAY })] }));
        const map = compact ? null : await mapImage(c.items, c.mapImage, by);
        if (map) {
          children.push(new d.Paragraph({ keepNext: true, spacing: { after: 40 }, children: [new d.ImageRun({ type: /^data:image\/png/.test(map.dataUrl) ? "png" : "jpg", data: dataUrlToBytes(map.dataUrl),
            transformation: { width: Math.round(CONTENT_W / PX), height: Math.round((CONTENT_W / PX) * map.h / map.w) },
            altText: { title: "Property map", description: "Map of the property with numbered pins for the punch list items", name: "Map" } })] }));
          children.push(new d.Paragraph({ style: "HHBody", spacing: { after: 160 }, children: [
            t("Pin numbers match the item numbers below. ", { size: 15, color: GRAY }),
            t("● ", { size: 15, color: "E8644A" }), t("Open   ", { size: 15, color: GRAY }),
            t("● ", { size: 15, color: "F3A33A" }), t("In progress   ", { size: 15, color: GRAY }),
            t("● ", { size: 15, color: GREEN }), t("Complete", { size: 15, color: GRAY })] }));
        }
        const nums = R.numberPunch(c.items, by);
        let run = 0;
        for (const g of R.groupPunch(c.items, by)) {
          children.push(kicker(g.title));
          const head = new d.TableRow({ tableHeader: true, cantSplit: true, children: (compact ? ["Item", "Priority", "Due", "Status"] : ["Photo", "Item", "Priority", "Assigned", "Due", "Status"]).map((h, i) =>
            new d.TableCell({ width: { size: COLS[i], type: d.WidthType.DXA }, shading: shade(BROWN), margins: pad,
              children: [small(h, { bold: true, color: "FFFFFF" })] })) });
          const rows = [head];
          g.items.forEach((it) => {
            const p = it.photo ? photos.get(it.photo.id) : null;
            const body = [];
            run += 1;
            body.push(new d.Paragraph({ style: "HHBody", spacing: { after: 20 }, children: [t(`#${compact ? run : nums.get(it.id)}`, { size: 15, bold: true, color: PINK })] }));
            if (String(it.text || "").trim()) body.push(...smallRich(it.text, { size: 18, bold: true }));
            if (String(it.note || "").trim() && !compact) body.push(...smallRich(it.note, { color: GRAY }));
            const tags = R.punchTags(it);
            if (it.month && it.status !== "done") tags.unshift(`Planned for ${R.monthLabel(it.month)}`);
            const morePics = R.photosOf(it).length - (compact ? 0 : 1);
            if (morePics > 0) tags.push(compact ? (morePics === 1 ? "Photo in the online report" : `${morePics} photos in the online report`) : `+${morePics} more photo${morePics === 1 ? "" : "s"} in the online report`);
            if (tags.length) body.push(small(tags.join("  ·  "), { size: 15, color: BROWN, italics: true }));
            if (R.mapUrl(it.loc)) body.push(new d.Paragraph({ style: "HHBody", spacing: { after: 0 }, children: [new d.ExternalHyperlink({ link: R.mapUrl(it.loc),
              children: [t("View on map", { size: 15, color: GREEN, underline: {} })] })] }));
            if (!body.length) body.push(small(""));
            const st = it.status || "open";
            const stColor = { bold: st !== "open", color: st === "done" ? GREEN : st === "progress" ? "B26B00" : TEXT };
            if (compact) {
              rows.push(new d.TableRow({ cantSplit: true, children: [
                cell(0, body),
                cell(1, [small(R.tierShort(it.tier))]),
                cell(2, [small(R.dueLabel(it), /overdue/.test(R.dueLabel(it)) ? { bold: true, color: PINK } : {})]),
                cell(3, [small(R.statusLabel(st), stColor)]),
              ] }));
              return;
            }
            rows.push(new d.TableRow({ cantSplit: true, children: [
              cell(0, [p ? picture(p, maxW, maxH, `Punch list item, ${property}`) : small("")]),
              cell(1, body),
              cell(2, [small(R.tierShort(it.tier))]),
              cell(3, [small(it.assigned || "")]),
              cell(4, [small(R.dueLabel(it), /overdue/.test(R.dueLabel(it)) ? { bold: true, color: PINK } : {})]),
              cell(5, [small(R.statusLabel(st), { bold: st !== "open", color: st === "done" ? GREEN : st === "progress" ? "B26B00" : TEXT })]),
            ] }));
          });
          children.push(new d.Table({ width: { size: CONTENT_W, type: d.WidthType.DXA }, columnWidths: COLS, layout: d.TableLayoutType.FIXED, borders: gapBorders, rows }));
        }
      }

      if (sec.kind === "priorities") {
        const TW = 2500;
        const head = new d.TableRow({ tableHeader: true, cantSplit: true, children: ["Priority", "What needs to happen"].map((h, i) =>
          new d.TableCell({ width: { size: i ? CONTENT_W - TW : TW, type: d.WidthType.DXA }, shading: shade(BROWN), margins: cellPad,
            children: [new d.Paragraph({ style: "HHBody", spacing: { after: 0 }, children: [t(h, { bold: true, color: "FFFFFF" })] })] })) });
        const rows = [head];
        for (const g of R.groupPriorities(c.items)) {
          g.items.forEach((it, i) => {
            const cells = [];
            if (i === 0) cells.push(new d.TableCell({ rowSpan: g.items.length, width: { size: TW, type: d.WidthType.DXA }, shading: shade(PANEL), margins: cellPad,
              children: [
                new d.Paragraph({ style: "HHBody", spacing: { after: 0 }, children: [t(g.label, { bold: true, color: BROWN })] }),
              ] }));
            const body = rich(it.text);
            cells.push(new d.TableCell({ width: { size: CONTENT_W - TW, type: d.WidthType.DXA }, shading: shade(PANEL), margins: { top: 100, bottom: 40, left: 160, right: 160 }, children: body }));
            rows.push(new d.TableRow({ cantSplit: true, children: cells }));
          });
        }
        children.push(new d.Table({ width: { size: CONTENT_W, type: d.WidthType.DXA }, columnWidths: [TW, CONTENT_W - TW], layout: d.TableLayoutType.FIXED, borders: gapBorders, rows }));
      }
    }

    // Items awaiting the owner's approval, as a list at the end
    const waitText = awaitingLines(report);
    if (waitText) {
      children.push(new d.Paragraph({ heading: d.HeadingLevel.HEADING_1, children: [t("Items awaiting approval")] }));
      children.push(...rich(waitText));
    }

    // Signature box (RC-04)
    const sig = R.signatureLines(cons);
    if (sig.length) {
      children.push(spacer(240));
      children.push(labelBox([["Prepared by", sig.map((l, i) => new d.Paragraph({ style: "HHBody", spacing: { after: i === sig.length - 1 ? 0 : 20 },
        children: [t(l, { bold: i === 0, color: i === 0 ? TEXT : GRAY })] }))]], 2300));
    }

    const footer = new d.Footer({ children: [new d.Paragraph({
      alignment: d.AlignmentType.CENTER,
      children: [
        t("Harmony Horticulture", { allCaps: true, size: 16, color: GRAY }),
        t("   |   Science-backed plant care and landscape stewardship   |   ", { size: 16, color: GRAY }),
        new d.TextRun({ children: ["Page ", d.PageNumber.CURRENT, " of ", d.PageNumber.TOTAL_PAGES], size: 16, color: GRAY }),
      ],
    })] });
    const laterHeader = new d.Header({ children: [new d.Paragraph({ alignment: d.AlignmentType.RIGHT,
      children: [t(`${property}  |  ${report.type_name}`, { allCaps: true, size: 16, color: GRAY })] })] });

    // Montserrat travels inside the file, so it looks right on computers without it
    let fonts = [];
    try { fonts = [{ name: FONT, data: await fontBytes("Montserrat_400Regular.ttf") }, { name: LIGHT, data: await fontBytes("Montserrat_300Light.ttf") }]; } catch (e) { fonts = []; }
    if (opts.embedFonts === false) fonts = [];

    const doc = new d.Document({
      creator: cons.name || "Harmony Horticulture",
      lastModifiedBy: cons.name || "Harmony Horticulture",
      title: `${report.type_name} - ${property}`,
      subject: `${report.type_name} for ${property}`,
      keywords: "Harmony Horticulture, property report",
      fonts,
      features: { updateFields: false },
      styles: {
        default: {
          document: { run: { font: FONT, size: 21, color: TEXT }, paragraph: { spacing: { after: 120, line: 276, lineRule: d.LineRuleType.AUTO } } },
          title: { run: { font: LIGHT, size: 48, allCaps: true, color: BROWN, bold: false }, paragraph: { spacing: { before: 280, after: 40 } } },
          heading1: { run: { font: LIGHT, size: 30, allCaps: true, color: BROWN, bold: false }, paragraph: { spacing: { before: 400, after: 160 }, keepNext: true, keepLines: true, border: rule(LEAF, 8) } },
        },
        paragraphStyles: [
          { id: "HHBody", name: "HH Body", basedOn: "Normal", next: "HHBody", quickFormat: true, run: { font: FONT, size: 21, color: TEXT }, paragraph: { spacing: { after: 120, line: 276, lineRule: d.LineRuleType.AUTO } } },
          { id: "HHSubtitle", name: "HH Subtitle", basedOn: "Normal", next: "HHBody", quickFormat: true, run: { font: FONT, size: 22, allCaps: true, color: PINK }, paragraph: { spacing: { after: 200 }, border: rule(LEAF, 8) } },
          { id: "HHLabel", name: "HH Label", basedOn: "Normal", next: "HHBody", quickFormat: true, run: { font: FONT, size: 22, bold: true, color: BROWN }, paragraph: { spacing: { before: 0, after: 40 }, keepNext: true } },
          { id: "HHKicker", name: "HH Item Number", basedOn: "Normal", next: "HHBody", quickFormat: true, run: { font: FONT, size: 16, bold: true, allCaps: true, color: PINK, characterSpacing: 20 }, paragraph: { spacing: { before: 0, after: 80 }, keepNext: true } },
        ],
      },
      numbering: { config: [{ reference: "hh-bullets", levels: [{ level: 0, format: d.LevelFormat.BULLET, text: "■", alignment: d.AlignmentType.LEFT, style: { paragraph: { indent: { left: 360, hanging: 288 } }, run: { color: GREEN, size: 14 } } }] }] },
      sections: [{
        properties: { titlePage: true, page: { size: { width: PAGE_W, height: PAGE_H }, margin: { top: 864, bottom: 1008, left: SIDE, right: SIDE, header: 500, footer: 500 } } },
        headers: { first: new d.Header({ children: [new d.Paragraph({ children: [] })] }), default: laterHeader },
        footers: { first: footer, default: footer },
        children,
      }],
    });
    return d.Packer.toBlob(doc);
  }

  // =====================================================================
  // PDF
  // =====================================================================
  const FONTS = [["Montserrat_300Light.ttf", "light"], ["Montserrat_400Regular.ttf", "normal"], ["Montserrat_600SemiBold.ttf", "semibold"], ["Montserrat_700Bold.ttf", "bold"]];
  async function fontData() {
    if (!cache.fonts) {
      cache.fonts = Promise.all(FONTS.map(async ([file, style]) => {
        const buf = await (await fetch("fonts/" + file)).arrayBuffer();
        let bin = "";
        const bytes = new Uint8Array(buf);
        for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
        return [file, style, btoa(bin)];
      }));
    }
    return cache.fonts;
  }
  const rgb = (hex) => [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16)];

  // opts.link: the report's online address. Each photo in the PDF links to
  // it, where the photo opens full size.
  async function buildPdf(report, photos, opts = {}) {
    const photoLink = (id, x, y, w, h) => { if (opts.link && id) doc.link(x, y, w, h, { url: `${opts.link}#ph=${encodeURIComponent(id)}` }); };
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: "pt", format: "letter", compress: true });
    let F = "Montserrat";
    try {
      for (const [file, style, b64] of await fontData()) {
        doc.addFileToVFS(file, b64);
        doc.addFont(file, "Montserrat", style);
      }
    } catch (e) { F = "helvetica"; }
    const font = (style) => doc.setFont(F, F === "helvetica" ? (style === "bold" || style === "semibold" ? "bold" : "normal") : style);
    const color = (hex) => doc.setTextColor(...rgb(hex));
    const fill = (hex) => doc.setFillColor(...rgb(hex));

    const W = 612, H = 792, M = 54, BOTTOM = H - 60, CW = W - 2 * M;
    let y = M;
    const newPage = () => {
      doc.addPage();
      y = M;
      font("semibold"); doc.setFontSize(8); color(PINK);
      doc.text(String(report.property || report.client_name || "").toUpperCase(), W - M, M - 18, { align: "right", charSpace: 0.6 });
    };
    const ensure = (h) => { if (y + h > BOTTOM) newPage(); };

    // Write formatted text (bold runs, bullets) inside a column.
    // Breaks onto a new page at line level, so nothing is cut off.
    function richLines(text, width, size) {
      const out = [];
      for (const b of R.parseRich(text)) {
        const indent = b.type === "li" ? 14 : 0;
        const words = [];
        b.runs.forEach((r) => r.text.split(/(\s+)/).forEach((w) => { if (w) words.push({ text: w, bold: r.bold }); }));
        let line = [], lineW = 0;
        const measure = (w) => { font(w.bold ? "bold" : "normal"); doc.setFontSize(size); return doc.getTextWidth(w.text); };
        const flush = (last) => {
          while (line.length && /^\s+$/.test(line[line.length - 1].text)) line.pop();
          out.push({ words: line, indent, bullet: b.type === "li" && !out.some((o) => o.blockRef === b), blockRef: b, gapAfter: last ? (b.type === "li" ? 2 : 6) : 0 });
          line = []; lineW = 0;
        };
        for (const w of words) {
          if (/^\s+$/.test(w.text) && !line.length) continue;
          const ww = measure(w);
          if (lineW + ww > width - indent && line.length) flush(false);
          if (/^\s+$/.test(w.text) && !line.length) continue;
          line.push(w); lineW += ww;
        }
        flush(true);
      }
      return out;
    }
    function writeRich(text, x, width, size = 10, lead = 14.5, textColor = TEXT) {
      for (const ln of richLines(text, width, size)) {
        ensure(lead);
        let cx = x + ln.indent;
        if (ln.bullet) { fill(GREEN); doc.circle(x + 4, y + size * 0.62, 1.8, "F"); }
        for (const w of ln.words) {
          font(w.bold ? "bold" : "normal"); doc.setFontSize(size); color(textColor);
          doc.text(w.text, cx, y + size * 0.85);
          cx += doc.getTextWidth(w.text);
        }
        y += lead + ln.gapAfter;
      }
    }
    const richHeight = (text, width, size = 10, lead = 14.5) => richLines(text, width, size).reduce((h, l) => h + lead + l.gapAfter, 0);
    function label(t, x) { ensure(16); font("bold"); doc.setFontSize(10); color(BROWN); doc.text(t, x, y + 9); y += 15; }

    // Logo, unaltered, with clear space
    const lg = await logo();
    const LW = 118, LH = LW * 620 / 844;
    doc.addImage(lg, "PNG", M, y, LW, LH);
    y += LH + 26;

    font("light"); doc.setFontSize(24); color(BROWN);
    for (const line of doc.splitTextToSize(report.type_name.toUpperCase(), CW)) { doc.text(line, M, y + 20, { charSpace: 0.6 }); y += 30; }
    font("semibold"); doc.setFontSize(10); color(PINK);
    doc.text(String(report.property || report.client_name || "").toUpperCase(), M, y + 8, { charSpace: 1 });
    y += 26;

    // Header info table
    const LBL = 110;
    for (const [k, v] of headerRows(report)) {
      font("normal"); doc.setFontSize(10);
      const lines = doc.splitTextToSize(String(v), CW - LBL - 20);
      const h = Math.max(24, lines.length * 14 + 10);
      ensure(h + 2);
      fill(BROWN); doc.rect(M, y, LBL, h, "F");
      fill(PANEL); doc.rect(M + LBL + 2, y, CW - LBL - 2, h, "F");
      font("bold"); color("FFFFFF"); doc.text(k + ":", M + 10, y + 15);
      font("normal"); color(TEXT); lines.forEach((l, i) => doc.text(l, M + LBL + 12, y + 15 + i * 14));
      y += h + 2;
    }

    for (const sec of report.sections || []) {
      const c = (report.content || {})[sec.key];
      if (!R.sectionHasContent(sec, c)) continue;
      y += 18;
      ensure(70);
      font("light"); doc.setFontSize(15); color(BROWN);
      doc.text(sec.title.toUpperCase(), M, y + 14, { charSpace: 0.6 });
      y += 22;
      doc.setDrawColor(...rgb(LEAF)); doc.setLineWidth(1.5); doc.line(M, y, M + CW, y);
      y += 12;

      if (sec.kind === "notes") writeRich(c.text, M, CW);

      if (sec.kind === "observations" || sec.kind === "photos") {
        const PW = sec.kind === "photos" ? 250 : 220, PH = sec.kind === "photos" ? 300 : 260, GAP = 16;
        for (const it of visibleItems(sec, c)) {
          const ids = R.photosOf(it).filter((x) => photos.get(x.id)).map((x) => x.id);
          const all = ids.map((id) => photos.get(id));
          const p = all[0] || null, rest = all.slice(1, 4);
          const tx = p ? M + PW + GAP : M, tw = p ? CW - PW - GAP : CW;
          const parts = [];
          if (R.tierFull(it.tier)) parts.push(["Priority:", `**${R.tierFull(it.tier)}**`]);
          if (sec.kind === "observations") {
            if (String(it.text || "").trim()) parts.push(["Observation:", it.text]);
            if (String(it.recommendation || "").trim()) parts.push(["Recommendation:", it.recommendation]);
          } else if (String(it.note || "").trim()) parts.push([null, it.note]);
          if (String(it.assigned || "").trim()) parts.push(["Assigned to:", it.assigned]);
          if (R.itemStatusLine(it)) parts.push([null, R.itemStatusLine(it)]);
          const textH = parts.reduce((h, [l, t]) => h + (l ? 15 : 0) + richHeight(t, tw), 0);
          let size = null;
          if (p) size = fit(p.w, p.h, PW, rest.length ? Math.round(PH * 0.72) : PH);
          // The other photos, small and side by side under the first
          const cols = Math.max(1, rest.length), TW3 = (PW - (cols - 1) * 4) / cols;
          const thumbs = rest.map((x) => ({ x, s: fit(x.w, x.h, TW3, 110) }));
          const thumbH = thumbs.length ? 4 + Math.max(...thumbs.map((q) => q.s.h)) : 0;
          if (size) size.full = size.h + thumbH;
          const blockH = Math.max(size ? size.full : 0, textH);
          // Start the block on a new page if it won't fit, so photos are never split
          if (y + Math.min(blockH, BOTTOM - M) > BOTTOM) newPage();
          const top = y;
          if (p) { doc.addImage(p.dataUrl, /^data:image\/png/.test(p.dataUrl) ? "PNG" : "JPEG", M, top, size.w, size.h, undefined, "FAST"); photoLink(ids[0], M, top, size.w, size.h); }
          thumbs.forEach((q, i) => { doc.addImage(q.x.dataUrl, /^data:image\/png/.test(q.x.dataUrl) ? "PNG" : "JPEG", M + i * (TW3 + 4), top + size.h + 4, q.s.w, q.s.h, undefined, "FAST"); photoLink(ids[i + 1], M + i * (TW3 + 4), top + size.h + 4, q.s.w, q.s.h); });
          for (const [l, t] of parts) { if (l) label(l, tx); writeRich(t, tx, tw); }
          if (p && doc.getCurrentPageInfo().pageNumber === doc.getNumberOfPages() && y < top + size.full) y = top + size.full;
          y += 10;
          ensure(14);
          doc.setDrawColor(226, 226, 226); doc.setLineWidth(0.5); doc.line(M, y, M + CW, y);
          y += 14;
        }
      }

      if (sec.kind === "punchlist") {
        // Compact table per inspection date (same columns as Word)
        // Executive Summary (compact): one list per person, no photo or assigned
        // column. Kept as the same six columns with photo and assigned at zero width.
        const compact = !!sec.compact;
        const by = sec.by || (report.content || {})._punchSort;
        const COLS = compact ? [0, 0, 64, 0, 60, 64] : [78, 0, 58, 64, 54, 58], GAP = 2, PAD = 6, SZ = 8.5, LEAD = 11;
        COLS[1] = CW - COLS[0] - COLS[2] - COLS[3] - COLS[4] - COLS[5] - (compact ? 3 : 5) * GAP;
        const xs = COLS.reduce((a, w, i) => (a.push(i ? a[i - 1] + COLS[i - 1] + (COLS[i - 1] ? GAP : 0) : M), a), []);
        const PH = 64;
        const headRow = () => {
          fill(BROWN); doc.rect(M, y, CW, 18, "F");
          font("bold"); doc.setFontSize(8.5); color("FFFFFF");
          ["Photo", "Item", "Priority", "Assigned", "Due", "Status"].forEach((h, i) => { if (COLS[i]) doc.text(h, xs[i] + PAD, y + 12); });
          y += 18 + GAP;
        };
        const cellLines = (text, w) => { font("normal"); doc.setFontSize(SZ); return doc.splitTextToSize(String(text || ""), w - 2 * PAD); };
        font("normal"); doc.setFontSize(9); color(GRAY); doc.text(R.punchCounts(c.items), M, y + 8); y += 16;
        const map = compact ? null : await mapImage(c.items, c.mapImage, by);
        if (map) {
          // Shrink the map to fit the rest of this page when that keeps it a useful size
          let mh = CW * map.h / map.w;
          if (y + mh + 20 > BOTTOM) { if (BOTTOM - y - 20 >= 170) mh = BOTTOM - y - 20; else newPage(); }
          const mw = mh * map.w / map.h;
          doc.addImage(map.dataUrl, /^data:image\/png/.test(map.dataUrl) ? "PNG" : "JPEG", M, y, mw, mh, undefined, "FAST");
          y += mh + 4;
          font("normal"); doc.setFontSize(7.5); color(GRAY);
          let x = M;
          const part = (txt, dot) => { if (dot) { fill(dot); doc.circle(x + 3, y + 5, 2.6, "F"); x += 8; } color(GRAY); doc.text(txt, x, y + 7.5); x += doc.getTextWidth(txt) + 8; };
          part("Pin numbers match the item numbers below."); part("Open", "E8644A"); part("In progress", "F3A33A"); part("Complete", GREEN);
          y += 18;
        }
        const nums = R.numberPunch(c.items, by);
        let run = 0;
        for (const g of R.groupPunch(c.items, by)) {
          ensure(70);
          font("bold"); doc.setFontSize(9); color(PINK); doc.text(g.title.toUpperCase(), M, y + 9, { charSpace: 0.4 }); y += 15;
          headRow();
          for (const it of g.items) {
            const p = it.photo && !compact ? photos.get(it.photo.id) : null;
            const size = p ? fit(p.w, p.h, COLS[0] - 2 * PAD, PH) : null;
            const tw = COLS[1] - 2 * PAD;
            run += 1;
            const tagList = R.punchTags(it);
            if (it.month && it.status !== "done") tagList.unshift(`Planned for ${R.monthLabel(it.month)}`);
            const morePics = R.photosOf(it).length - (compact ? 0 : 1);
            if (morePics > 0) tagList.push(compact ? (morePics === 1 ? "Photo in the online report" : `${morePics} photos in the online report`) : `+${morePics} more photo${morePics === 1 ? "" : "s"} in the online report`);
            const tags = tagList.join("  ·  ");
            const task = String(it.text || "").split("\n").map((l) => (/^\s*[-•*]\s/.test(l) || /\*\*/.test(l) || !l.trim() ? l : `**${l.trim()}**`)).join("\n");
            const taskH = task.trim() ? richHeight(task, tw, SZ + 0.5, LEAD) : 0;
            const noteH = String(it.note || "").trim() && !compact ? richHeight(it.note, tw, SZ, LEAD) : 0;
            const tagLines = tags ? cellLines(tags, COLS[1]) : [];
            const assignedLines = compact ? [] : cellLines(it.assigned, COLS[3]);
            const prioLines = cellLines(R.tierShort(it.tier), COLS[2]);
            const due = R.dueLabel(it), dueLines = cellLines(due, COLS[4]);
            const link = R.mapUrl(it.loc);
            const h = Math.max(size ? size.h + 2 * PAD : 0, 11 + taskH + noteH + (tagLines.length + (link ? 1 : 0)) * 10 + 2 * PAD - 2, assignedLines.length * LEAD + 2 * PAD, dueLines.length * LEAD + 2 * PAD, prioLines.length * LEAD + 2 * PAD, 24);
            if (y + h > BOTTOM) { newPage(); headRow(); }
            const top = y;
            fill(PANEL); COLS.forEach((w, i) => { if (w) doc.rect(xs[i], top, w, h, "F"); });
            if (p) { doc.addImage(p.dataUrl, /^data:image\/png/.test(p.dataUrl) ? "PNG" : "JPEG", xs[0] + PAD, top + PAD, size.w, size.h, undefined, "FAST"); photoLink(it.photo.id, xs[0] + PAD, top + PAD, size.w, size.h); }
            y = top + PAD - 2;
            font("bold"); doc.setFontSize(7.5); color(PINK); doc.text(`#${compact ? run : nums.get(it.id)}`, xs[1] + PAD, y + 7); y += 11;
            if (taskH) writeRich(task, xs[1] + PAD, tw, SZ + 0.5, LEAD);
            if (noteH) writeRich(it.note, xs[1] + PAD, tw, SZ, LEAD, GRAY);
            if (tagLines.length) { font("normal"); doc.setFontSize(7.5); color(BROWN); tagLines.forEach((l) => { doc.text(l, xs[1] + PAD, y + 7); y += 10; }); }
            if (link) { font("semibold"); doc.setFontSize(7.5); color(GREEN); doc.textWithLink("View on map", xs[1] + PAD, y + 7, { url: link }); y += 10; }
            const st = it.status || "open";
            font("normal"); doc.setFontSize(SZ); color(TEXT);
            prioLines.forEach((l, i) => doc.text(l, xs[2] + PAD, top + PAD + 7 + i * LEAD));
            assignedLines.forEach((l, i) => doc.text(l, xs[3] + PAD, top + PAD + 7 + i * LEAD));
            if (/overdue/.test(due)) { font("bold"); color(PINK); }
            dueLines.forEach((l, i) => doc.text(l, xs[4] + PAD, top + PAD + 7 + i * LEAD));
            font(st === "open" ? "normal" : "bold"); color(st === "done" ? GREEN : st === "progress" ? "B26B00" : TEXT);
            doc.text(R.statusLabel(st), xs[5] + PAD, top + PAD + 7);
            y = top + h + GAP;
          }
          y += 8;
        }
      }

      if (sec.kind === "priorities") {
        const TW = 130, PAD = 9;
        const headRow = () => {
          fill(BROWN); doc.rect(M, y, CW, 24, "F");
          font("bold"); doc.setFontSize(10); color("FFFFFF");
          doc.text("Priority", M + PAD, y + 16); doc.text("What needs to happen", M + TW + 2 + PAD, y + 16);
          y += 26;
        };
        ensure(60); headRow();
        for (const g of R.groupPriorities(c.items)) {
          g.items.forEach((it, i) => {
            const th = richHeight(it.text, CW - TW - 2 - 2 * PAD);
            font("bold"); doc.setFontSize(10);
            const gl = i === 0 ? doc.splitTextToSize(g.label, TW - 2 * PAD) : [];
            const h = Math.max(i === 0 ? 20 + gl.length * 12 : 22, th + 2 * PAD - 4);
            if (y + h > BOTTOM) { newPage(); headRow(); }
            fill(PANEL); doc.rect(M, y, TW, h, "F"); doc.rect(M + TW + 2, y, CW - TW - 2, h, "F");
            if (i === 0) {
              font("bold"); doc.setFontSize(10); color(BROWN); gl.forEach((l, k) => doc.text(l, M + PAD, y + 16 + k * 12));
            }
            const save = y; y += PAD - 2;
            writeRich(it.text, M + TW + 2 + PAD, CW - TW - 2 - 2 * PAD);
            y = save + h + 2;
          });
        }
      }
    }

    const waitText = awaitingLines(report);
    if (waitText) {
      y += 18; ensure(70);
      font("light"); doc.setFontSize(15); color(BROWN);
      doc.text("ITEMS AWAITING APPROVAL", M, y + 14, { charSpace: 0.6 });
      y += 22;
      doc.setDrawColor(...rgb(LEAF)); doc.setLineWidth(1.5); doc.line(M, y, M + CW, y);
      y += 12;
      writeRich(waitText, M, CW);
    }

    const sig = R.signatureLines(report.consultant);
    if (sig.length) {
      y += 24; ensure(20 + sig.length * 14);
      font("bold"); doc.setFontSize(10); color(BROWN); doc.text("Prepared by:", M, y + 9); y += 18;
      sig.forEach((l, i) => { font(i === 0 ? "bold" : "normal"); color(i === 0 ? TEXT : GRAY); doc.text(l, M, y + 9); y += 14; });
    }

    // Footer on every page
    const n = doc.getNumberOfPages();
    for (let i = 1; i <= n; i++) {
      doc.setPage(i);
      doc.setDrawColor(...rgb(LEAF)); doc.setLineWidth(0.75); doc.line(M, H - 42, W - M, H - 42);
      font("normal"); doc.setFontSize(8); color(GRAY);
      doc.text("Harmony Horticulture", M, H - 28);
      doc.text(`Page ${i} of ${n}`, W - M, H - 28, { align: "right" });
    }
    doc.setProperties({ title: `${report.type_name} - ${report.property || report.client_name}`, author: (report.consultant && report.consultant.name) || "Harmony Horticulture", creator: "Harmony Horticulture" });
    return doc.output("blob");
  }

  // On a phone, a downloaded file opens at a temporary "blob:" address that
  // only works on that phone, so sharing it sends a broken link. There we
  // offer the phone's share sheet with the file itself instead.
  function canShareFile(blob, name) {
    try {
      if (!navigator.canShare || !window.matchMedia("(pointer: coarse)").matches) return null;
      const file = new File([blob], name, { type: blob.type || "application/octet-stream" });
      return navigator.canShare({ files: [file] }) ? file : null;
    } catch (e) { return null; }
  }
  function shareSheet(blob, name, file) {
    const mb = blob.size / 1048576;
    const wrap = document.createElement("div");
    wrap.setAttribute("role", "dialog");
    wrap.style.cssText = "position:fixed;inset:0;z-index:100;background:rgba(0,0,0,.4);display:flex;align-items:flex-end;justify-content:center;font-family:Montserrat,Arial,sans-serif";
    wrap.innerHTML = `<div style="background:#fff;width:100%;max-width:520px;border-radius:16px 16px 0 0;padding:20px 18px calc(18px + env(safe-area-inset-bottom))">
        <p style="margin:0 0 4px;color:#F065A5;font-size:12px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase">Ready</p>
        <p style="margin:0 0 16px;color:#1A1A1A;font-size:15px;line-height:1.4;word-break:break-word"><b>${R.esc(name)}</b><br><span style="color:#595959">${mb >= 1 ? mb.toFixed(1) + " MB" : Math.max(1, Math.round(blob.size / 1024)) + " KB"}</span></p>
        <button type="button" data-a="share" style="display:block;width:100%;min-height:52px;margin:0 0 10px;border:0;border-radius:10px;background:#009344;color:#fff;font:600 16px Montserrat,Arial,sans-serif">Share or text the file</button>
        <button type="button" data-a="open" style="display:block;width:100%;min-height:52px;margin:0 0 10px;border:1px solid #009344;border-radius:10px;background:#fff;color:#009344;font:600 16px Montserrat,Arial,sans-serif">Open it</button>
        <button type="button" data-a="close" style="display:block;width:100%;min-height:44px;border:0;background:none;color:#595959;font:500 15px Montserrat,Arial,sans-serif">Close</button>
      </div>`;
    const close = () => wrap.remove();
    wrap.onclick = (e) => { if (e.target === wrap) close(); };
    wrap.querySelector('[data-a="share"]').onclick = () => navigator.share({ files: [file], title: name }).then(close, () => {});
    wrap.querySelector('[data-a="open"]').onclick = () => { close(); saveFile(blob, name); };
    wrap.querySelector('[data-a="close"]').onclick = close;
    document.body.appendChild(wrap);
  }
  function download(blob, name) {
    const file = canShareFile(blob, name);
    if (file) return shareSheet(blob, name, file);
    saveFile(blob, name);
  }
  function saveFile(blob, name) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  window.Exports = { mapImage, loadPhotos, buildDocx, buildPdf, download, blobToDataUrl, fetchAsDataUrl };
})();
