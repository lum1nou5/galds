import { pickupAdvice } from "./pickup.js";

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

const fmtDate = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

// A short note to tofu after a yes or a no. It is not the shopping list, and it does not pay or book.
export function buildSlotAnswerMail({ yes, pickup, now = new Date() }) {
  const stop = "Do not pay. Do not place the order. Never press Apmaksāt, Pasūtīt, or Maksāt.";
  if (!yes) {
    return ["lum1nou5 said no.", "Do not reserve a pickup slot.", stop, ""].join("\n");
  }
  if (!pickup || pickup.status !== "book") {
    const why = pickup?.reason ? ` (${pickup.reason})` : "";
    return [`lum1nou5 said yes, but there is no slot to reserve this time${why}.`, "Do not reserve a pickup slot.", stop, ""].join("\n");
  }
  const advice = pickupAdvice(pickup, now);
  const when = fmtDate(pickup.date);
  if (advice.advice === "past" || advice.advice === "started") {
    return [
      `lum1nou5 said yes. The suggested window on ${when} has passed.`,
      "Reserve the earliest remaining Rimi Drive slot that day, never before 12:00. If none is left, say so and do not reserve one.",
      `Reserve one slot only. ${stop}`,
      "",
    ].join("\n");
  }
  const busy = pickup.busy?.length ? ` Avoid these busy times: ${pickup.busy.join(", ")}.` : "";
  return [
    `lum1nou5 said yes. Reserve one Rimi Drive slot on ${when} between ${pickup.from} and ${pickup.to}, never before 12:00.${busy}`,
    "14:00–18:00 is preferred when you still have a choice.",
    `Reserve one slot only. ${stop}`,
    "",
  ].join("\n");
}
