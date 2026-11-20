export const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export const CAT_ORDER = ["Produce", "Meat & poultry", "Dairy & eggs", "Bakery", "Frozen", "Pantry"];
export const MEALS = ["dinner", "breakfast", "snack"];
export const TZ = "Europe/Riga";

export const fmtQty = (q) => String(Math.round(q * 10) / 10);
export const ingKey = (ing) => `${ing.n}__${ing.u}`;
