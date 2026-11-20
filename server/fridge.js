import { z } from "zod";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { CAT_ORDER } from "../src/lib/constants.js";
import { parseWithClaude, ScanError, IMAGE_TYPES } from "./scan.js";

// Reads 1–3 photos of the fridge (and shelves) with Claude and estimates what food is left, in the
// recipe library's own names and units, so leftovers can come off next week's Rimi list.
// The user reviews the result in the app before anything is saved; photos are not stored.

const UNITS = ["g", "ml", "pcs", "tbsp", "tsp", "bunch", "cloves", "slices", "stalks", "sachet"];

const FridgeScan = z.object({
  showsFood: z.boolean(),
  items: z.array(
    z.object({
      name: z.string(),
      inLibrary: z.boolean(),
      qty: z.number(),
      unit: z.enum(UNITS),
      category: z.enum(CAT_ORDER),
      confidence: z.enum(["high", "medium", "low"]),
      useSoon: z.boolean(),
      note: z.string(),
    })
  ),
  notes: z.array(z.string()),
});

const SYSTEM = `You look at photos of a household's fridge (sometimes also shelves or a pantry) and estimate what food is left, so a weekly meal planner can buy less. The household is in Riga, Latvia; labels are often Latvian. A person reviews your list before it is used.

- List each food item you can see, once, even across several photos of the same fridge. Merge duplicates.
- name: when the item matches an ingredient in the library list below, use exactly that name and its unit (inLibrary: true). Otherwise use a short plain English name (inLibrary: false) with a sensible unit.
- qty: your best estimate of what is LEFT, not the pack size, in that unit. A half-empty 400 g tub of cottage cheese is about 200 g; a carton that feels light is a guess, so say so with confidence "low". Count pieces for pcs items (eggs, peppers, onions).
- confidence: "high" when the amount is clear (unopened pack with a visible size, countable pieces), "medium" for reasonable estimates, "low" when you can barely see it or the amount is a guess.
- useSoon: true for things that look like they should be used in the next day or two (wilting greens, opened cream, cooked leftovers).
- note: a few words where useful, e.g. "opened", "about half left", "on the door shelf", "cooked leftovers". Empty otherwise.
- Include cooked leftovers (e.g. a container of soup) as inLibrary: false items with a note.
- Skip condiments that are always at home unless they are in the library list, and skip non-food items.
- Don't invent items you can't see. If something might be there but is hidden, mention it in notes instead.
- showsFood: false if the photos don't show a fridge or food at all.
- notes: short remarks for the reviewer (blurry areas, closed containers you couldn't see into). Empty if none.`;

export async function scanFridge({ images, data, planned = [] }) {
  if (!Array.isArray(images) || !images.length || images.length > 3) throw new ScanError("Send one to three photos.");
  for (const im of images) {
    if (!IMAGE_TYPES.includes(im?.mediaType) || typeof im?.image !== "string" || !im.image) throw new ScanError("Send the photos as JPEG, PNG or WebP images.");
  }

  const library = new Map();
  [...data.dinners, ...data.breakfasts, ...data.snacks].forEach((r) => r.ingredients.forEach((i) => library.set(i.n, i)));
  const libraryList = [...library.values()].sort((a, b) => a.n.localeCompare(b.n)).map((i) => `${i.n} (${i.u}, ${i.c})`).join("\n");
  const plannedList = planned.length ? `\n\nNext week's shopping list needs these, so estimate them most carefully if you see them:\n${planned.join(", ")}` : "";

  const response = await parseWithClaude({
    max_tokens: 16000,
    output_config: { effort: "high", format: betaZodOutputFormat(FridgeScan) },
    system: `${SYSTEM}\n\nLibrary ingredients (name, unit, category):\n${libraryList}`,
    messages: [
      {
        role: "user",
        content: [
          ...images.map((im) => ({ type: "image", source: { type: "base64", media_type: im.mediaType, data: im.image } })),
          { type: "text", text: `What food is left in ${images.length > 1 ? "these photos" : "this photo"}?${plannedList}` },
        ],
      },
    ],
  });

  if (response.stop_reason === "refusal") throw new ScanError("Claude declined to read these photos.", 422);
  if (response.stop_reason === "max_tokens") throw new ScanError("Too much to read in one go. Try fewer photos.", 422);
  const scan = response.parsed_output;
  if (!scan) throw new ScanError("Claude's answer couldn't be read. Try again.", 502);
  if (!scan.showsFood) throw new ScanError("Those photos don't seem to show a fridge or food.", 422);

  // Library items must use the library's unit so they can be subtracted from the list; anything else is shown as "also seen".
  const items = [];
  const unmatched = [];
  for (const it of scan.items) {
    const lib = library.get(it.name);
    if (it.inLibrary && lib && lib.u === it.unit && it.qty > 0) {
      const dup = items.find((x) => x.n === lib.n);
      if (dup) {
        dup.seen += it.qty;
        continue;
      }
      items.push({ n: lib.n, u: lib.u, c: lib.c, seen: it.qty, confidence: it.confidence, useSoon: it.useSoon, note: it.note });
    } else {
      unmatched.push({ name: it.name, note: [it.qty > 0 ? `~${it.qty} ${it.unit}` : "", it.note].filter(Boolean).join(", ") });
    }
  }
  return { items, unmatched, notes: scan.notes, usage: { input: response.usage.input_tokens, output: response.usage.output_tokens } };
}
