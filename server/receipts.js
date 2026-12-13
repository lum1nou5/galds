import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { ROOT, loadData, saveProducts, writeAtomic } from "./data.js";
import { STATE_DIR, updateState } from "./store.js";
import { parseReceipt, mergeReceipts, priceUpdates, purchaseSummary } from "../src/lib/receipts.js";
import { todayIso } from "../src/lib/week.js";

// Rimi receipts (e-veikals invoice PDFs) → what was bought, at what price (src/lib/receipts.js).
// The parsed receipts live in state/receipts.json on the Mac only; the phones get a small summary in the state.
const FILE = path.join(STATE_DIR, "receipts.json");
const run = promisify(execFile);

export const readReceipts = () => {
  try {
    return JSON.parse(fs.readFileSync(FILE, "utf8"));
  } catch {
    return [];
  }
};

// Text of each PDF, via macOS PDFKit (osascript). null for a file that isn't a readable PDF.
export async function pdfTexts(files) {
  if (!files.length) return [];
  const { stdout } = await run("osascript", ["-l", "JavaScript", path.join(ROOT, "server", "pdftext.jxa"), ...files], { maxBuffer: 50e6 });
  return JSON.parse(stdout);
}

// Imports receipts from PDF files: stores them, updates the prices of the products we know and the
// purchase summary. Returns what happened, for the app or the CLI to show.
export async function importReceiptFiles(files, names = files.map((f) => path.basename(f))) {
  const texts = await pdfTexts(files);
  const parsed = [];
  const skipped = [];
  texts.forEach((t, i) => {
    const r = t && parseReceipt(t);
    if (r) parsed.push(r);
    else skipped.push(names[i]);
  });
  if (!parsed.length) return { added: 0, parsed: 0, skipped, prices: [], total: readReceipts().length };
  const { receipts, added } = mergeReceipts(readReceipts(), parsed);
  fs.mkdirSync(STATE_DIR, { recursive: true });
  writeAtomic(FILE, JSON.stringify(receipts, null, 1));
  const products = loadData().products;
  const prices = priceUpdates(receipts, products);
  if (prices.length) {
    for (const u of prices) products[u.n] = { ...products[u.n], price: u.to };
    saveProducts(products);
  }
  const state = updateState((s, data) => ({ ...s, purchases: purchaseSummary(receipts, data.products, todayIso()) }));
  return { added, parsed: parsed.length, skipped, prices, total: receipts.length, usual: state.purchases?.usual.length || 0, state };
}

// From the app: PDFs sent as base64 ({ files: [{ name, data }] }), written to a private temp folder for PDFKit.
export async function importReceiptUploads(uploads) {
  const list = (Array.isArray(uploads) ? uploads : []).filter((f) => f && typeof f.data === "string").slice(0, 30);
  if (!list.length) throw new Error("No PDF files received");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "galds-receipts-"));
  try {
    const files = list.map((f, i) => {
      const file = path.join(dir, `${i}-${String(f.name || "receipt").replace(/[^\w.-]/g, "_").slice(0, 60)}.pdf`);
      fs.writeFileSync(file, Buffer.from(f.data, "base64"));
      return file;
    });
    return await importReceiptFiles(files, list.map((f) => String(f.name || "receipt.pdf").slice(0, 80)));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// Recomputes the summary from the stored receipts (e.g. at startup, after the product map changed).
export function refreshPurchases() {
  const receipts = readReceipts();
  if (!receipts.length) return null;
  return updateState((s, data) => ({ ...s, purchases: purchaseSummary(receipts, data.products, todayIso()) })).purchases;
}
