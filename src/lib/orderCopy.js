// Titles for an order that failed. An email that never left is not a cart that failed to fill.
export function orderFailureCopy(message = "") {
  const email = /email|assistant|gmail/i.test(String(message));
  return email
    ? { title: "The list didn't send", bar: "Tap to send again" }
    : { title: "Cart not filled", bar: "Tap to send again" };
}

// List display only. The exported rimi-list.txt keeps the stored spelling.
export function displayName(n) {
  const s = String(n ?? "").trim();
  if (!s) return s;
  return s.replace(/^\p{Ll}/u, (ch) => ch.toUpperCase());
}
