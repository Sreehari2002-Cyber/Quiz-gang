// Reads a quiz out of a Word (.docx), PowerPoint (.pptx) or PDF file, entirely in the browser: the file is never uploaded.
// readQuizFile(file, onProgress) -> { title, items: [{ q, fmt, a, alts, why, pics, answerPics, warn }] }
// picture(pics) -> data URL. Pictures are only decoded when asked for, so a 300 MB deck with videos still opens quickly.
//
// People lay their files out every which way, so the reading has two halves: each format is turned into the same simple
// shape (a flow of paragraphs, or a list of slides), and then the questions are found by the clues people actually use:
// numbers, "Answer:" labels, an answer slide after each question, an answer key at the end, a table, bold text, animations.

export class QuizFileError extends Error {}
const fail = msg => { throw new QuizFileError(msg); };
const WHY_MAX = 1500;

// ---------- rich text: { t: plain text, f: [{ s, e, m }] }, m being any of "b", "i", "u" ----------
const rich = (t = "", m = "") => ({ t, f: m && t ? [{ s: 0, e: t.length, m }] : [] });
function join(list, sep = "") {
  let t = ""; const f = [];
  list.forEach((r, k) => {
    if (k) t += sep;
    for (const x of r.f) f.push({ s: x.s + t.length, e: x.e + t.length, m: x.m });
    t += r.t;
  });
  return { t, f };
}
const cut = (r, a, b = r.t.length) => ({ t: r.t.slice(a, b), f: r.f.map(x => ({ s: Math.max(x.s, a) - a, e: Math.min(x.e, b) - a, m: x.m })).filter(x => x.e > x.s) });
function trim(r) {
  const a = r.t.length - r.t.trimStart().length, b = r.t.trimEnd().length;
  return a >= b ? rich() : cut(r, a, b);
}
function lines(r) {
  const out = []; let at = 0;
  for (const part of r.t.split("\n")) { out.push(cut(r, at, at + part.length)); at += part.length + 1; }
  return out;
}
// collapse runs of spaces, join touching pieces that look the same, and drop a style that covers nearly everything
function tidy(r) {
  let t = ""; const map = [];
  for (let k = 0; k < r.t.length; k++) {
    map.push(t.length);
    const c = /[^\S\n]/.test(r.t[k]) ? " " : r.t[k];
    if (c === " " && (t === "" || /[ \n]$/.test(t))) continue;
    if (c === "\n" && /\n\n$/.test(t)) continue;
    t += c;
  }
  map.push(t.length);
  let f = r.f.map(x => ({ s: map[x.s], e: map[x.e], m: x.m })).filter(x => x.e > x.s);
  for (const c of "biu") {
    const n = f.filter(x => x.m.includes(c)).reduce((s, x) => s + x.e - x.s, 0);
    if (n > t.length * 0.7) f = f.map(x => ({ ...x, m: x.m.replace(c, "") })).filter(x => x.m);
  }
  const out = [];
  for (const x of f.sort((p, q) => p.s - q.s)) {
    const last = out[out.length - 1];
    if (last && last.m === x.m && x.s <= last.e + 1) last.e = Math.max(last.e, x.e); else out.push({ ...x });
  }
  return trim({ t, f: out });
}

// ---------- the zip container of .docx and .pptx, read piece by piece so big decks don't fill the memory ----------
async function openZip(file) {
  const tail = new DataView(await file.slice(Math.max(0, file.size - 66000)).arrayBuffer());
  let p = tail.byteLength - 22;
  while (p >= 0 && tail.getUint32(p, true) !== 0x06054b50) p--;
  if (p < 0) fail("This file looks damaged. Open it in Word or PowerPoint, save it again and retry.");
  const size = tail.getUint32(p + 12, true), start = tail.getUint32(p + 16, true);
  const dir = new DataView(await file.slice(start, start + size).arrayBuffer()), dec = new TextDecoder(), files = new Map();
  for (let q = 0; q + 46 <= dir.byteLength && dir.getUint32(q, true) === 0x02014b50;) {
    const n = dir.getUint16(q + 28, true), x = dir.getUint16(q + 30, true), c = dir.getUint16(q + 32, true);
    const name = dec.decode(new Uint8Array(dir.buffer, q + 46, n)).replace(/\\/g, "/");
    files.set(name, { method: dir.getUint16(q + 10, true), size: dir.getUint32(q + 20, true), at: dir.getUint32(q + 42, true) });
    q += 46 + n + x + c;
  }
  const blob = async name => {
    const f = files.get(name); if (!f) return null;
    const head = new DataView(await file.slice(f.at, f.at + 30).arrayBuffer());
    const from = f.at + 30 + head.getUint16(26, true) + head.getUint16(28, true), raw = file.slice(from, from + f.size);
    if (f.method === 0) return raw;
    return new Response(raw.stream().pipeThrough(new DecompressionStream("deflate-raw"))).blob();
  };
  const xml = async name => { const b = await blob(name); return b ? new DOMParser().parseFromString(await b.text(), "application/xml") : null; };
  // the links of one part: id -> full path inside the zip
  const rels = async name => {
    const dirName = name.slice(0, name.lastIndexOf("/") + 1), d = await xml(`${dirName}_rels/${name.slice(dirName.length)}.rels`), m = new Map();
    if (d) for (const r of kids(d.documentElement, "Relationship")) {
      if (r.getAttribute("TargetMode") === "External") continue;
      const t = r.getAttribute("Target"), parts = [];
      for (const s of (t.startsWith("/") ? t.slice(1) : dirName + t).split("/")) { if (s === "..") parts.pop(); else if (s !== ".") parts.push(s); }
      m.set(r.getAttribute("Id"), { path: parts.join("/"), type: r.getAttribute("Type").split("/").pop() });
    }
    return m;
  };
  return { files, blob, xml, rels };
}
const kids = (el, name) => el ? [...el.children].filter(c => !name || c.localName === name) : [];
const kid = (el, name) => kids(el, name)[0] || null;
const find = (el, name) => el ? [...el.getElementsByTagNameNS("*", name)] : [];
const attr = (el, name) => { if (el) for (const a of el.attributes) if (a.localName === name) return a.value; return null; };
const cropOf = blipFill => {
  const pc = (el, k) => el ? (+el.getAttribute(k) || 0) / 100000 : 0;
  const s = kid(blipFill, "srcRect"), fr = kid(kid(blipFill, "stretch"), "fillRect");
  let l = pc(s, "l"), t = pc(s, "t"), r = 1 - pc(s, "r"), b = 1 - pc(s, "b");
  // a picture stretched past its frame shows only the part inside the frame
  const fl = pc(fr, "l"), ft = pc(fr, "t"), W = 1 - fl - pc(fr, "r"), H = 1 - ft - pc(fr, "b");
  if (W > 1) { const w = r - l, l0 = l; l = l0 + w * Math.max(0, -fl / W); r = Math.min(r, l0 + w * (1 - fl) / W); }
  if (H > 1) { const h = b - t, t0 = t; t = t0 + h * Math.max(0, -ft / H); b = Math.min(b, t0 + h * (1 - ft) / H); }
  l = Math.max(0, l); t = Math.max(0, t); r = Math.min(1, r); b = Math.min(1, b);
  return r - l > 0.02 && b - t > 0.02 && (l > 0.002 || t > 0.002 || r < 0.998 || b < 0.998) ? [l, t, r, b] : null;
};

