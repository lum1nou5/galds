import { CAT_ORDER } from "./constants.js";

// House rule: no fish or seafood (shellfish allergy in the household). Whole words, case-insensitive.
const SEAFOOD = [
  "fish", "salmon", "tuna", "cod", "haddock", "trout", "herring", "mackerel", "sardine", "sardines",
  "anchovy", "anchovies", "sprat", "sprats", "šprotes", "siļķe", "siļķes", "lasis", "lasi", "zivs", "zivis", "zivju", "pollock",
  "hake", "tilapia", "pike", "perch", "carp", "eel", "caviar", "roe", "ikri", "shrimp", "shrimps", "prawn",
  "prawns", "garneles", "crab", "lobster", "crayfish", "vēži", "mussel", "mussels", "clam", "clams", "oyster", "oysters", "austeres",
  "scallop", "scallops", "squid", "kalmāri", "calamari", "octopus", "seafood", "jūras veltes", "surimi", "fish sauce", "bonito",
  "dashi", "worcestershire",
];
const seafoodRe = new RegExp(`(^|[^\\p{L}])(${SEAFOOD.join("|")})(?=$|[^\\p{L}])`, "iu");
export const mentionsSeafood = (text) => seafoodRe.test(String(text));
// The seafood word found in a text, or null.
export const seafoodHit = (text) => String(text).match(seafoodRe)?.[2] ?? null;

const FIELDS = {
  dinner: { veg: "boolean", batch: "boolean" },
  breakfast: { protein: "string" },
  snack: {},
};

// Returns a list of problems with one recipe (empty = OK).
export function recipeErrors(r, kind, where = r?.id ?? "recipe") {
  const errors = [];
  if (typeof r.id !== "string" || !/^[a-z0-9-_]+$/.test(r.id)) errors.push(`${where}: "id" must be lowercase letters, digits or dashes`);
  if (typeof r.name !== "string" || !r.name.trim()) errors.push(`${where}: missing "name"`);
  if (typeof r.time !== "number" || r.time < 0) errors.push(`${where}: "time" must be a number (minutes)`);
  for (const [k, type] of Object.entries(FIELDS[kind] || {})) {
    if (typeof r[k] !== type) errors.push(`${where}: "${k}" must be a ${type}`);
  }
  if (kind === "dinner" && r.protein !== undefined && typeof r.protein !== "string") errors.push(`${where}: "protein" must be a string like "~30 g"`);
  if (r.tags !== undefined && !Array.isArray(r.tags)) errors.push(`${where}: "tags" must be a list`);
  if (!Array.isArray(r.ingredients) || !r.ingredients.length) errors.push(`${where}: needs "ingredients"`);
  if (!Array.isArray(r.steps) || !r.steps.length || r.steps.some((s) => typeof s !== "string")) errors.push(`${where}: needs "steps"`);
  (r.ingredients || []).forEach((i) => {
    if (typeof i.n !== "string" || !i.n.trim() || typeof i.u !== "string" || !i.u.trim()) errors.push(`${where}: ingredient needs "n" and "u"`);
    if (typeof i.q !== "number" || !(i.q > 0)) errors.push(`${where}: "${i.n}" needs a positive number "q"`);
    if (!CAT_ORDER.includes(i.c)) errors.push(`${where}: "${i.n}" has unknown category "${i.c}" (use one of: ${CAT_ORDER.join(", ")})`);
  });
  const text = [r.name, ...(r.tags || []), ...(r.ingredients || []).map((i) => i.n), ...(r.steps || [])].join(" \n ");
  const hit = text.match(seafoodRe);
  if (hit) errors.push(`${where}: mentions "${hit[2]}" — no fish or seafood allowed`);
  return errors;
}

export function libraryErrors(recipes, kind, file) {
  const errors = [];
  const ids = new Set();
  recipes.forEach((r, idx) => {
    const where = `${file} #${idx + 1} (${r.id ?? "no id"})`;
    if (ids.has(r.id)) errors.push(`${where}: duplicate id "${r.id}"`);
    ids.add(r.id);
    errors.push(...recipeErrors(r, kind, where));
  });
  return errors;
}

// Same ingredient name must always use the same unit and category, or the list can't merge it.
export function consistencyErrors(libs) {
  const seen = {};
  const errors = [];
  libs.flat().forEach((r) =>
    r.ingredients.forEach((i) => {
      const sig = `${i.u}|${i.c}`;
      const lower = i.n.trim().toLowerCase();
      const prev = seen[lower];
      if (prev && prev.n !== i.n) errors.push(`"${i.n}" in ${r.id} and "${prev.n}" in ${prev.id} differ only by case`);
      if (prev && prev.sig !== sig)
        errors.push(`"${i.n}" is "${i.u}" / ${i.c} in ${r.id} but "${prev.sig.replace("|", "\" / ")} in ${prev.id}`);
      else if (!prev) seen[lower] = { sig, id: r.id, n: i.n };
    })
  );
  return errors;
}
