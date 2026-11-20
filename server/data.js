import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { formatRecipes, formatProducts } from "../src/lib/format.js";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA_DIR = path.join(ROOT, "src", "data");
const FILES = { dinners: "dinners.json", breakfasts: "breakfasts.json", snacks: "snacks.json", products: "products.json" };
export const KIND_FILE = { dinner: "dinners", breakfast: "breakfasts", snack: "snacks" };

const readJson = (file) => JSON.parse(fs.readFileSync(path.join(DATA_DIR, file), "utf8"));

const writeAtomic = (file, text) => {
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
};

// Read fresh on every call so hand edits show up without restarting anything.
export const loadData = () => Object.fromEntries(Object.entries(FILES).map(([k, f]) => [k, readJson(f)]));

export const saveLibrary = (key, recipes) => writeAtomic(path.join(DATA_DIR, FILES[key]), formatRecipes(recipes));
export const saveProducts = (products) => writeAtomic(path.join(DATA_DIR, FILES.products), formatProducts(products));
export { writeAtomic };