// ---------- Word: a flow of paragraphs, pictures and table rows ----------
async function readWord(zip) {
  const main = "word/document.xml", doc = await zip.xml(main);
  if (!doc) fail("This isn't a Word document the site can read. Save it as .docx and try again.");
  const rels = await zip.rels(main), num = await zip.xml("word/numbering.xml");
  const abs = new Map(), nums = new Map();
  for (const a of find(num, "abstractNum")) abs.set(attr(a, "abstractNumId"), new Map(kids(a, "lvl").map(l => [attr(l, "ilvl"), { fmt: attr(kid(l, "numFmt"), "val"), start: +(attr(kid(l, "start"), "val") || 1) }])));
  for (const n of kids(num && num.documentElement, "num")) {
    const over = new Map(kids(n, "lvlOverride").map(o => [attr(o, "ilvl"), attr(kid(o, "startOverride"), "val")]).filter(o => o[1] != null));
    nums.set(attr(n, "numId"), { abs: attr(kid(n, "abstractNumId"), "val"), over });
  }
  const count = new Map(), seen = new Set(), styles = new Map();
  for (const s of find(await zip.xml("word/styles.xml"), "style")) styles.set(attr(s, "styleId"), { name: (attr(kid(s, "name"), "val") || "").toLowerCase(), numPr: kid(kid(s, "pPr"), "numPr") });
  const listMark = (numPr, base) => {
    const id = attr(kid(numPr, "numId"), "val") || attr(kid(base, "numId"), "val"), lvl = attr(kid(numPr, "ilvl"), "val") || attr(kid(base, "ilvl"), "val") || "0";
    const n = nums.get(id); if (!n) return null;
    const L = (abs.get(n.abs) || new Map()).get(lvl); if (!L || !L.fmt || L.fmt === "none") return null;
    if (L.fmt === "bullet") return { mark: "• " };
    const key = `${n.abs}:${lvl}`, first = `${id}:${lvl}`;
    if (!count.has(key)) count.set(key, L.start - 1);
    if (!seen.has(first)) { seen.add(first); if (n.over.has(lvl)) count.set(key, +n.over.get(lvl) - 1); }
    const v = count.get(key) + 1; count.set(key, v);
    for (const k of count.keys()) if (k.startsWith(n.abs + ":") && +k.split(":")[1] > +lvl) count.delete(k);
    if (/letter/i.test(L.fmt)) return { mark: `${String.fromCharCode((/upper/.test(L.fmt) ? 64 : 96) + ((v - 1) % 26) + 1)}) ` };
    return lvl === "0" ? { num: v } : { mark: `${v}. ` };
  };
  const on = (rPr, name) => { const e = kid(rPr, name); return !!e && !/^(0|false|none|off)$/.test(attr(e, "val") || "1"); };
  function para(p) {
    const runs = [], extra = [], pics = [];
    const walk = el => {
      for (const c of el.children) switch (c.localName) {
        case "r": {
          const pr = kid(c, "rPr"), m = (on(pr, "b") ? "b" : "") + (on(pr, "i") ? "i" : "") + (on(pr, "u") ? "u" : "");
          if (on(pr, "vanish")) break;
          for (const x of c.children) {
            if (x.localName === "t") runs.push(rich(x.textContent, m));
            else if (x.localName === "tab") runs.push(rich("\t"));
            else if (x.localName === "br" || x.localName === "cr") runs.push(rich("\n"));
            else if (x.localName === "noBreakHyphen") runs.push(rich("-", m));
            else if (/^(drawing|pict|object|AlternateContent)$/.test(x.localName)) art(x);
          }
          break;
        }
        case "oMath": runs.push(rich(find(c, "t").map(t => t.textContent).join(""))); break;
        case "del": case "moveFrom": case "pPr": break;
        default: walk(c);
      }
    };
    const art = el => {
      if (el.localName === "AlternateContent") { const ch = kid(el, "Choice") || kid(el, "Fallback"); if (ch) for (const c of ch.children) art(c); return; }
      for (const box of find(el, "txbxContent")) for (const q of kids(box, "p")) extra.push(...para(q));
      for (const bf of find(el, "blipFill")) { const r = rels.get(attr(kid(bf, "blip"), "embed")); if (r) pics.push({ kind: "img", pic: { zip, path: r.path, crop: cropOf(bf) } }); }
      for (const im of find(el, "imagedata")) { const r = rels.get(attr(im, "id")); if (r) pics.push({ kind: "img", pic: { zip, path: r.path } }); }
    };
    walk(p);
    const pr = kid(p, "pPr"), st = styles.get(attr(kid(pr, "pStyle"), "val")) || {}, text = join(runs), out = [];
    const np = kid(pr, "numPr") || st.numPr, li = np && text.t.trim() ? listMark(np, st.numPr) : null;
    lines(text).forEach((l, k) => {
      const mark = !k && li && li.mark ? rich(li.mark) : null;
      out.push({ kind: "p", r: mark ? join([mark, l]) : l, num: !k && li && li.num || null, head: /^(heading|title)/.test(st.name || "") });
    });
    return [...out, ...pics, ...extra];
  }
  const out = [];
  const body = el => {
    for (const c of el.children) {
      if (c.localName === "p") out.push(...para(c));
      else if (c.localName === "tbl") {
        const rows = kids(c, "tr").map(tr => kids(tr, "tc").map(tc => { const keep = out.length; body(tc); return out.splice(keep); }));
        if (rows.length > 1 && rows.filter(r => r.length > 1).length > rows.length / 2) out.push({ kind: "table", rows });
        else for (const r of rows) for (const cell of r) out.push(...cell);
      } else if (/^(sdt|sdtContent|ins|smartTag|customXml|moveTo)$/.test(c.localName)) body(c);
    }
  };
  body(kid(doc.documentElement, "body"));
  return out;
}

