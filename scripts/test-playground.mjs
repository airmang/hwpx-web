// End-to-end check of the built Playground in headless Chromium.
// Usage: node scripts/test-playground.mjs [--all-examples] [--shots <dir>]
// Env: CHROME=/path/to/chrome, BASE=http://127.0.0.1:8770 (else it starts scripts/serve.py on dist/playground)
import { chromium } from "playwright";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";

const ROOT = path.dirname(import.meta.dirname);
const args = process.argv.slice(2);
const ALL = args.includes("--all-examples");
const SHOTS = args.includes("--shots") ? path.resolve(args[args.indexOf("--shots") + 1]) : null;
const FIXTURE = process.env.FIXTURE || path.join(ROOT, "vendor/corpus/examples_FormattingShowcase.hwpx");

let server;
let BASE = process.env.BASE;
if (!BASE) {
  BASE = "http://127.0.0.1:8770";
  server = spawn(process.platform === "win32" ? "python" : "python3", ["scripts/serve.py", "8770", "dist/playground"], { cwd: ROOT, stdio: "ignore", windowsHide: true });
  process.on("exit", () => server.kill());
  await new Promise((r) => setTimeout(r, 800));
}

const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`);
};

const browser = await chromium.launch({
  ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}),
  args: ["--no-sandbox"],
  env: { ...process.env, LANG: process.env.LANG || "C.UTF-8" }, // non-ASCII download names need a UTF-8 locale
});
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1, acceptDownloads: true });
const page = await ctx.newPage();
const consoleErrors = [];
page.on("console", (m) => m.type() === "error" && consoleErrors.push(m.text()));
page.on("pageerror", (e) => consoleErrors.push("pageerror: " + e.message));

const consoleText = () => page.locator("#console").innerText();
const waitIdle = () => page.waitForFunction(() => !window.playground.state.busy && !document.querySelector("#status").classList.contains("busy"), null, { timeout: 120000 });
async function runCode(code) {
  await page.evaluate((c) => window.playground.setCode(c), code);
  await page.click("#run");
  await page.waitForFunction(() => window.playground.state.busy === false && !document.querySelector("#run").disabled, null, { timeout: 120000 });
  await waitIdle();
}
const previewText = () => page.evaluate(() => [...document.querySelectorAll("#pages iframe")].map((f) => { try { return f.contentDocument?.body?.innerText; } catch { return null; } }).join("\n"));

// 1. boot
const t0 = Date.now();
let resumeBoot;
const pausedBoot = new Promise((resolve) => { resumeBoot = resolve; });
await page.route("**/config.json", async (route) => { await pausedBoot; await route.continue(); }, { times: 1 });
await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
await page.waitForFunction(() => window.playground);
await page.setInputFiles("#file", FIXTURE);
await page.waitForFunction(() => window.playground.state.input);
resumeBoot();
await page.waitForFunction(() => window.playground?.state.booted, null, { timeout: 120000 });
check("boot", true, `${((Date.now() - t0) / 1000).toFixed(1)} s, ${await page.locator("#v-hwpx").innerText()} · ${await page.locator("#v-auto").innerText()} · ${await page.locator("#v-py").innerText()}`);
await page.waitForFunction(() => !document.querySelector("#run").disabled);
check("file opened during boot is previewed", await page.locator("#doc-name").textContent() === path.basename(FIXTURE)
  && (await page.locator("#pages iframe").count()) > 0);
const nExamples = await page.locator("#examples option").count();
check("examples listed", nExamples > 50, `${nExamples - 1} examples`);

// 2. featured example: new document → preview + report
await page.selectOption("#examples", "01-new-document");
await page.click("#run");
await page.waitForFunction(() => document.querySelectorAll("#pages iframe").length > 0, null, { timeout: 60000 });
await waitIdle();
await page.waitForTimeout(800);
// Preview frames are sandboxed (opaque origin): read them through the frame objects.
const frameText = async () => (await Promise.all(page.frames().filter((f) => /\/preview(\.html)?$/.test(f.url())).map((f) => f.evaluate(() => document.body.innerText).catch(() => "")))).join("\n");
let ptext = await frameText();
check("preview shows new document", ptext.includes("상담 주간") && ptext.includes("9월 21일"), ptext.slice(0, 60).replace(/\n/g, " "));
const fams = (await Promise.all(page.frames().filter((f) => /\/preview(\.html)?$/.test(f.url())).map((f) => f.evaluate(() => [...new Set([...document.querySelectorAll("span[style*=font-family]")].map((s) => s.style.fontFamily.split(",")[0]))]).catch(() => [])))).flat();
check("preview uses the document's fonts", fams.some((f) => /함초롬/.test(f)), [...new Set(fams)].join(" | "));
await page.click("#tab-report");
const verdict = await page.locator(".verdict b").innerText();
check("report: validation", verdict === "검증 통과", verdict);
if (SHOTS) {
  await page.click("#tab-preview");
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(SHOTS, "1_새문서_미리보기.png") });
  await page.click("#tab-report");
  await page.screenshot({ path: path.join(SHOTS, "2_구조_검증.png") });
}

// 3. open a file, edit it, download the result
await page.setInputFiles("#file", FIXTURE);
await page.waitForFunction(() => window.playground.state.input && window.playground.state.current === window.playground.state.input.name, null, { timeout: 30000 });
await waitIdle();
check("open file → preview", (await page.locator("#pages iframe").count()) > 0, await page.locator("#doc-name").innerText());
await page.selectOption("#examples", "02-edit-opened-file");
await page.click("#run");
await page.waitForFunction(() => window.playground.state.current === "고친_문서.hwpx", null, { timeout: 60000 });
await waitIdle();
check("edit opened file (INPUT)", (await consoleText()).includes("저장했습니다: 고친_문서.hwpx"));
const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#download")]);
const dlPath = path.join(fs.mkdtempSync(path.join(tmpdir(), "pg-")), dl.suggestedFilename());
await dl.saveAs(dlPath);
const head = fs.readFileSync(dlPath).subarray(0, 4).toString("binary");
check("download result", head === "PK\x03\x04" && dl.suggestedFilename() === "고친_문서.hwpx", `${dl.suggestedFilename()} ${fs.statSync(dlPath).size} B`);
if (SHOTS) {
  await page.click("#tab-files");
  await page.screenshot({ path: path.join(SHOTS, "3_파일.png") });
  await page.click("#tab-preview");
}

// 4. errors point at the user's line
await runCode("print('하나')\nx = 1\n1 / 0\n");
const ct = await consoleText();
check("traceback shown", ct.includes("ZeroDivisionError") && ct.includes('File "<playground>", line 3'));
check("error line marked", (await page.locator(".cm-error-line").count()) === 1);

// 5. sandbox: the user's Python cannot reach the page (opaque origin, worker scope, no eval)
await runCode(`import js
print("origin=" + str(js.self.location.origin))
for name in ("localStorage", "sessionStorage", "document", "parent", "top", "opener"):
    print(name + "=" + ("yes" if hasattr(js, name) else "no"))
