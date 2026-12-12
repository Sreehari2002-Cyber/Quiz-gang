// Answer checking: forgiving on spelling, strict on numbers, aware of look-alike names.
export function norm(s) {
  s = String(s || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();
  s = s.replace(/&/g, " and ").replace(/\(.*?\)/g, " ").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
  if (s.startsWith("the ")) s = s.slice(4);
  return s;
}

export function lev(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (cur[j] < best) best = cur[j];
    }
    if (best > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

function allowed(len) {
  if (len <= 3) return 0;
  if (len <= 5) return 1;
  if (len <= 9) return 2;
  return 3;
}

function parseYear(s) {
  const t = String(s || "").toLowerCase().replace(/\s+/g, " ").trim();
  const m = t.match(/^(-)?\s*(?:ad\s*)?(\d{1,4})\s*(bc|bce|b\.c\.|b\.c\.e\.|ad|ce)?$/);
  if (!m) return null;
  let y = parseInt(m[2], 10);
  if (m[1] || (m[3] && m[3].startsWith("b"))) y = -y;
  return y;
}

// names: Set of normalized names of every answer in the bank (look-alike guard). May be null.
export function check(input, item, names) {
  const raw = String(input || "").trim();
  if (!raw) return false;
  if (item.k === "year") {
    const want = parseYear(item.alts[0]);
    const got = parseYear(raw);
    return want !== null && got === want;
  }
  const g = norm(raw);
  if (!g) return false;
  const alts = item.alts.map(norm).filter(Boolean);
  if (alts.includes(g)) return true;
  const gs = g.replace(/ /g, "");
  if (alts.some(a => a.replace(/ /g, "") === gs)) return true;
  // typed a different real place/person exactly (e.g. "Iraq" for "Iran"): wrong
  if (names && names.has(g)) return false;
  if (/^\d+$/.test(g)) return false;
  for (const a of alts) {
    if (/\d/.test(a)) continue;
    const max = allowed(a.length);
    if (max && lev(g, a, max) <= max) return true;
  }
  return false;
}
