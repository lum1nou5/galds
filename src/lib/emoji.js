// Emoji for ingredients and grocery categories. Per-ingredient emoji live in products.json
// ("emoji"); anything without one falls back to its category's emoji.
export const CAT_EMOJI = {
  Produce: "🥬",
  "Meat & poultry": "🥩",
  "Dairy & eggs": "🥛",
  Bakery: "🍞",
  Frozen: "❄️",
  Pantry: "🥫",
};

export const emojiFor = (ing, products = {}) => products[ing.n]?.emoji || CAT_EMOJI[ing.c] || "🍽️";