// ---------- PowerPoint: slides, each a list of text boxes and pictures with their places ----------
async function readSlides(zip, onProgress) {
  const main = "ppt/presentation.xml", pres = await zip.xml(main);
  if (!pres) fail("This isn't a PowerPoint file the site can read. Save it as .pptx and try again.");
  const rels = await zip.rels(main), sz = find(pres, "sldSz")[0], W = +attr(sz, "cx") || 12192000, H = +attr(sz, "cy") || 6858000;
  const layouts = new Map(), ids = find(pres, "sldId").map(s => rels.get(s.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id") || [...s.attributes].filter(a => a.name.includes(":id")).map(a => a.value)[0])).filter(Boolean);
  const place = sp => { const x = find(kid(sp, "spPr") || kid(sp, "grpSpPr") || sp, "xfrm")[0] || kid(sp, "xfrm"), o = kid(x, "off"), e = kid(x, "ext"); return o && e ? { x: +attr(o, "x"), y: +attr(o, "y"), w: +attr(e, "cx"), h: +attr(e, "cy") } : null; };
  const phOf = sp => { const e = find(kid(sp, "nvSpPr") || kid(sp, "nvPicPr"), "ph")[0]; return e ? { type: attr(e, "type") || "body", idx: attr(e, "idx") || "0" } : null; };
  async function layout(path) {
    if (layouts.has(path)) return layouts.get(path);
    const d = await zip.xml(path), r = await zip.rels(path), master = [...r.values()].find(x => x.type === "slideMaster");
    const up = /slideLayout/.test(path) && master ? await layout(master.path) : null;
    const ph = find(d, "sp").map(s => ({ ph: phOf(s), at: place(s) })).filter(x => x.ph && x.at);
    const L = { name: d ? (attr(find(d, "cSld")[0], "name") || "") : "", type: d ? attr(d.documentElement, "type") || "" : "",
      at: p => { const hit = ph.find(x => x.ph.idx === p.idx && x.ph.type === p.type) || ph.find(x => x.ph.idx === p.idx && p.idx !== "0") || ph.find(x => x.ph.type.replace("ctrT", "t") === p.type.replace("ctrT", "t")); return hit ? hit.at : up ? up.at(p) : null; } };
    layouts.set(path, L);
    return L;
  }
  // the colour of a solid shape: people cover the giveaway in a picture with one
  const fillOf = sp => {
    const pr = kid(sp, "spPr"), geom = attr(kid(pr, "prstGeom"), "prst") || "";
    if (kid(pr, "noFill") || /arrow|line|connector|frame|donut|brac|callout|arc|star/i.test(geom)) return null;
    const f = kid(pr, "solidFill") || kid(pr, "gradFill") || kid(pr, "pattFill"), ref = f ? null : find(kid(sp, "style"), "fillRef")[0];
    if (!f && !(ref && +attr(ref, "idx") > 0)) return null;
    const c = find(f || ref, "srgbClr")[0], n = attr(find(f || ref, "schemeClr")[0], "val") || "", al = find(f, "alpha")[0];
    if (al && +attr(al, "val") < 60000) return null;
    return c ? `#${attr(c, "val")}` : /^(bg1|lt1)$/.test(n) ? "#ffffff" : /^(tx1|dk1)$/.test(n) ? "#111111" : "#8a8f9c";
  };
  const slides = [];
  for (let k = 0; k < ids.length; k++) {
    if (k % 10 === 0) { onProgress(`Reading slide ${k + 1} of ${ids.length}`, k / ids.length); await new Promise(r => setTimeout(r)); }
    const path = ids[k].path, d = await zip.xml(path); if (!d || attr(d.documentElement, "show") === "0") continue;
    const rel = await zip.rels(path), lay = [...rel.values()].find(r => r.type === "slideLayout"), L = lay ? await layout(lay.path) : { name: "", type: "", at: () => null };
    // what only appears on a click: usually the answer
    const anim = new Map();
    for (const t of find(kid(d.documentElement, "timing"), "spTgt")) {
      let c = t; while (c && !(c.localName === "cTn" && attr(c, "presetClass"))) c = c.parentElement;
      if (!c || attr(c, "presetClass") !== "entr") continue;
      const id = attr(t, "spid"), rg = find(t, "pRg")[0];
      if (!rg) anim.set(id, "all"); else if (anim.get(id) !== "all") anim.set(id, [...(anim.get(id) || []), +attr(rg, "st")]);
    }
    const items = [];
    const text = (sp, tx, at, extra = {}) => {
      const id = attr(find(sp, "cNvPr")[0], "id"), an = anim.get(id), paras = [];
      let auto = 0;
      kids(tx, "p").forEach((p, n) => {
        const pr = kid(p, "pPr"), runs = [];
        for (const r of p.children) {
          if (r.localName === "r" || r.localName === "fld") {
            const rp = kid(r, "rPr"), m = (/^(1|true)$/.test(attr(rp, "b") || "") ? "b" : "") + (/^(1|true)$/.test(attr(rp, "i") || "") ? "i" : "") + ((attr(rp, "u") || "none") !== "none" ? "u" : "");
            runs.push(rich((kid(r, "t") || {}).textContent || "", m));
          } else if (r.localName === "br") runs.push(rich("\n"));
        }
        let r = join(runs); const an2 = kid(pr, "buAutoNum");
        if (an2 && r.t.trim()) { const v = (+attr(an2, "startAt") || 1) + auto++, ty = attr(an2, "type") || ""; r = join([rich(/^alpha/i.test(ty) ? `${String.fromCharCode((/^alphaUc/.test(ty) ? 64 : 96) + v)}) ` : `${v}. `), r]); }
        else if (!an2 && r.t.trim()) auto = 0;
        for (const l of lines({ t: r.t.replace(/\v/g, "\n"), f: r.f })) paras.push({ r: l, anim: an === "all" || (Array.isArray(an) && an.includes(n)) });
      });
      while (paras.length && !paras[paras.length - 1].r.t.trim()) paras.pop();
      while (paras.length && !paras[0].r.t.trim()) paras.shift();
      if (paras.length) items.push({ kind: "text", ...at, paras, ...extra });
    };
    const walk = (tree, tf) => {
      for (let s of tree.children) {
        if (s.localName === "AlternateContent") { const c = kid(s, "Choice") || kid(s, "Fallback"); if (c) walk(c, tf); continue; }
        if (!/^(sp|pic|grpSp|graphicFrame)$/.test(s.localName) || attr(find(s, "cNvPr")[0], "hidden") === "1") continue;
        const ph = phOf(s); if (ph && /^(sldNum|ftr|dt|hdr)$/.test(ph.type)) continue;
        let at = place(s) || (ph && L.at(ph)) || { x: 0, y: H / 3, w: W, h: H / 3 };
        at = { x: tf.x + at.x * tf.sx, y: tf.y + at.y * tf.sy, w: at.w * tf.sx, h: at.h * tf.sy };
        if (s.localName === "grpSp") {
          const x = find(kid(s, "grpSpPr"), "xfrm")[0], co = kid(x, "chOff"), ce = kid(x, "chExt");
          const sx = co && +attr(ce, "cx") ? at.w / +attr(ce, "cx") : tf.sx, sy = co && +attr(ce, "cy") ? at.h / +attr(ce, "cy") : tf.sy;
          walk(s, { x: at.x - (co ? +attr(co, "x") * sx : 0), y: at.y - (co ? +attr(co, "y") * sy : 0), sx, sy });
          continue;
        }
        const bf = kid(s, "blipFill") || kid(kid(s, "spPr"), "blipFill"), r = bf && rel.get(attr(kid(bf, "blip"), "embed"));
        if (r) items.push({ kind: "img", ...at, anim: anim.has(attr(find(s, "cNvPr")[0], "id")), pic: { zip, path: r.path, crop: cropOf(bf) }, media: find(s, "videoFile").length + find(s, "audioFile").length > 0 });
        else if (s.localName === "sp") { const fill = fillOf(s); if (fill) items.push({ kind: "cover", ...at, fill }); }
        if (kid(s, "txBody")) text(s, kid(s, "txBody"), at, { title: !!ph && /title/i.test(ph.type) });
        for (const tr of find(s, "tr")) {
          const cells = kids(tr, "tc").map(tc => find(tc, "t").map(t => t.textContent).join("").trim()).filter(Boolean);
          if (cells.length) items.push({ kind: "text", ...at, paras: [{ r: rich(cells.join("   ")) }] });
        }
      }
    };
    walk(find(d, "spTree")[0], { x: 0, y: 0, sx: 1, sy: 1 });
    const note = [...rel.values()].find(r => r.type === "notesSlide");
    let notes = "";
    if (note) for (const s of find(await zip.xml(note.path), "sp")) { const p = phOf(s); if (p && p.type === "body") notes += find(s, "p").map(p => find(p, "t").map(t => t.textContent).join("")).join("\n"); }
    slides.push({ w: W, h: H, items, notes: notes.trim(), layout: `${L.name} ${/^(title|secHead)$/.test(L.type) ? "divider" : ""}` });
  }
  return slides;
}

// ---------- PDF: lines of text and the places of pictures, then a flow or slides depending on how the pages look ----------
async function readPdf(file, onProgress) {
  if (file.size > 150e6) fail("This PDF is over 150 MB. Save a smaller copy and try again.");
  const lib = await import("./vendor/pdfjs/pdf.min.mjs");
  lib.GlobalWorkerOptions.workerSrc = new URL("./vendor/pdfjs/pdf.worker.min.mjs", import.meta.url).href;
  let pdf;
  try { pdf = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false }).promise; }
  catch (e) { fail(e.name === "PasswordException" ? "This PDF has a password. Save a copy without one and try again." : "This PDF couldn't be opened. It may be damaged."); }
  const pages = [], n = Math.min(pdf.numPages, 1000), O = lib.OPS, mul = lib.Util.transform;
  for (let k = 1; k <= n; k++) {
    onProgress(`Reading page ${k} of ${n}`, (k - 1) / n);
    const page = await pdf.getPage(k), vp = page.getViewport({ scale: 1 }), W = vp.width, H = vp.height;
    const [ops, tc] = await Promise.all([page.getOperatorList(), page.getTextContent()]);
    const imgs = [], stack = []; let m = vp.transform;
    ops.fnArray.forEach((fn, i) => {
      const a = ops.argsArray[i];
      if (fn === O.save || fn === O.paintFormXObjectBegin) { stack.push(m); if (fn !== O.save && a[0]) m = mul(m, a[0]); }
      else if (fn === O.restore || fn === O.paintFormXObjectEnd) m = stack.pop() || m;
      else if (fn === O.transform) m = mul(m, a);
      else if (fn === O.paintImageXObject || fn === O.paintInlineImageXObject || fn === O.paintImageXObjectRepeat) {
        const xs = [m[4], m[4] + m[0], m[4] + m[2], m[4] + m[0] + m[2]], ys = [m[5], m[5] + m[1], m[5] + m[3], m[5] + m[1] + m[3]];
        const x = Math.max(0, Math.min(...xs)), y = Math.max(0, Math.min(...ys)), r = Math.min(W, Math.max(...xs)), b = Math.min(H, Math.max(...ys));
        if (r - x > 36 && b - y > 30) imgs.push({ kind: "img", x, y, w: r - x, h: b - y, id: typeof a[0] === "string" ? a[0] : "" });
      }
    });
    const style = new Map(), marks = name => {
      if (!style.has(name)) { let f = ""; try { f = page.commonObjs.get(name).name || ""; } catch (e) { /* font not loaded: plain text */ } style.set(name, (/bold|black|heavy|semibold/i.test(f) ? "b" : "") + (/italic|oblique/i.test(f) ? "i" : "")); }
      return style.get(name);
    };
    const rows = []; let cur = null;
    for (const it of tc.items) {
      if (it.str === undefined) continue;
      const t = mul(vp.transform, it.transform), size = Math.hypot(t[2], t[3]) || 10, x = t[4], y = t[5];
      if (cur && (Math.abs(y - cur.y) > Math.max(size, cur.size) * 0.45 || x < cur.x + cur.w - size * 1.5 || x > cur.x + cur.w + size * 6)) cur = null;
      if (!it.str.trim() && !cur) continue;
      if (!cur) rows.push(cur = { x, y, w: 0, size, runs: [], cells: [] });
      const gap = x - (cur.x + cur.w);
      if (it.str.trim()) { if (!cur.cells.length || x - cur.end > size) cur.cells.push({ x, runs: [] }); cur.end = x + it.width; cur.cells[cur.cells.length - 1].runs.push(rich(it.str)); }
      if (cur.runs.length && gap > size * 0.18 && !/\s$/.test(cur.runs[cur.runs.length - 1].t) && !/^\s/.test(it.str)) cur.runs.push(rich(" "));
      cur.runs.push(rich(it.str, it.str.trim() ? marks(it.fontName) : ""));
      cur.w = Math.max(cur.w, x + it.width - cur.x); if (it.str.trim()) cur.size = Math.max(cur.size, size);
    }
    pages.push({ W, H, n: k, imgs, rows: rows.map(l => ({ kind: "line", x: l.x, y: l.y - l.size * 0.8, w: l.w, h: l.size, r: trim(join(l.runs)), cells: l.cells })).filter(l => l.r.t) });
    page.cleanup();
  }
  // page numbers and anything repeated at the top or bottom of many pages isn't part of the quiz
  const edge = (l, p) => l.y < p.H * 0.09 || l.y + l.h > p.H * 0.91, rep = new Map(), logo = new Map(), sig = l => l.r.t.replace(/\d+/g, "#"), at = i => [i.id, i.x, i.y, i.w, i.h].map(v => typeof v === "number" ? Math.round(v / 4) : v).join();
  for (const p of pages) { for (const s of new Set(p.rows.filter(l => edge(l, p)).map(sig))) rep.set(s, (rep.get(s) || 0) + 1); for (const s of new Set(p.imgs.map(at))) logo.set(s, (logo.get(s) || 0) + 1); }
  const many = Math.max(3, pages.length * 0.4);
  for (const p of pages) {
    const wide = p.W > p.H;
    p.rows = p.rows.filter(l => !edge(l, p) || !(rep.get(sig(l)) >= many && !LABEL_ONLY.test(l.r.t) && !(wide && l.y < p.H * 0.09 && /\d/.test(l.r.t) && Q_WORD.test(l.r.t)) || (/^(page\s*)?\d+(\s*(of|\/)\s*\d+)?$/i.test(l.r.t) && l.y > p.H / 2)));
    p.imgs = p.imgs.filter(i => !(/^g_/.test(i.id) && logo.get(at(i)) >= 3) && i.w * i.h < p.W * p.H * (p.rows.length ? 0.85 : 1.1));
    for (const i of p.imgs) i.pic = { pdf, page: p.n, box: [i.x, i.y, i.w, i.h] };
  }
  if (!pages.some(p => p.rows.length)) fail("This PDF is made of scanned pictures, so there is no text to read. Use the Word or PowerPoint file it came from.");
  const wide = pages.filter(p => p.W > p.H * 1.1), busy = wide.filter(p => p.rows.filter(l => Q_START.test(l.r.t)).length > 2).length;
  if (wide.length > pages.length / 2 && busy < wide.length / 3) return { slides: pages.map(pageAsSlide) };
  return { flow: pdfTable(pages) || pages.flatMap(pageAsFlow) };
}
// a table with a heading row that names a question and an answer column
function pdfTable(pages) {
  const all = pages.flatMap(p => p.rows.map(l => ({ ...l, p }))), text = c => join(c.runs, " ").t.replace(/\s+/g, " ").trim();
  // two cells on one line can arrive as separate lines, so put a row back together by its height on the page
  const bands = [];
  for (const l of all) { const b = bands.find(b => b.p === l.p && Math.abs(b.y - l.y) < l.h * 0.5); if (b) b.cells.push(...l.cells); else bands.push({ p: l.p, y: l.y, h: l.h, cells: [...l.cells] }); }
  bands.sort((a, b) => a.p.n - b.p.n || a.y - b.y).forEach(b => b.cells.sort((x, y) => x.x - y.x));
  const at = bands.findIndex(b => b.cells.some(c => /^(the )?questions?$/i.test(text(c))) && b.cells.some(c => /^(correct )?ans(wer)?s?$/i.test(text(c))));
  if (at < 0) return null;
  const cols = bands[at].cells.map(c => c.x), names = bands[at].cells.map(text), first = names.findIndex(n => /^question/i.test(n)), rows = [], tops = [];
  let last = null;
  for (const b of bands.slice(at + 1)) {
    const cells = cols.map(() => "");
    for (const c of b.cells) { let k = 0; cols.forEach((x, j) => { if (c.x >= x - b.h * 0.6) k = j; }); cells[k] = `${cells[k]} ${text(c)}`.trim(); }
    if (cells.join() === names.join()) continue;
    const fresh = !last || last.p !== b.p && !!cells[0] || (first > 0 ? !!cells[0] : b.y - last.y > b.h * 1.9);
    if (fresh) { rows.push(cells); tops.push({ p: b.p, y: b.y, pics: [] }); } else cells.forEach((c, k) => { rows[rows.length - 1][k] = `${rows[rows.length - 1][k]} ${c}`.trim(); });
    last = b;
  }
  const cell = t => [{ kind: "p", r: rich(t) }];
  for (const p of pages) for (const i of p.imgs) { const t = tops.filter(t => t.p === p && t.y <= i.y + i.h * 0.6).pop(); if (t) { let k = 0; cols.forEach((x, j) => { if (i.x + i.w / 2 >= x) k = j; }); t.pics.push([k, i]); } }
  return rows.length > 1 ? [{ kind: "table", rows: [names.map(cell), ...rows.map((r, n) => r.map((c, k) => [...cell(c), ...tops[n].pics.filter(x => x[0] === k).map(x => x[1])]))] }] : null;
}
// lines that belong together become one paragraph
function paragraphs(rows, right) {
  const out = [];
  for (const l of rows) {
    const last = out[out.length - 1], prev = last && last.last;
    const gap = prev ? l.y - (prev.y + prev.h) : 0;
    const breaks = !prev || gap > Math.max(prev.h, l.h) * 0.95 || gap < -prev.h * 1.5 || Math.abs(prev.h - l.h) > 0.25 * prev.h || Q_START.test(l.r.t) || ANS.test(l.r.t) || WHY.test(l.r.t) || OPTION.test(l.r.t) || /^[•●▪–-]\s/.test(l.r.t)
      || (prev.x + prev.w < right - prev.h * 7 && /[.?!:"”)]$/.test(prev.r.t)) || (prev.x + prev.w < right * 0.6 && l.x + l.w < right * 0.6)
      // the next word would have fitted on the line above, so the line was ended on purpose
      || (prev.x + prev.w + (/^\S+/.exec(l.r.t)[0].length + 1) * prev.w / prev.r.t.length < right - prev.h);
    if (breaks) out.push({ kind: "p", r: l.r, x: l.x, y: l.y, w: l.w, h: l.h, last: l });
    else { last.r = join([last.r, l.r], /[a-z]-$/.test(last.r.t) && /^[a-z]/.test(l.r.t) ? "" : " "); last.h = l.y + l.h - last.y; last.w = Math.max(last.w, l.x + l.w - last.x); last.last = l; }
  }
  return out;
}
function pageAsFlow(p) {
  const ps = paragraphs(p.rows, Math.max(...p.rows.map(l => l.x + l.w), 0));
  for (const i of [...p.imgs].sort((a, b) => a.y - b.y)) {
    let k = ps.findIndex(x => x.kind === "p" && x.y + x.h * 0.5 > i.y + Math.min(i.h * 0.5, 40)); if (k < 0) k = ps.length;
    ps.splice(k, 0, i);
  }
  return ps;
}
function pageAsSlide(p) {
  const items = [...p.imgs];
  for (const l of p.rows) {
    const near = items.find(b => b.kind === "text" && l.y - (b.y + b.h) < l.h * 1.1 && l.y > b.y - 2 && l.x < b.x + b.w && l.x + l.w > b.x && Math.abs(b.size - l.h) < 0.2 * l.h);
    if (near) { near.rows.push(l); near.h = l.y + l.h - near.y; near.w = Math.max(near.w, l.x + l.w - near.x); near.x = Math.min(near.x, l.x); }
    else items.push({ kind: "text", x: l.x, y: l.y, w: l.w, h: l.h, size: l.h, rows: [l] });
  }
  for (const b of items) if (b.rows) {
    // a few short lines that each start afresh are separate things (the parts of an answer), not one sentence
    const apart = b.rows.length > 1 && b.rows.length <= 4 && !b.rows.some(l => PART.test(l.r.t) || /^[•●▪–-]\s/.test(l.r.t)) && b.rows.every(l => l.w < p.W * 0.4 && l.r.t.length < 40 && /^[^a-z]/.test(l.r.t)) && !/\?/.test(b.rows.map(l => l.r.t).join(""));
    b.paras = apart ? b.rows.map(l => ({ r: l.r })) : paragraphs(b.rows, b.x + b.w).map(x => ({ r: x.r }));
  }
  return { w: p.W, h: p.H, items, notes: "", layout: "" };
}

// ---------- the clues ----------
const Q_START = /^\s*(?:q(?:uestion|ues)?\s*(?:no)?[.\s#:-]*(\d{1,4})\b\s*[.):\-–—]*|q(?:uestion)?\s*[:.)]|(\d{1,4})\s*[.)](?=\s|$|[A-Z"“'‘])|\((\d{1,3})\))\s*/i;
const Q_WORD = /^\s*q(uestion|ues)?\b/i;
const ANS = /^\s*(?:(?:the\s+)?(?:correct\s+|right\s+)?answers?|ans(?:wer)?|soln|solution)\s*(?:no)?\.?\s*(\d{1,4})?\s*(?:is\b\s*)?(?:[:\-–—.=)]+\s*|$)|^\s*a(?:\s*[.#]?\s*(\d{1,4}))?\s*(?::|[-–—]\s)\s*|^\s*a\s*\.?\s*(\d{1,4})\s*(?:[.):\-–—]\s*|$)/i;
const INLINE_ANS = /\s[([]?\s*(?:answer|ans)\s*[:\-–—.=]+\s*/i;
const WHY = /^\s*(?:explanation|explanatory note|reason|rationale|notes?|fun ?fact|trivia|did you know|more info|background|context|fyi)\s*[:\-–—?]+\s*/i;
const ALSO = /^\s*(?:also accept(?:ed|able)?|accept(?:ed|able)?(?: answers?)?|alternat(?:e|ive)s?(?: answers?)?)\s*[:\-–—]\s*/i;
const PART = /^\s*(?:part\s+)?(?:[(]?([a-fx-z]|[1-6])\s*(?:[.:)]|[-–—=])|([a-fx-z])\s+is\b)\s*(?=\S)/i;
const OPTION = /^\s*[([]?([a-e])\s*[.)\]]\s*(?=\S)/i;
const LABEL_ONLY = /^\s*(?:(?:the\s+)?answers?|ans|a|q(?:uestion|ues)?)\s*(?:no)?[.\s#:-]*\d{0,4}\s*[.:)]?\s*$/i;
const KEY_HEAD = /^\s*(?:the\s+)?(?:answers?(?:\s*key|\s*sheet)?|answer\s*keys?|key|solutions?)\s*[:.]?\s*$/i;
const DIVIDER = /^\s*(?:round\b|section\b|thank\s*(?:you|s)\b|rules?\b|scores?\b|scoreboard|the end\b|end of\b|tie[\s-]*break|break\b|safety\b|questions?\s*$|answers?\s*$|finals?\s*$|prelims?\s*$|exchange\b|swap\b)/i;
const FILLER = /^\s*(?:your paragraph text|click to add (?:text|title)|add (?:a )?(?:heading|subheading|body text))\s*$/i;
const bare = s => s.normalize("NFKD").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const words = s => (s.match(/\S+/g) || []).length;
const isUrl = s => /^\s*(?:source\s*:?\s*)?(?:https?:\/\/|www\.)\S+\s*$/i.test(s);
const newQ = (num = null) => ({ num, q: [], a: [], also: [], why: [], pics: [], answerPics: [], opts: [] });
const addPic = (list, pic) => { const key = p => p.path ? p.path + (p.crop || "") : `${p.page}:${p.box}`; if (!list.some(p => key(p) === key(pic))) list.push(pic); };
const strip = (r, re) => { const m = re.exec(r.t); return m ? trim(cut(r, m[0].length)) : r; };
const numOf = m => { const v = m && m.slice(1).find(x => x); return v ? +v : null; };

// ---------- a flow of paragraphs (Word, most PDFs) ----------
function fromFlow(blocks) {
  // "Question? Answer: X" in one paragraph becomes two
  const flow = [];
  for (const b of blocks) {
    if (b.kind !== "p") { flow.push(b); continue; }
    if (!b.r.t.trim()) continue;
    const m = INLINE_ANS.exec(b.r.t);
    if (m && m.index > 8 && !ANS.test(b.r.t)) { let tail = trim(cut(b.r, m.index)); if (/^[([]/.test(tail.t)) tail = trim(cut(tail, 1, /[)\]]\s*$/.test(tail.t) ? tail.t.trimEnd().length - 1 : undefined)); flow.push({ ...b, r: trim(cut(b.r, 0, m.index)) }, { kind: "p", r: tail }); }
    else flow.push({ ...b, r: trim(b.r) });
  }
  const ps = flow.filter(b => b.kind === "p"), numOfP = b => b.num || numOf(Q_START.exec(b.r.t));
  // "A. ..." is an answer in a Q./A. document and an option everywhere else
  const qDot = ps.filter(b => /^\s*q\s*[.:)\d]/i.test(b.r.t)).length, aDot = ps.filter(b => /^\s*a\s*[.)]\s/i.test(b.r.t)).length, bDot = ps.filter(b => /^\s*b\s*[.)]\s/i.test(b.r.t)).length;
  const ansOf = t => ANS.exec(t) || (qDot > 1 && aDot > 1 && bDot < aDot / 3 ? /^\s*a\s*[.)]\s+/i.exec(t) : null);
  const labelled = ps.filter(b => ansOf(b.r.t) && !KEY_HEAD.test(b.r.t)).length, numbered = ps.filter(numOfP).length >= 2;
  const out = []; let cur = null, state = "", key = false, title = "", keyCur = null;
  const open = num => { out.push(cur = newQ(num)); state = "q"; };
  for (let k = 0; k < flow.length; k++) {
    const b = flow[k];
    if (b.kind === "table") { for (const q of fromTable(b.rows)) out.push(q); cur = null; state = ""; continue; }
    if (b.kind === "img") { if (key) continue; if (!cur || (state !== "q" && !numbered)) { if (cur && state !== "q") open(null); else if (!cur) continue; } if (state === "q") addPic(cur.pics, b.pic); else addPic(cur.answerPics, b.pic); continue; }
    const t = b.r.t, n = numOfP(b);
    if (KEY_HEAD.test(t) && out.filter(q => !q.a.length).length >= 2 && out.filter(q => !q.a.length).length > out.length / 2) { key = true; keyCur = null; continue; }
    if (key) {
      // "1. Paris   2. Rome" on one line, or one answer a line
      const parts = [...t.matchAll(/(?:^|\s)(?:q|a|ans(?:wer)?)?\s*(\d{1,3})\s*[.):\-–]\s*/gi)];
      if (!b.num && parts.length > 1 && parts.every((p, i) => !i || +p[1] === +parts[i - 1][1] + 1)) {
        parts.forEach((p, i) => { const q = out.find(q => q.num === +p[1] && !q.a.length) || out[+p[1] - 1]; if (q) q.a.push(trim(cut(b.r, p.index + p[0].length, i + 1 < parts.length ? parts[i + 1].index : undefined))); });
        continue;
      }
      const m = ansOf(t), kn = b.num || numOf(m) || n;
      if (kn || !numbered) { keyCur = kn ? out.find(q => q.num === kn && !q.a.length) || out[kn - 1] : out.find(q => !q.a.length); if (keyCur) keyCur.a.push(b.num ? b.r : m && numOf(m) ? strip(b.r, ANS) : strip(strip(b.r, Q_START), ANS)); }
      else if (keyCur) keyCur.why.push(strip(b.r, WHY));
      continue;
    }
    const am = ansOf(t);
    if (am && cur) { const rest = trim(cut(b.r, am[0].length)); if (cur.a.length && state !== "q") cur.why.push(rest); else if (rest.t) cur.a.push(rest); state = "a"; continue; }
    if (cur && WHY.test(t) && (cur.a.length || !labelled)) { cur.why.push(strip(b.r, WHY)); state = "why"; continue; }
    if (cur && ALSO.test(t)) { cur.also.push(strip(b.r, ALSO).t); continue; }
    const qm = Q_START.exec(t), word = Q_WORD.test(t) && qm;
    if (n || word) {
      const answered = cur && cur.a.length, next = !cur || cur.num == null || n === cur.num + 1;
      if (word || !cur || answered || next || !labelled) { open(n); const r = b.num ? b.r : strip(b.r, Q_START); if (r.t) cur.q.push(strip(r, Q_START)); continue; }
    }
    if (!cur) {
      if (numbered || b.head || (!/\?/.test(t) && words(t) < 9)) { if (!title && words(t) < 12) title = t; continue; }
      open(null); cur.q.push(b.r); continue;
    }
    if (state === "a" && !cur.a.length) { cur.a.push(b.r); continue; }
    if (b.head && (cur.a.length || !labelled)) { state = "skip"; continue; }
    if (state === "a" || state === "why") { if (numbered) { if (state === "why" || !DIVIDER.test(t)) cur.why.push(b.r); } else if (state === "why" && !/\?/.test(t)) cur.why.push(b.r); else { open(null); cur.q.push(b.r); } continue; }
    // no labels and no numbers: a question, then its answer on the next line
    if (!labelled && !numbered && cur.q.length) {
      const asked = /\?/.test(cur.q.map(r => r.t).join(" ")) || words(cur.q.map(r => r.t).join(" ")) > 9;
      if (!cur.a.length && asked && !OPTION.test(t) && words(t) <= 12 && !/\?\s*$/.test(t)) { cur.a.push(b.r); state = "q"; continue; }
      if (cur.a.length || /\?\s*$/.test(t)) { open(null); cur.q.push(b.r); continue; }
    }
    if (state === "q") cur.q.push(b.r);
  }
  return { items: out, title };
}
function fromTable(rows) {
  const txt = c => c.filter(b => b.kind === "p").map(b => b.r.t).join(" ").trim(), cols = Math.max(...rows.map(r => r.length));
  const head = rows[0].map(txt), hq = head.findIndex(t => /question|clue/i.test(t) && words(t) < 4), ha = head.findIndex(t => /^\s*(correct\s+)?(ans(wer)?s?)\b/i.test(t)), hasHead = ha >= 0;
  const body = hasHead ? rows.slice(1) : rows, avg = k => body.reduce((s, r) => s + (r[k] ? txt(r[k]).length : 0), 0) / (body.length || 1);
  let qc = hq, ac = ha;
  if (qc < 0) { qc = 0; for (let k = 0; k < cols; k++) if (k !== ac && avg(k) > avg(qc === ac ? k : qc)) qc = k; }
  if (ac < 0) { ac = -1; for (let k = 0; k < cols; k++) if (k !== qc && avg(k) >= 3 && (ac < 0 || (k > qc && ac < qc))) ac = k; }
  const wc = head.findIndex(t => /explan|note|reason|fact|detail/i.test(t)), lc = head.findIndex(t => /also|accept|alternat/i.test(t)), pc = b => b.filter(x => x.kind === "p" && x.r.t.trim()).map(x => x.r);
  return body.filter(r => r[qc] && txt(r[qc])).map(r => {
    const q = newQ(); q.q = pc(r[qc]); if (q.q[0]) q.q[0] = strip(q.q[0], Q_START);
    if (r[ac]) q.a = pc(r[ac]).map((x, k) => k ? x : strip(x, ANS));
    if (hasHead && wc >= 0 && r[wc]) q.why = pc(r[wc]);
    if (hasHead && lc >= 0 && r[lc]) q.also = pc(r[lc]).map(x => x.t);
    r.forEach((c, k) => c.filter(b => b.kind === "img").forEach(b => addPic(k === ac || k === wc ? q.answerPics : q.pics, b.pic)));
    return q;
  });
}

// ---------- slides (PowerPoint, PDFs saved from slides) ----------
function fromSlides(slides) {
  // a picture on many slides is decoration
  const uses = new Map();
  for (const s of slides) for (const p of new Set(s.items.filter(i => i.kind === "img" && i.pic.path).map(i => i.pic.path))) uses.set(p, (uses.get(p) || 0) + 1);
  const decor = p => p.path && uses.get(p.path) >= Math.max(4, slides.length * 0.2);
  const info = slides.map(s => {
    const S = { num: null, kind: null, paras: [], anim: [], pics: [], animPics: [], divider: false };
    const area = s.w * s.h, inside = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
    const texts = s.items.filter(i => i.kind === "text" && !i.paras.every(p => FILLER.test(p.r.t))), size = texts.reduce((n, i) => n + i.paras.reduce((m, p) => m + p.r.t.length, 0), 0);
    let pics = s.items.filter(i => i.kind === "img" && !decor(i.pic) && i.w * i.h > area * 0.008 && i.x < s.w && i.y < s.h && i.x + i.w > 0 && i.y + i.h > 0 && !(i.w * i.h > area * 0.9 && size > 12));
    // shapes and small pictures laid over a picture stay on it: they usually hide the answer
    const over = new Set();
    s.items.forEach((o, n) => {
      if (o.kind === "text") return;
      const under = pics.filter(i => i !== o && s.items.indexOf(i) < n && o.w * o.h < i.w * i.h * 0.5 && inside(o, i) > o.w * o.h * 0.6).pop();
      if (under) { over.add(o); (under.pic.covers = under.pic.covers || []).push({ x: (o.x - under.x) / under.w, y: (o.y - under.y) / under.h, w: o.w / under.w, h: o.h / under.h, fill: o.fill, pic: o.pic }); }
    });
    pics = pics.filter(i => !over.has(i));
    // a frame or panel behind another picture isn't a picture of its own
    pics = pics.filter((i, k) => !pics.some((j, m) => m > k && inside(i, j) > i.w * i.h * 0.6));
    pics.sort((a, b) => Math.abs(a.y - b.y) > s.h * 0.15 ? a.y - b.y : a.x - b.x);
    for (const i of pics) (i.anim ? S.animPics : S.pics).push(i.pic);
    texts.sort((a, b) => Math.abs(a.y - b.y) > s.h * 0.06 ? a.y - b.y : a.x - b.x);
    let badge = null;
    for (const i of texts) {
      const all = i.paras.map(p => p.r.t).join("\n").trim(), one = !all.includes("\n");
      if (one && LABEL_ONLY.test(all) || one && /^\d{1,4}\s*[.)]?$/.test(all) && !badge && i.y < s.h * 0.4 && texts.length > 1 || one && Q_WORD.test(all) && /\d/.test(all) && all.length < 60 && !/\?/.test(all) && texts.length > 1) {
        const n = /\d{1,4}/.exec(all);
        if (n && S.num == null) S.num = +n[0];
        if (/^\s*(the\s+)?a/i.test(all)) S.kind = "a"; else if (Q_WORD.test(all) && !S.kind) S.kind = "q";
        if (i.y < s.h * 0.4) badge = badge || i;
        i.used = true;
      }
    }
    const rest = texts.filter(i => !i.used), long = rest.length > 1 ? Math.max(...rest.map(i => i.paras.reduce((m, p) => m + p.r.t.length, 0))) : 0;
    for (const i of rest) {
      const all = i.paras.map(p => p.r.t).join("\n").trim();
      // a one-line heading beside the question number (a round, a source, a topic) isn't part of the question
      if (badge && !all.includes("\n") && all.length < 70 && !/\?/.test(all) && rest.length > 1 && Math.abs(i.y + i.h / 2 - badge.y - badge.h / 2) < s.h * 0.07 && i.y < s.h * 0.2 && i !== rest.find(r => r.paras.reduce((m, p) => m + p.r.t.length, 0) === long)) continue;
      if (S.kind === null && /^\s*(the\s+)?answers?\s*[:\-–—]?\s*$/i.test(i.paras[0].r.t)) { S.kind = "a"; i.paras.shift(); }
      for (const p of i.paras) if (p.r.t.trim() && !FILLER.test(p.r.t)) (p.anim ? S.anim : S.paras).push(trim(p.r));
    }
    const text = S.paras.map(r => r.t).join("\n"), first = S.paras[0];
    if (first) {
      const am = ANS.exec(first.t), qm = Q_START.exec(first.t);
      if (am && S.kind !== "q") { S.kind = "a"; S.num = S.num ?? numOf(am); S.paras[0] = PART.test(first.t) && S.paras[1] && PART.test(S.paras[1].t) ? first : trim(cut(first, am[0].length)); }
      else if (qm) { S.num = S.num ?? numOf(qm); if (Q_WORD.test(first.t)) S.kind = S.kind || "q"; if (S.kind !== "a") S.lead = true; S.paras[0] = strip(first, Q_START); }
      S.paras = S.paras.filter(r => r.t);
    }
    // the slide layout's own name often says what it is
    if (!S.kind) { if (/question/i.test(s.layout)) S.kind = "q"; else if (/answer/i.test(s.layout)) S.kind = "a"; }
    S.text = S.paras.map(r => r.t).join("\n"); S.words = words(S.text);
    S.divider = S.kind !== "a" && S.num == null && (/divider|\bsection\b/i.test(s.layout) && !/\?/.test(text) && S.words < 25 || DIVIDER.test(text) && S.words < 60 && !/\?/.test(text));
    const na = s.notes.split("\n").map(l => ANS.exec(l) ? l.replace(ANS, "").trim() : "").find(Boolean); S.noteAnswer = na || ""; S.media = s.items.some(i => i.media);
    S.inline = S.kind !== "a" ? S.paras.findIndex((r, k) => k && ANS.test(r.t) || INLINE_ANS.test(r.t)) : -1;
    return S;
  });
  const numQ = info.filter(S => S.num != null && S.kind !== "a").length, labelQ = info.filter(S => S.kind === "q").length, labelA = info.filter(S => S.kind === "a").length;
  const explicit = Math.max(numQ, labelQ) >= Math.max(3, info.length * 0.2);
  const out = []; let cur = null, extra = false;
  const body = (q, S) => {
    let paras = S.paras, an = S.anim;
    if (S.inline >= 0) {
      const r = paras[S.inline], m = ANS.exec(r.t) || INLINE_ANS.exec(r.t), at = m.index;
      if (at > 0) q.q.push(...paras.slice(0, S.inline), trim(cut(r, 0, at))); else q.q.push(...paras.slice(0, S.inline));
      q.a.push(...[trim(cut(r, at + m[0].length)), ...paras.slice(S.inline + 1)].filter(x => x.t)); paras = [];
    }
    q.q.push(...paras);
    const at = an.map(r => r.t).join(" ");
    if (an.length && q.q.length && words(at) <= 14 && !/\?/.test(at)) { q.hidden = an.map((r, k) => k ? r : strip(r, ANS)); q.hiddenPics = S.animPics; }
    else { q.q.push(...an); S.animPics.forEach(p => addPic(q.pics, p)); }
    S.pics.forEach(p => addPic(q.pics, p));
    q.media = q.media || S.media;
    if (S.noteAnswer) q.note = S.noteAnswer;
  };
  const answer = (q, S) => {
    const seen = bare(q.q.map(r => r.t).join(" ")), text = [...S.paras, ...S.anim].filter(r => !(bare(r.t).length > 12 && seen.includes(bare(r.t))) && !isUrl(r.t));
    if (q.a.length) q.why.push(...text); else q.a.push(...(PART.test((text[0] || rich()).t) && /^\s*(?:b|y|2|ii)\s*[.:)\-–]/i.test((text[1] || rich()).t) ? text : text.map((r, k) => k ? r : strip(strip(r, ANS), /^\s*a\s*[.:)]\s+/i))));
    [...S.pics, ...S.animPics].forEach(p => { if (!q.pics.includes(p)) addPic(q.answerPics, p); });
  };
  for (const S of info) {
    const has = S.paras.length || S.anim.length, all = bare(S.text), waiting = cur && !cur.a.length;
    if (S.divider) { extra = false; continue; }
    if (!has && !S.pics.length && !S.animPics.length) continue;
    // the question shown again, on its own before the answer or with the answer added
    const again = all.length > 25 && out.find(q => { const t = bare(q.q.map(r => r.t).join(" ")); return t.length > 25 && (t === all || all.startsWith(t) || all.endsWith(t)); });
    if (again && S.kind !== "q") { cur = again; extra = true; const more = all.length - bare(cur.q.map(r => r.t).join(" ")).length; if (more > 1 || S.kind === "a") answer(cur, S); else [...S.pics, ...S.animPics].forEach(p => { if (!cur.pics.some(x => x.path === p.path)) addPic(cur.answerPics, p); }); continue; }
    if (again) { cur = again; extra = false; continue; }
    if (S.kind === "a") {
      const q = S.num != null ? [...out].reverse().find(q => q.num === S.num) || cur : waiting ? cur : out.find(q => !q.a.length && q.num != null) || cur;
      if (q) { answer(q, S); cur = q; extra = true; }
      continue;
    }
    if (!has && S.num != null && S.kind !== "a" && !out.some(q => q.num === S.num)) { out.push(cur = newQ(S.num)); body(cur, S); extra = false; continue; }   // a number over a picture: the words come on the next slide
    if (S.num != null && cur && S.num === cur.num && !cur.q.length && has) { body(cur, S); continue; }
    if (!has) { if (cur) { if (waiting && labelA < 3 || !waiting) S.pics.forEach(p => addPic(cur.answerPics, p)); } continue; }
    const said = cur ? bare(cur.q.map(r => r.t).join(" ")) : "", same = cur && S.num != null && S.num === cur.num && !(S.lead && S.words >= 18 && said.length > 15 && !all.startsWith(said.slice(0, 30))), asks = /\?/.test(S.text);
    let isQ;
    if (S.kind === "q") isQ = !same;
    else if (S.num != null && S.lead !== undefined) isQ = !same || (cur.a.length > 0 && asks);
    else if (S.num != null) isQ = !same;
    else if (explicit) isQ = !waiting && asks && S.words > 6 && labelQ < info.length * 0.25 && numQ < info.length * 0.2;
    else isQ = asks || (!waiting && S.words >= 10);
    // numbered answers after all the questions
    if (isQ && S.num != null && S.kind !== "q" && !asks && S.words <= 12) { const q = out.find(q => q.num === S.num && !q.a.length); if (q && (q !== cur || out.length > 1)) { answer(q, S); cur = q; extra = true; continue; } }
    if (isQ && waiting && S.kind === "q" && S.num == null && cur.num == null && labelA >= 2) { body(cur, S); continue; }   // one question over two slides
    if (isQ) { out.push(cur = newQ(S.num)); body(cur, S); extra = false; continue; }
    if (!isQ && waiting && !S.kind && S.num == null && S.words >= 18 && cur.answerPics.length) { out.push(cur = newQ()); body(cur, S); extra = false; continue; }
    if (!cur) continue;
    if (same && S.kind === "q" && waiting) { if (S.words > 12 && !bare(cur.q.map(r => r.t).join(" ")).includes(all)) body(cur, S); else S.pics.filter(p => !cur.pics.some(x => x.path && x.path === p.path)).forEach(p => addPic(cur.pics, p)); cur.media = cur.media || S.media; continue; }
    if (waiting) { answer(cur, S); extra = true; }
    else if (extra && S.words > 8) cur.why.push(...S.paras);
  }
  for (const q of out) if (!q.a.length) { if (q.hidden) { q.a = q.hidden; q.hiddenPics.forEach(p => addPic(q.answerPics, p)); } else if (q.note) q.a = [rich(q.note)]; } else if (q.hidden) q.q.push(...q.hidden);
  const t = slides[0] && slides[0].items.filter(i => i.kind === "text"), top = t && t.find(i => i.title);
  return { items: out, title: top && info[0].num == null && !/\?/.test(info[0].text) ? top.paras.map(p => p.r.t).join(" ") : "" };
}

