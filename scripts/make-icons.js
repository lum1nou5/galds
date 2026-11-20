// Renders the app icon (scripts/icon.svg) to the PNGs in public/ with headless Chrome.
// Run after editing the SVG: node scripts/make-icons.js
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const svg = path.join(here, "icon.svg");
const pub = path.join(here, "..", "public");
const CHROME = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
if (!fs.existsSync(CHROME)) throw new Error(`Chrome not found at ${CHROME} (set CHROME=...)`);

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "galds-icons-"));
for (const [file, size] of [["icon-192.png", 192], ["icon-512.png", 512], ["apple-touch-icon.png", 180]]) {
  const html = path.join(tmp, `${size}.html`);
  fs.writeFileSync(html, `<!doctype html><body style="margin:0"><img src="file://${svg}" style="width:${size}px;height:${size}px;display:block">`);
  execFileSync(CHROME, [
    "--headless=new", "--disable-gpu", "--hide-scrollbars", "--force-device-scale-factor=1", "--allow-file-access-from-files",
    `--window-size=${size},${size}`, `--screenshot=${path.join(pub, file)}`, `file://${html}`,
  ], { stdio: "ignore" });
}
fs.copyFileSync(svg, path.join(pub, "icon.svg"));
fs.rmSync(tmp, { recursive: true, force: true });
console.log("icons written to public/");