try:
    js.eval("1")
    print("eval=yes")
except Exception:
    print("eval=no")
`);
const sb = await consoleText();
const leaks = ["localStorage", "sessionStorage", "document", "parent", "top", "opener", "eval"].filter((n) => sb.includes(n + "=yes"));
check("sandbox: no storage/DOM/eval in Python", sb.includes("origin=null") && sb.includes("eval=no") && leaks.length === 0, leaks.join(",") || "origin=null, eval blocked by CSP");

// 6. stop a runaway loop with restart; the opened file survives
await page.evaluate(() => window.playground.setCode("while True:\n    pass\n"));
await page.click("#run");
await page.waitForTimeout(1500);
const tR = Date.now();
await page.click("#restart");
await page.waitForFunction(() => window.playground.state.booted && !window.playground.state.busy, null, { timeout: 120000 });
await waitIdle();
await runCode("import os\nprint('files=' + ','.join(sorted(os.listdir('.'))))\nprint('input=' + str(INPUT))");
const rs = await consoleText();
check("restart stops infinite loop", rs.includes("다시 시작했습니다"), `${((Date.now() - tR) / 1000).toFixed(1)} s`);
check("restart keeps opened file only", /files=examples_FormattingShowcase\.hwpx\s/.test(rs) && rs.includes("input=/work/examples_FormattingShowcase.hwpx"));

// 7. Markdown → HWPX (automation) and share link round trip
await page.selectOption("#examples", "05-markdown");
await page.click("#run");
await page.waitForFunction(() => window.playground.state.current === "독서교육_계획.hwpx", null, { timeout: 60000 });
await waitIdle();
await page.waitForTimeout(800);
ptext = await frameText();
check("automation markdown → preview", ptext.includes("독서 교육") || ptext.includes("독서교육"), `${await page.locator("#pages iframe").count()} page(s)`);
if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "4_마크다운_보고서.png") });
await page.evaluate(() => window.playground.setCode("print('공유 링크 시험 — 한글')\n"));
await ctx.grantPermissions(["clipboard-read", "clipboard-write"]);
await page.click("#share");
await page.waitForFunction(() => document.querySelector("#console").textContent.includes("링크를 복사했습니다"));
const url = await page.evaluate(() => navigator.clipboard.readText());
check("sharing leaves the editor URL intact", !new URL(page.url()).hash);
await page.evaluate(() => window.playground.setCode("print('edited after sharing')"));
await page.reload();
await page.waitForFunction(() => window.playground?.getCode().includes("edited after sharing"));
await page.waitForFunction(() => !document.querySelector("#run").disabled);
const p2 = await ctx.newPage();
await p2.goto(url);
await p2.waitForFunction(() => window.playground?.getCode().includes("공유 링크 시험"), null, { timeout: 20000 });
await p2.evaluate(() => window.playground.setCode("print('edited after opening')"));
await p2.reload();
await p2.waitForFunction(() => window.playground?.getCode().includes("edited after opening"));
check("share link restores code once and preserves later edits", true);
await p2.close();

// 8. every runnable example of the python-hwpx manuals
if (ALL) {
  const ids = await page.evaluate(() => window.playground.state.examples.filter((e) => e.group !== "대표 예제").map((e) => e.id));
  const failed = [];
  for (const id of ids) {
    await page.evaluate(() => (document.querySelector("#console").textContent = ""));
    await page.selectOption("#examples", id);
    await page.click("#run");
    await page.waitForFunction(() => !window.playground.state.busy && !document.querySelector("#run").disabled, null, { timeout: 120000 });
    await waitIdle();
    if (await page.locator("#console .err").count()) failed.push(id + ": " + (await page.locator("#console .err").first().innerText()).split("\n").pop());
  }
  check(`all ${ids.length} manual examples run`, failed.length === 0, failed.slice(0, 5).join(" / "));
}

// 9. mobile layout screenshot
if (SHOTS) {
  const m = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const mp = await m.newPage();
  await mp.goto(BASE + "/#example=01-new-document");
  await mp.waitForFunction(() => window.playground?.state.booted, null, { timeout: 120000 });
  await mp.click("#run");
  await mp.waitForFunction(() => document.querySelectorAll("#pages iframe").length > 0, null, { timeout: 60000 });
  await mp.waitForTimeout(1200);
  await mp.screenshot({ path: path.join(SHOTS, "5_모바일_위.png") });
  await mp.locator("#panel-preview").scrollIntoViewIfNeeded();
  await mp.waitForTimeout(500);
  await mp.screenshot({ path: path.join(SHOTS, "6_모바일_미리보기.png") });
  await m.close();
}

const csp = consoleErrors.filter((e) => /Content Security Policy|Refused/i.test(e));
check("no CSP violations", csp.length === 0, csp.slice(0, 3).join(" / "));
check("no page errors", !consoleErrors.some((e) => e.startsWith("pageerror")), consoleErrors.filter((e) => e.startsWith("pageerror")).join(" / "));
if (consoleErrors.length) console.log("console errors:", consoleErrors.slice(0, 8));

await browser.close();
server?.kill();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
