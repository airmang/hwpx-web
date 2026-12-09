// Build Canvas apps: release HTML (imports hwpx-web from jsdelivr npm), an "inline" HTML with the
// library pasted in (works before npm publish; hwpx-school comes from jsdelivr gh@commit),
// and a paste-ready Gemini prompt for each.
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const pkg = join(dirname(fileURLToPath(import.meta.url)), "..");
const appsDir = join(pkg, "..", "..", "apps", "canvas");
const out = join(pkg, "..", "..", "dist", "canvas");
mkdirSync(out, { recursive: true });
const { version } = JSON.parse(readFileSync(join(pkg, "package.json"), "utf8"));
const { SCHOOL_COMMIT } = await import(join(pkg, "src", "school-manifest.js"));

const order = ["versions.js", "school-manifest.js", "bridge.js", "engine.js", "gemini.js", "ui.js"];
let lib = order.map((f) => readFileSync(join(pkg, "src", f), "utf8")
  .split("\n").filter((l) => !/^import\s.*from\s+"\.\//.test(l)).join("\n")
  .replace(/^export (async function|function|class|const|let)/gm, "$1")).join("\n");
lib = lib.replace('new URL("../school/", import.meta.url).href', `"https://cdn.jsdelivr.net/gh/airmang/hwpx-school@${SCHOOL_COMMIT}/"`);
const names = ["loadHwpx", "HwpxEngine", "HwpxError", "download", "askGemini", "GEMINI_MODEL", "VERSIONS", "SCHOOL_COMMIT", "ui"];
const inlineLib = `const __hwpx = (() => {\n${lib}\nreturn { ${names.join(", ")} };\n})();\n`;

const IMPORT = /^import \{([^}]+)\} from "https:\/\/cdn\.jsdelivr\.net\/npm\/hwpx-web@[^"]+";$/gm;
const prompt = (title, html) => `아래 HTML을 Canvas 앱으로 그대로 실행해 줘. 코드는 한 글자도 고치지 말고, 설명 없이 바로 미리보기로 열어 줘. (${title})\n\n${html}`;

for (const f of readdirSync(appsDir).filter((f) => f.endsWith(".html"))) {
  const src = readFileSync(join(appsDir, f), "utf8").replaceAll(/hwpx-web@[\d.]+(?:-[\w.]+)?\//g, `hwpx-web@${version}/`);
  const title = src.match(/<title>(.*?)<\/title>/)[1];
  const base = f.replace(/\.html$/, "");
  let first = true;
  const inline = src.replace(IMPORT, (_, n) => {
    const s = `${first ? inlineLib : ""}const {${n}} = __hwpx;`;
    first = false;
    return s;
  });
  writeFileSync(join(out, `${base}.html`), src);
  writeFileSync(join(out, `${base}.inline.html`), inline);
  writeFileSync(join(out, `${base}.prompt.txt`), prompt(title, src));
  writeFileSync(join(out, `${base}.inline.prompt.txt`), prompt(title, inline));
  console.log(base, `release ${src.length} chars, inline ${inline.length} chars`);
}
