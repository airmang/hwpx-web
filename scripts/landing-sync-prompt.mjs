// Copies landing/start.prompt.txt into the <textarea> of landing/index.html,
// so the page works without JavaScript fetches. Run after changing the prompt:
//   node scripts/landing-sync-prompt.mjs [path/to/start.prompt.txt]
import { readFileSync, writeFileSync, copyFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const target = `${root}landing/start.prompt.txt`;
const src = process.argv[2];
if (src) copyFileSync(src, target);

const prompt = readFileSync(target, "utf8").replace(/\s+$/, "") + "\n";
const esc = prompt.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const htmlPath = `${root}landing/index.html`;
const html = readFileSync(htmlPath, "utf8");
const re = /(<!-- PROMPT:BEGIN[^>]*-->\n)[\s\S]*?(\n\s*<!-- PROMPT:END -->)/;
if (!re.test(html)) throw new Error("PROMPT markers not found in landing/index.html");
const textarea = `<textarea class="prompt" id="prompt-text" readonly spellcheck="false" aria-label="시작 프롬프트 전문">${esc}</textarea>`;
writeFileSync(htmlPath, html.replace(re, (_, a, b) => a + textarea + b));
console.log(`landing/index.html: prompt synced (${prompt.length} chars)`);
