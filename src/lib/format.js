// Writes recipe and product JSON in the hand-editable layout used in src/data:
// one recipe per block, one ingredient / step per line, one product per line.

const val = (v) => (Array.isArray(v) ? `[${v.map((x) => JSON.stringify(x)).join(", ")}]` : JSON.stringify(v));

export function formatRecipes(recipes) {
  const out = recipes.map((r) => {
    const { ingredients, steps, ...meta } = r;
    const metaLines = Object.entries(meta).map(([k, v]) => `    ${JSON.stringify(k)}: ${val(v)}`);
    const ing = ingredients.map((i) => `      { "n": ${JSON.stringify(i.n)}, "q": ${i.q}, "u": ${JSON.stringify(i.u)}, "c": ${JSON.stringify(i.c)} }`);
    const st = steps.map((s) => `      ${JSON.stringify(s)}`);
    return `  {\n${metaLines.join(",\n")},\n    "ingredients": [\n${ing.join(",\n")}\n    ],\n    "steps": [\n${st.join(",\n")}\n    ]\n  }`;
  });
  return `[\n${out.join(",\n")}\n]\n`;
}

export function formatProducts(products) {
  const keys = Object.keys(products).sort((a, b) => a.localeCompare(b));
  const lines = keys.map((k) => {
    const fields = Object.entries(products[k]).map(([f, v]) => `${JSON.stringify(f)}: ${JSON.stringify(v)}`);
    return `  ${JSON.stringify(k)}: { ${fields.join(", ")} }`;
  });
  return `{\n${lines.join(",\n")}\n}\n`;
}
