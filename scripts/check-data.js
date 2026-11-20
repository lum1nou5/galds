// Validates src/data/*.json. Run with `npm run check-data` (also runs before `npm run build`).
import { loadData } from "../server/data.js";
import { libraryErrors, consistencyErrors } from "../src/lib/validate.js";

const data = loadData();
const errors = [
  ...libraryErrors(data.dinners, "dinner", "dinners.json"),
  ...libraryErrors(data.breakfasts, "breakfast", "breakfasts.json"),
  ...libraryErrors(data.snacks, "snack", "snacks.json"),
  ...consistencyErrors([data.dinners, data.breakfasts, data.snacks]),
];

if (errors.length) {
  console.error(errors.map((e) => `✗ ${e}`).join("\n"));
  process.exit(1);
}
console.log(`✓ ${data.dinners.length} dinners, ${data.breakfasts.length} breakfasts, ${data.snacks.length} snacks, ${Object.keys(data.products).length} products — data OK`);
