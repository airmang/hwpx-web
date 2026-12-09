// SPDX-License-Identifier: Apache-2.0
// The SDK in headless Chromium, in a Web Worker, loaded the way jsdelivr serves it: the page and the
// package live on different origins, so the worker starts through the blob shim.
// Assets come from `npm run test:assets` (vendor/sdk-assets), so this also checks self-hosting. Run: node test/browser.mjs   (CHROME=/path to pick a browser)
import { chromium } from "playwright";
import http from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const TYPES = { ".js": "text/javascript", ".mjs": "text/javascript", ".wasm": "application/wasm", ".json": "application/json", ".html": "text/html", ".whl": "application/zip", ".zip": "application/zip" };

function serve(port, routes) {
  const s = http.createServer(async (req, res) => {
    const url = decodeURIComponent(req.url.split("?")[0]);
    if (routes[url]) return res.writeHead(200, { "content-type": "text/html" }).end(routes[url]);
    const file = path.join(ROOT, path.normalize(url));
    if (!file.startsWith(ROOT)) return res.writeHead(403).end();
    try {
      const body = await readFile(file);
      res.writeHead(200, { "content-type": TYPES[path.extname(file)] || "application/octet-stream", "access-control-allow-origin": "*" }).end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  return new Promise((r) => s.listen(port, "127.0.0.1", () => r(s)));
}

const { PINS } = await import("../src/sdk/assets.js");
const A = 8870, B = 8871;
const CDN = `http://127.0.0.1:${B}`;
const page = `<!doctype html><meta charset="utf-8"><script type="module">
import { HwpxEngine } from "${CDN}/packages/hwpx-web/src/sdk/index.js";
window.run = async () => {
  const log = [];
  const t0 = performance.now();
  const engine = await HwpxEngine.create({
    features: ["markdown"],
    assets: { pyodide: "${CDN}/vendor/sdk-assets/pyodide/", wheels: "${CDN}/vendor/sdk-assets/wheels/" },
    onProgress: (p) => log.push(p.step),
  });
  const boot = Math.round(performance.now() - t0);
  const doc = await engine.create({ markdown: "# 회의록\\n\\n- 일시: 3월 2일\\n- 장소: 교무실\\n\\n| 이름 | 역할 |\\n| --- | --- |\\n| 김 | 사회 |" });
  const tables = await doc.query("tables");
  const t = tables.find((x) => x.cells.some((c) => c.text === "이름"));
  const filled = await doc.apply([{ op: "fill_cells", args: { cells: [{ section_path: t.section_path, table_index: t.table_index, row: 1, col: 1, text: "기록" }] } }]);
  const bytes = await doc.save();
  const again = await engine.open(bytes, { name: "회의록.hwpx" });
  const md = await again.export("md");
  let mixed = null;
  try { await again.apply([{ op: "add_paragraph", args: { text: "x" } }, { op: "strip_trailing_table_captions" }]); } catch (e) { mixed = e.code; }
  engine.close();
  return { mode: engine.mode, boot, log, versions: engine.versions, tables: tables.length, cell: t.cells.find((c) => c.row === 1 && c.col === 1).text, kind: filled.kind, valid: filled.validation.ok, size: bytes.length, md, mixed };
};
window.booted = true;
</script>`;

const servers = [await serve(A, { "/": page }), await serve(B, {})];
const browser = await chromium.launch({ ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}), args: ["--no-sandbox"] });
let failed = 0;
const check = (name, ok, detail = "") => { if (!ok) failed++; console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`); };
try {
  const p = await browser.newPage();
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(`http://127.0.0.1:${A}/`);
  await p.waitForFunction(() => window.booted, null, { timeout: 30000 });
  const r = await p.evaluate(() => window.run());
  check("runs in a worker from another origin", r.mode === "worker", `boot ${r.boot} ms, ${r.log.join(" → ")}`);
  check("pinned engine", r.versions["python-hwpx"] === PINS["python-hwpx"] && r.versions["python-hwpx-automation"] === PINS["python-hwpx-automation"],
    `python-hwpx ${r.versions["python-hwpx"]}, automation ${r.versions["python-hwpx-automation"]}, Python ${r.versions.python}`);
  check("markdown → table → fill_cells", r.tables >= 1 && r.cell === "사회" && r.kind === "edit" && r.valid, `${r.tables} tables, ${r.size} bytes`);
  check("reopen + export md", /\| 김 \| 기록 \|/.test(r.md), JSON.stringify(r.md.slice(-60)));
  check("mixed batch refused", r.mixed === "ops/mixed-kinds");
  check("no page errors", errors.length === 0, errors.join("; "));
} catch (e) {
  check("run", false, e.message);
} finally {
  await browser.close();
  servers.forEach((s) => s.close());
}
process.exit(failed ? 1 : 0);
