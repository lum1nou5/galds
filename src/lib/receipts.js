// Rimi receipts (the e-veikals invoice PDFs, as text): what was really bought, at what price.
// Pure logic shared by the server (Settings → Rimi receipts) and the CLI (`galds receipts <pdf…>`).
// Only the order number, date, total and product lines are kept — never the name or address on the invoice.

const num = (s) => Number(String(s).replace(/\s/g, "").replace(",", "."));

// A product line: "110 Vājpiena biezpiens Valmiera 0,5% 180g 2 GAB 0,00 € 0,62 € 21 % 0,75 € 1,50 €"
// (line no., name, quantity, unit, Mans Rimi nauda, price without VAT, VAT, final price with VAT, line total).
// The final price already includes every discount. Long names wrap onto the next line.
const LINE_END = /\s([\d,]+)\s+(GAB|KG)\s+-?[\d,]+ €\s+-?[\d,]+ €\s+(?:\d+ %|-)\s+(-?[\d,]+) €\s+(-?[\d,]+) €\s*$/;
const LINE_START = /^(\d{1,7})\s+(\S.*)$/;
// Not groceries: bottle deposit, picking and delivery fees.
const NOT_FOOD = /^(Depozīta maksa|Komplektēšanas maksa|E-veikala piegādes maksa)/i;

export function parseReceipt(text) {
  const t = String(text || "");
  const orderNo = /Pasūtījuma nr\.:\s*(\d+)/.exec(t)?.[1] || null;
  const invoiceNo = /Rēķins nr\.:\s*(\d+)/.exec(t)?.[1] || null;
  const d = /Datums:\s*(\d\d)\.(\d\d)\.(\d{4})/.exec(t);
  const date = d ? `${d[3]}-${d[2]}-${d[1]}` : null;
  const totalM = /^[ \t]*(\d[\d ]*,\d\d) €[ \t]*\n\s*Rēķina kopsumma:/m.exec(t);
  const fee = /Komplektēšanas maksa[^\n]*?(-?[\d,]+) €\s*$/m.exec(t);
  const lines = [];
  const rows = t.split("\n").map((l) => l.trim());
  for (let i = 0; i < rows.length; i++) {
    let row = rows[i];
    const start = LINE_START.exec(row);
    if (!start) continue;
    let end = LINE_END.exec(row);
    // Wrapped name: the quantity and prices are on the next line.
    if (!end && rows[i + 1] && !LINE_START.exec(rows[i + 1]) && LINE_END.exec(` ${rows[i + 1]}`)) {
      row = `${row} ${rows[i + 1]}`;
      end = LINE_END.exec(row);
      i++;
    }
    if (!end) continue;
    const name = row.slice(start[1].length, end.index).trim().replace(/\s+,/g, ",").replace(/\s{2,}/g, " ");
    if (!name || NOT_FOOD.test(name)) continue;
    lines.push({ name, qty: num(end[1]), unit: end[2] === "KG" ? "kg" : "pcs", price: num(end[3]), total: num(end[4]) });
  }
  if (!date || !lines.length) return null;
  return { orderNo, invoiceNo, date, total: totalM ? num(totalM[1]) : null, fee: fee ? num(fee[1]) : null, lines };
}

