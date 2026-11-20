import fs from "node:fs";
import path from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { CAT_ORDER } from "../src/lib/constants.js";
import { STATE_DIR } from "./store.js";

// Reads a photo of a recipe (often handwritten, Latvian or English) with Claude and returns
// a draft for the "Add a recipe" form. The user reviews and saves it; nothing is stored here.

const UNITS = ["g", "ml", "pcs", "tbsp", "tsp", "bunch", "cloves", "slices", "stalks", "sachet"];

const RecipeDraft = z.object({
  isRecipe: z.boolean(),
  kind: z.enum(["dinner", "breakfast", "snack"]),
  name: z.string(),
  time: z.number(),
  servings: z.number(),
  veg: z.boolean(),
  batch: z.boolean(),
  protein: z.string(),
  tags: z.array(z.string()),
  ingredients: z.array(z.object({ n: z.string(), q: z.number(), u: z.enum(UNITS), c: z.enum(CAT_ORDER) })),
  steps: z.array(z.string()),
  containsSeafood: z.boolean(),
  notes: z.array(z.string()),
});

const SYSTEM = `You turn a photo of a recipe into a structured draft for a household meal planner in Latvia. The photos are often handwritten family recipes in Latvian, sometimes English. A person reviews your draft before it is saved.

- Transcribe faithfully. Don't invent ingredients or steps. Where handwriting is unclear, give your best reading and mention it in notes.
- name: keep the recipe's original name (Latvian if it is Latvian).
- steps: short English sentences, one action each, translated where needed.
- servings: how many the recipe makes as written; quantities are for that many servings (the app rescales later). If it isn't stated, estimate and say so in notes.
- Units: use only g, ml, pcs, tbsp, tsp, bunch, cloves, slices, stalks, sachet. Convert others (kg to g, l to ml, a glass/glāze ≈ 200 ml, ēdamkarote = tbsp, tējkarote = tsp) and mention conversions that involved a guess in notes.
- When an ingredient matches one in the library list below, use exactly that name, unit and category, converting the quantity. Otherwise use a plain English name with a sensible unit and category.
- Leave out salt, ground pepper and water.
- kind: "dinner" unless it is clearly a breakfast, or a grab-and-go snack eaten on the move.
- veg: true only if there is no meat, poultry or fish. batch: true if it keeps well for 2–3 days (stews, soups, sauces, bakes).
- protein: for breakfasts and dinners, an estimate per serving like "~20 g"; for snacks "".
- time: total minutes, estimated if not stated.
- containsSeafood: true if any fish or seafood appears, including hidden sources such as anchovies or fish sauce. The household has a shellfish allergy, so flag it rather than dropping the ingredient.
- isRecipe: false if the photo doesn't show a recipe; then leave the other fields minimal.
- notes: short remarks for the reviewer (assumptions, unreadable parts, conversions). Empty if none.`;

// Settings come from the environment or from state/secrets.env, read on every request so
// changes need no restart. ANTHROPIC_WORKSPACE_ID is only needed for user-level keys
// (sk-ant-usr-…) that aren't tied to a workspace.
export function secret(name) {
  if (process.env[name]) return process.env[name];
  try {
    const text = fs.readFileSync(path.join(STATE_DIR, "secrets.env"), "utf8");
    const m = text.match(new RegExp(`^\\s*${name}\\s*=\\s*"?([^"\\s]+)"?`, "m"));
    return m ? m[1] : null;
  } catch {
    return null;
  }
}

export class ScanError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}


export const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];

// One structured-output call to Claude Opus 5.5 (refusals fall back server-side), with the API's
// errors turned into messages the phone can show.
export async function parseWithClaude(params) {
  const key = secret("ANTHROPIC_API_KEY");
  const workspace = secret("ANTHROPIC_WORKSPACE_ID");
  if (!key) throw new ScanError("Reading photos needs an Anthropic API key on the Mac. See “Recipe photos” in SETUP.md.", 503);
  const client = new Anthropic({ apiKey: key, defaultHeaders: workspace ? { "anthropic-workspace-id": workspace } : undefined });
  try {
    return await client.beta.messages.parse({ model: "claude-opus-5-5", betas: ["server-side-fallback-2026-07-01"], fallbacks: "default", ...params });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) throw new ScanError("The Anthropic API key on the Mac was rejected. Check state/secrets.env.", 502);
    if (e instanceof Anthropic.RateLimitError) throw new ScanError("Claude is busy right now. Try again in a minute.", 503);
    if (e instanceof Anthropic.BadRequestError && /workspace/i.test(e.message))
      throw new ScanError("This API key isn't tied to a workspace. Add ANTHROPIC_WORKSPACE_ID to state/secrets.env, or use a workspace key. See SETUP.md.", 502);
    if (e instanceof Anthropic.BadRequestError) throw new ScanError(`Claude couldn't take this photo: ${e.message}`, 400);
    if (e instanceof Anthropic.APIError) throw new ScanError(`Claude API error (${e.status}). Try again.`, 502);
    throw new ScanError("Couldn't reach Claude from the Mac. Check its internet connection.", 502);
  }
}

export async function scanRecipe({ image, mediaType, data }) {
  if (!IMAGE_TYPES.includes(mediaType) || typeof image !== "string" || !image) {
    throw new ScanError("Send the photo as a JPEG, PNG or WebP image.");
  }

  const library = new Map();
  [...data.dinners, ...data.breakfasts, ...data.snacks].forEach((r) => r.ingredients.forEach((i) => library.set(i.n, `${i.n} (${i.u}, ${i.c})`)));
  const libraryList = [...library.keys()].sort().map((n) => library.get(n)).join("\n");

  const response = await parseWithClaude({
    max_tokens: 16000,
    output_config: { effort: "high", format: betaZodOutputFormat(RecipeDraft) },
    system: `${SYSTEM}\n\nLibrary ingredients (name, unit, category):\n${libraryList}`,
    messages: [
      {
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: mediaType, data: image } },
          { type: "text", text: "Read this recipe." },
        ],
      },
    ],
  });

  if (response.stop_reason === "refusal") throw new ScanError("Claude declined to read this photo.", 422);
  if (response.stop_reason === "max_tokens") throw new ScanError("The recipe was too long to read in one go.", 422);
  const draft = response.parsed_output;
  if (!draft) throw new ScanError("Claude's answer couldn't be read. Try again.", 502);
  if (!draft.isRecipe) throw new ScanError("That photo doesn't look like a recipe.", 422);
  return { draft, usage: { input: response.usage.input_tokens, output: response.usage.output_tokens } };
}