// ---------- last touches: options, answers split from their notes, other spellings ----------
const initials = s => s.replace(/\b(?:of|the|and|for|in|a|an)\b/gi, " ").split(/[\s-]+/).filter(Boolean).map(w => /^[IVX]+$|^\d+$/.test(w) ? w : w[0]).join("").toUpperCase();
const sameThing = (x, y) => { const s = t => t.replace(/[^A-Za-z0-9]/g, "").toUpperCase(); return s(x) === initials(y) || s(y) === initials(x) || (words(y) <= words(x) + 2 && ` ${bare(y)} `.includes(` ${bare(x)} `)); };
// "Ed Sullivan. Other inductees..." -> the answer, its other spellings, and what is left as an explanation
function oneAnswer(text, alts = [], why = []) {
  text = text.replace(/^[\s:\-–—]+/, "").replace(/\s+/g, " ");
  // "Ed Sullivan. Other inductees included..." is an answer and its explanation
  const m = /^(.{2,70}?[^\s.](?<!\b(?:Dr|Mr|Mrs|Ms|St|Sr|Jr|Prof|Gen|Col|Capt|Lt|Rev|No|vs|etc|[A-Z])))[.!]\s+(?=[A-Z"“'(])(.{12,})$/.exec(text);
  if (m) { text = m[1]; why.unshift(rich(m[2])); }
  text = text.replace(/(?<!\b(?:[A-Z]|Jr|Sr|Inc|Ltd|Co|etc))\.$/, "").trim();
  const p = /^(.{2,}?)\s*[([]([^()[\]]{2,})[)\]]\s*$/.exec(text);
  if (p) { const syn = /^(?:or|also|aka|a\.k\.a\.?|formerly|now|previously|accept)\b[\s:]*/i; if (syn.test(p[2]) || sameThing(p[1], p[2])) { alts.push(p[2].replace(syn, "")); text = p[1]; } else if (words(p[2]) > 2) { text = p[1]; why.unshift(rich(p[2][0].toUpperCase() + p[2].slice(1))); } }
  if (/\s\/\s|\w\/\s|\s\/\w/.test(text) || (/^[^/]{4,}\/[^/]{4,}$/.test(text) && !/\d\/\d/.test(text))) { const parts = text.split("/").map(s => s.trim()).filter(Boolean); if (parts.length > 1 && parts.every(s => words(s) <= 6)) { alts.push(...parts.slice(1)); text = parts[0]; } }
  else { const o = /^(.{2,40}?)\s+or\s+(.{2,40})$/.exec(text); if (o && words(text) <= 9 && !/^(?:either|whether)\b/i.test(text)) { alts.push(o[2]); text = o[1]; } }
  const c = /^([^,]{3,60}),\s+(?=[a-z])/.exec(text); if (c) alts.push(c[1]);
  return { text: text.replace(/\s*[-–—:;,]$/, ""), alts, why };
}
// the answers to a question that asks for several things: labelled "X - ..., Y - ...", or one short line for each thing asked
function partsOf(ls, q) {
  const take = (list, rest) => Object.assign(list.map(l => l.replace(PART, "").trim()).filter(Boolean).slice(0, 6), { rest });
  if (ls.length === 1 && ls[0].includes(";")) { const x = ls[0].split(";").map(s => s.trim()).filter(Boolean); if (x.length > 1 && (x.filter(s => PART.test(s)).length > 1 || asks(q) === x.length)) return take(x, []); }
  const lab = ls.map(l => PART.test(l));
  if (lab[0] && lab[1]) { let n = lab.indexOf(false); if (n < 0) n = ls.length; if (n === 2 && ls.length === 3 && words(ls[2]) <= 6 && asks(q) >= 3) n = 3; return take(ls.slice(0, n), ls.slice(n)); }
  const short = ls.findIndex(l => words(l) > 7 || WHY.test(l) || ALSO.test(l) || /^\(?or\b/i.test(l)), n = short < 0 ? ls.length : short;
  return n > 1 && n <= 6 && asks(q) === n ? take(ls.slice(0, n), ls.slice(n)) : null;
}
// how many things a question asks for: its question marks and "please" lines, or the unknowns in "Name X, Y and Z"
function asks(q) {
  const xyz = /\b(?:give|name|id|identify|what are|who are)\s+((?:[A-Z]\s*(?:,|and|&)\s*)+[A-Z])\b/i.exec(q), n = (q.match(/\?(?!\?)/g) || []).length + (q.match(/\bplease\s*[.!]/gi) || []).length;
  return Math.max(xyz ? xyz[1].match(/\b[A-Z]\b/g).length : 0, n);
}
function finish(raw, all) {
  const warn = []; let q = raw.q.filter(r => r.t.trim() && !isUrl(r.t)), a = raw.a.filter(r => r.t.trim()), why = [...raw.why], alts = raw.also.flatMap(t => t.split(/[,;/]|\bor\b/)).map(t => t.trim()).filter(Boolean);
  // most of the file has no marked answers: take a short last line, or what follows the question mark
  if (!a.length && all.filter(x => !x.a.length).length > all.length * 0.6) {
    const last = q[q.length - 1];
    if (q.length > 1 && words(last.t) <= 8 && !/\?/.test(last.t) && !OPTION.test(last.t) && (/\?/.test(q.slice(0, -1).map(r => r.t).join(" ")) || /^\s*(?:name|identify|id|give|which|what|who|where|when)\b/i.test(q[0].t))) { a = [last]; q = q.slice(0, -1); }
    else if (last) { const at = last.t.lastIndexOf("?"), tail = last.t.slice(at + 1).replace(/^[\s"”'’)\]\-–—:]+/, "").trim(); if (at > 5 && tail && words(tail) <= 8) { a = [rich(tail)]; q = [...q.slice(0, -1), trim(cut(last, 0, at + 1))]; } }
  }
  let text = "", parts = null;
  if (a.length) {
    let ls = a.filter(r => !isUrl(r.t)).map(r => r.t.replace(/^\s*[•●▪‣–-]\s+/, "").trim()).filter(Boolean);
    parts = partsOf(ls, join(q, "\n").t);
    if (parts) ls = [parts.shift(), ...parts.rest];
    text = ls.shift() || "";
    while (ls.length && (/^\(?\s*or\s*\)?$/i.test(ls[0]) || /^or\s+/i.test(ls[0]))) { const x = ls.shift().replace(/^\(?\s*or\s*\)?\s*/i, ""), v = x || ls.shift(); if (v) alts.push(...v.split("/").map(s => s.trim())); }
    if (ls.length && ALSO.test(ls[0])) alts.push(...ls.shift().replace(ALSO, "").split(/[,;/]/).map(s => s.trim()));
    why = [...ls.map(l => rich(l.replace(WHY, ""))), ...why];
    ({ text, alts, why } = oneAnswer(text, alts, why));
  }
  // multiple choice: an answer of "b" means the text of option b
  const opts = new Map(); for (const r of q) for (const l of lines(r)) { const m = OPTION.exec(l.t); if (m) opts.set(m[1].toLowerCase(), l.t.slice(m[0].length).trim()); }
  if (opts.size >= 2) { const m = /^[([]?(?:option\s*)?([a-e])[.)\]]?(?:\s*[:\-–]?\s+(.*))?$/i.exec(text), v = m && opts.get(m[1].toLowerCase()); if (v && (!m[2] || bare(m[2]) === bare(v))) { alts.push(m[1]); text = v; } }
  text = text.replace(/^["“'‘](.+)["”'’]$/, "$1");
  const Q = tidy(join(q.map(trim), "\n"));
  if (!text) warn.push("answer"); else if (words(text) > 9 || text.length > 70) warn.push("long");
  if (!Q.t) warn.push("question");
  if (raw.media) warn.push("media");
  // the form lists other spellings with commas between them, and marking ignores commas anyway
  const clean = (main, list) => { const seen = new Set([bare(main)]); return list.map(s => s.replace(/^["“'‘]|["”'’.]$/g, "").replace(/,/g, " ").replace(/\s+/g, " ").trim()).filter(s => { const k = bare(s); return k && !seen.has(k) && seen.add(k); }); };
  alts = clean(text, alts);
  if (parts) parts = [{ a: text, alts }, ...parts.map(p => { const x = oneAnswer(p); why = [...why, ...x.why]; return { a: x.text, alts: clean(x.text, x.alts) }; })].filter(p => p.a);
  if (parts && parts.length < 2) parts = null;
  return { q: Q.t, fmt: Q.f, a: text, alts, parts, why: tidy(join(why.filter(r => r.t.trim()).map(trim), "\n")).t.slice(0, WHY_MAX), pics: raw.pics, answerPics: raw.answerPics, warn };
}

export async function readQuizFile(file, onProgress = () => {}) {
  const head = new Uint8Array(await file.slice(0, 8).arrayBuffer()), sig = String.fromCharCode(...head), ext = (/\.([a-z0-9]+)$/i.exec(file.name) || ["", ""])[1].toLowerCase();
  let r;
  if (sig.startsWith("%PDF") || ext === "pdf") { const p = await readPdf(file, onProgress); r = p.slides ? fromSlides(p.slides) : fromFlow(p.flow); }
  else if (sig.startsWith("PK")) {
    if (!("DecompressionStream" in window)) fail("This browser is too old to open the file. Update it, or use a PDF.");
    const zip = await openZip(file);
    if (zip.files.has("word/document.xml")) r = fromFlow(await readWord(zip));
    else if (zip.files.has("ppt/presentation.xml")) r = fromSlides(await readSlides(zip, onProgress));
    else fail("Only Word, PDF and PowerPoint files can be read.");
  } else if (head[0] === 0xd0 && head[1] === 0xcf) {
    // the same wrapper holds the old .doc/.ppt formats and files locked with a password
    fail(/x$/.test(ext) ? "This file has a password. Save a copy without one and try again." : `This is the old .${ext || "doc"} format. Open it, choose Save As, pick .${/^pp|^pot/.test(ext) ? "pptx" : "docx"}, and upload that.`);
  } else fail("Only Word, PDF and PowerPoint files can be read.");
  const kept = r.items.filter(q => q.q.some(x => x.t.trim()) || q.pics.length);
  const items = kept.map(q => finish(q, kept));
  if (!items.length) fail("No questions were found in this file. Number the questions and put \"Answer:\" before each answer, then try again.");
  const name = file.name.replace(/\.[a-z0-9]+$/i, "").replace(/[_]+/g, " ").replace(/\s+/g, " ").trim();
  const t = (r.title || "").replace(/\s+/g, " ").trim();
  return { title: (t && t.length <= 60 && t.length > 3 && !DIVIDER.test(t) ? t : name).slice(0, 60), items };
}

// ---------- pictures ----------
async function bitmap(pic) {
  if (pic.pdf) {
    const page = await pic.pdf.getPage(pic.page), [x, y, w, h] = pic.box, sc = Math.min(4, 900 / Math.max(w, h));
    const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w * sc)); c.height = Math.max(1, Math.round(h * sc));
    await page.render({ canvasContext: c.getContext("2d"), viewport: page.getViewport({ scale: sc, offsetX: -x * sc, offsetY: -y * sc }) }).promise;
    return { src: c, w: c.width, h: c.height, box: [0, 0, c.width, c.height] };
  }
  const ext = pic.path.split(".").pop().toLowerCase(), raw = await pic.zip.blob(pic.path);
  if (!raw) throw new Error("missing picture");
  const blob = new Blob([raw], { type: ext === "svg" ? "image/svg+xml" : `image/${ext.replace("jpg", "jpeg")}` });
  let src, W, H;
  try { src = await createImageBitmap(blob); W = src.width; H = src.height; }
  catch (e) {
    const u = URL.createObjectURL(blob);
    try { src = new Image(); src.src = u; await src.decode(); W = src.naturalWidth || 800; H = src.naturalHeight || 600; } finally { setTimeout(() => URL.revokeObjectURL(u), 5000); }
  }
  const [l, t, r, b] = pic.crop || [0, 0, 1, 1];
  const out = { src, box: [l * W, t * H, (r - l) * W, (b - t) * H], w: (r - l) * W, h: (b - t) * H };
  if (!pic.covers) return out;
  const sc = Math.min(1, 1200 / Math.max(out.w, out.h)), c = document.createElement("canvas"), g = c.getContext("2d");
  c.width = Math.round(out.w * sc); c.height = Math.round(out.h * sc); g.drawImage(src, ...out.box, 0, 0, c.width, c.height);
  for (const v of pic.covers) {
    const at = [v.x * c.width, v.y * c.height, v.w * c.width, v.h * c.height];
    try { if (!v.pic) throw 0; const o = await bitmap({ ...v.pic, covers: null }); g.drawImage(o.src, ...o.box, ...at); }
    catch (e) { g.fillStyle = v.fill || "#8a8f9c"; g.fillRect(...at); }
  }
  return { src: c, w: c.width, h: c.height, box: [0, 0, c.width, c.height] };
}
// one picture per question on the site, so several are set side by side in neat rows
export async function picture(pics, side = 640, quality = 0.62) {
  const bs = []; for (const p of pics.slice(0, 9)) { try { bs.push(await bitmap(p)); } catch (e) { /* formats browsers can't show, such as EMF drawings */ } }
  if (!bs.length) return "";
  const per = bs.length <= 3 ? bs.length : bs.length === 4 ? 2 : 3, rows = [];
  for (let k = 0; k < bs.length; k += per) rows.push(bs.slice(k, k + per));
  const gap = bs.length > 1 ? 10 : 0, W = bs.length > 1 ? 900 : bs[0].w;
  const hs = rows.map(r => Math.min((W - gap * (r.length - 1)) / r.reduce((s, b) => s + b.w / b.h, 0), bs.length > 1 ? 520 : 1e9)), H = hs.reduce((s, h) => s + h, 0) + gap * (rows.length - 1);
  const sc = Math.min(1, (bs.length > 1 ? side * 1.25 : side) / Math.max(W, H)), c = document.createElement("canvas"), g = (c.width = Math.max(1, Math.round(W * sc)), c.height = Math.max(1, Math.round(H * sc)), c.getContext("2d"));
  g.imageSmoothingQuality = "high";
  let y = 0;
  rows.forEach((r, k) => {
    let x = (W - r.reduce((s, b) => s + b.w / b.h * hs[k], 0) - gap * (r.length - 1)) / 2;
    for (const b of r) { const w = b.w / b.h * hs[k]; g.drawImage(b.src, ...b.box, x * sc, y * sc, w * sc, hs[k] * sc); x += w + gap; }
    y += hs[k] + gap;
  });
  // see-through pictures get a backing they can be seen on: white, or dark when the drawing itself is white
  const px = g.getImageData(0, 0, c.width, c.height).data; let clear = 0, sum = 0, n = 0;
  for (let k = 0; k < px.length; k += 64) { if (px[k + 3] < 128) clear++; else { n++; sum += px[k] + px[k + 1] + px[k + 2]; } }
  g.globalCompositeOperation = "destination-over"; g.fillStyle = clear > n * 0.1 && n && sum / n > 690 ? "#23262f" : "#ffffff"; g.fillRect(0, 0, c.width, c.height);
  const u = c.toDataURL("image/webp", quality);
  return u.startsWith("data:image/webp") ? u : c.toDataURL("image/jpeg", quality + 0.05);
}