// Receipt names are cut at ~40 characters ("Šķiņķis Selection by Rimi vītināts, šķēl"), so match on prefixes.
export const normName = (s) =>
  String(s || "")
    .toLowerCase()
    .replace(/[.,;:()"'„“/\\-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
const sameProduct = (a, b) => {
  const x = normName(a);
  const y = normName(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  return short.length >= 12 && long.startsWith(short);
};

// Which library ingredient a receipt line is, by the products we know: the usual product first, then the
// accepted alternatives and favourites. Returns { n, how: "product" | "preferred" | "favourite" } or null.
export function matchIngredient(name, products) {
  for (const [n, p] of Object.entries(products || {})) if (p.product && sameProduct(name, p.product)) return { n, how: "product" };
  for (const [n, p] of Object.entries(products || {})) if ((p.preferred || []).some((x) => sameProduct(name, x.name))) return { n, how: "preferred" };
  // Favourites may carry the name as Rimi prints it (`rimi`), next to the everyday name we gave them.
  for (const [n, p] of Object.entries(products || {})) if ((p.favourites || []).some((x) => sameProduct(name, x.name) || sameProduct(name, x.rimi))) return { n, how: "favourite" };
  return null;
}

const byDate = (a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0);

// Adds receipts to the stored list, one per order (a re-imported invoice replaces its earlier copy).
export function mergeReceipts(stored, incoming) {
  const key = (r) => r.orderNo || r.invoiceNo || `${r.date}:${r.total}`;
  const map = new Map((stored || []).map((r) => [key(r), r]));
  let added = 0;
  for (const r of incoming) {
    if (!map.has(key(r))) added++;
    map.set(key(r), r);
  }
  return { receipts: [...map.values()].sort(byDate), added };
}

const round2 = (x) => Math.round(x * 100) / 100;

// Prices paid last time, for the products we know. Only the usual product's price changes, and only when
// the units agree (loose produce is priced per kg, everything else per pack).
export function priceUpdates(receipts, products) {
  const latest = {};
  for (const r of [...receipts].sort(byDate)) {
    for (const l of r.lines) {
      const m = matchIngredient(l.name, products);
      if (m?.how !== "product") continue;
      const p = products[m.n];
      if (!!p.loose !== (l.unit === "kg")) continue;
      latest[m.n] = { price: l.price, date: r.date };
    }
  }
  return Object.entries(latest)
    .filter(([n, x]) => products[n].price !== x.price && x.price > 0)
    .map(([n, x]) => ({ n, from: products[n].price ?? null, to: x.price, date: x.date }));
}

// Category for something no recipe uses, from its Latvian name (good enough for the list's sections).
const CATS = [
  [/saldēt|sasaldēt|saldējum/i, "Frozen"],
  [/maize|tortilj|kruasān|maizīt|bulciņ|polārmaize|sausmaiz/i, "Bakery"],
  [/jogurt|biezp|siers|siera|piens|kefīr|krējum|sviest|skyr|olas|pudiņ|kārums|mozzarella/i, "Dairy & eggs"],
  [/gaļa|fileja|filejas|cāļ|tītar|liellop|šķiņķ|desa|desiņ|cīsiņ/i, "Meat & poultry"],
  [/āboli|banān|laim|citron|avokado|kartupeļ|gurķ|tomāt|paprik|sīpol|burkān|spināt|dilles|pētersīļ|salāti|redīs|vīnog|mellen|nektarīn|bumbier|ķirši|zemenes|brokoļ|ziedkāpost|cukini|ķiplok|arbūz|apelsīn|mango/i, "Produce"],
];
export const guessCategory = (name) => CATS.find(([re]) => re.test(name))?.[1] || "Pantry";

// Things bought again and again, from the last `window` orders: how often, how much, last price, and the library
// ingredient they are (if any). These become one-tap "usual buys" on the list.
export function usualBuys(receipts, products, { window = 12, minShare = 0.25, minTimes = 3 } = {}) {
  const recent = [...receipts].sort(byDate).slice(-window);
  if (!recent.length) return [];
  const groups = new Map();
  for (const r of recent) {
    const seen = new Set();
    for (const l of r.lines) {
      const m = matchIngredient(l.name, products);
      // Variants of one ingredient (two chicken packs, two carrots) count together.
      const key = m ? `ing:${m.n}` : `name:${normName(l.name)}`;
      const g = groups.get(key) || { key, n: m?.n || null, name: l.name, times: 0, qtyByUnit: {}, ordersByUnit: {}, last: null };
      if (!seen.has(key)) {
        g.times++;
        seen.add(key);
      }
      if (!seen.has(`${key}|${l.unit}`)) {
        g.ordersByUnit[l.unit] = (g.ordersByUnit[l.unit] || 0) + 1;
        seen.add(`${key}|${l.unit}`);
      }
      g.qtyByUnit[l.unit] = (g.qtyByUnit[l.unit] || 0) + l.qty;
      g.last = { name: l.name, price: l.price, unit: l.unit, date: r.date };
      groups.set(key, g);
    }
  }
  const need = Math.max(minTimes, Math.ceil(recent.length * minShare));
  return [...groups.values()]
    .filter((g) => g.times >= need)
    .map((g) => {
      // Bought both loose and packed (cucumbers, carrots): go by the way it was bought more often.
      const unit = (g.ordersByUnit.kg || 0) > (g.ordersByUnit.pcs || 0) ? "kg" : "pcs";
      const per = (g.qtyByUnit[unit] || 0) / g.ordersByUnit[unit]; // a typical order's amount
      return { key: g.key, n: g.n, name: g.last.name, times: g.times, of: recent.length, per: Math.round(per * 1000) / 1000, unit, price: g.last.price, date: g.last.date };
    })
    .sort((a, b) => b.times - a.times || a.name.localeCompare(b.name));
}

// How much of a library ingredient one typical purchase is, in the recipe's unit (for adding it to a list).
export function usualAmount(u, ing, products) {
  if (!u.n)
    return {
      n: shortName(u.name),
      q: u.unit === "kg" ? Math.max(0.1, Math.round(u.per * 10) / 10) : Math.max(1, Math.round(u.per)),
      u: u.unit === "kg" ? "kg" : "pcs",
      c: guessCategory(u.name),
      p: u.name,
      price: u.price,
    };
  const p = products[u.n] || {};
  const unitOf = ing?.u || (p.loose ? "pcs" : "pcs");
  let q;
  if (u.unit === "kg" && p.loose && p.pieceKg && unitOf === "pcs") q = Math.max(1, Math.round(u.per / p.pieceKg));
  else if (u.unit === "pcs" && p.packQty) q = Math.max(1, Math.round(u.per)) * p.packQty;
  else q = Math.max(1, Math.round(u.per));
  return { n: u.n, q, u: unitOf, c: ing?.c || guessCategory(u.name) };
}

// What the app keeps in the state (small, synced to the phones): spend per order and the usual buys.
export function purchaseSummary(receipts, products, today) {
  const sorted = [...receipts].sort(byDate);
  return {
    updatedAt: today,
    orders: sorted.slice(-26).map((r) => ({ date: r.date, total: r.total, items: r.lines.length })),
    usual: usualBuys(sorted, products),
  };
}

// Typical weekly spend: the median order of the last few (one big party order doesn't skew it).
export function typicalSpend(orders, last = 8) {
  const totals = (orders || []).slice(-last).map((o) => o.total).filter((x) => typeof x === "number");
  if (!totals.length) return null;
  const s = [...totals].sort((a, b) => a - b);
  const mid = s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
  return { median: round2(mid), min: s[0], max: s[s.length - 1], n: s.length };
}

// A receipt name made readable for a chip: abbreviated prefixes ("Gāz.dzēr.") dropped, at most five words.
export function shortName(name) {
  const words = String(name || "").split(/\s+/).filter(Boolean);
  while (words.length > 1 && /^[^\s]*\.[^\s]*\.$|^[^\s]+\.[^\s]+\.?$/.test(words[0]) && !/\d/.test(words[0])) words.shift();
  return words.slice(0, 5).join(" ").replace(/[,.;:]+$/, "");
}
