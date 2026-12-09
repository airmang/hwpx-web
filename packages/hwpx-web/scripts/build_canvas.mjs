// Build the chat-driven Canvas starter:
//   dist/canvas/start.html          release page (imports hwpx-web from jsdelivr npm)
//   dist/canvas/start.prompt.txt    what a teacher pastes into Gemini (Canvas on)
//   dist/canvas/start.inline.html   same page with the library pasted in (tests before publishing;
//                                   hwpx-school files come from jsdelivr gh@commit)
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const pkg = join(dirname(fileURLToPath(import.meta.url)), "..");
const appsDir = join(pkg, "..", "..", "apps", "canvas");
const out = join(pkg, "..", "..", "dist", "canvas");
mkdirSync(out, { recursive: true });
const { version } = JSON.parse(readFileSync(join(pkg, "package.json"), "utf8"));
const { SCHOOL_COMMIT } = await import(join(pkg, "src", "school-manifest.js"));

const order = ["versions.js", "school-manifest.js", "bridge.js", "engine.js", "gemini.js", "ui.js", "canvas.js"];
let lib = order.map((f) => readFileSync(join(pkg, "src", f), "utf8")
  .split("\n").filter((l) => !/^import\s.*from\s+"\.\//.test(l)).join("\n")
  .replace(/^export \{ (\w+) as (\w+) \};$/gm, "const $2 = $1;")
  .replace(/^export (async function|function|class|const|let)/gm, "$1")).join("\n");
lib = lib.replace('new URL("../school/", import.meta.url).href', `"https://cdn.jsdelivr.net/gh/airmang/hwpx-school@${SCHOOL_COMMIT}/"`);
const names = ["loadHwpx", "HwpxEngine", "HwpxError", "download", "askGemini", "GEMINI_MODEL", "VERSIONS", "SCHOOL_COMMIT", "ui", "mountDoc", "explain"];
const inlineLib = `const __hwpx = (() => {\n${lib}\nreturn { ${names.join(", ")} };\n})();\n`;
const IMPORT = /^import \{([^}]+)\} from "https:\/\/cdn\.jsdelivr\.net\/(?:npm|gh)\/[^"]+";$/m;

// CANVAS_GH=<commit> points the page at the public GitHub tree via jsdelivr (before an npm release).
const gh = process.env.CANVAS_GH;
let html = readFileSync(join(appsDir, "start.html"), "utf8").replaceAll(/hwpx-web@[\d.]+(?:-[\w.]+)?\//g, `hwpx-web@${version}/`);
if (gh) html = html.replace(`https://cdn.jsdelivr.net/npm/hwpx-web@${version}/src/`, `https://cdn.jsdelivr.net/gh/airmang/hwpx-web@${gh}/packages/hwpx-web/src/`);
const inline = html.replace(IMPORT, (_, n) => `${inlineLib}const {${n}} = __hwpx;`);
const prompt = readFileSync(join(appsDir, "start.prompt.md"), "utf8").replace("{{HTML}}", html);
writeFileSync(join(out, "start.html"), html);
writeFileSync(join(out, "start.inline.html"), inline);
writeFileSync(join(out, "start.prompt.txt"), prompt);
console.log(`start.html ${html.length} chars, prompt ${prompt.length} chars, inline ${inline.length} chars`);
