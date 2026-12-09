// Run probe/probe.py inside headless Chromium (Web Worker + Pyodide) and write the JSON result.
// Usage: node scripts/run-browser.mjs <out.json> [limit]
// Env: CHROME=/path/to/chrome (else Playwright's bundled Chromium), BASE=http://127.0.0.1:8765
import { chromium } from "playwright";
import fs from "fs";
import { execSync } from "child_process";

const [out, limit] = process.argv.slice(2);
const versions = JSON.parse(fs.readFileSync("versions.json", "utf8"));
const wheel = `python_hwpx-${versions.python_hwpx}-py3-none-any.whl`;
const base = process.env.BASE || "http://127.0.0.1:8765";

const browser = await chromium.launch({
  ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}),
  args: ["--no-sandbox"],
});
const page = await (await browser.newContext()).newPage();
page.on("console", (m) => m.type() === "error" && !m.text().includes("404") && console.log("[console]", m.text()));

// Sample total RSS of all browser processes (Linux only; best effort).
let peakRss = 0;
const sampler = setInterval(() => {
  try {
    const kb = +execSync("ps -eo rss=,comm= | awk '/chrom/ {s+=$1} END {print s+0}'").toString();
    peakRss = Math.max(peakRss, kb);
  } catch {}
}, 250);

const q = new URLSearchParams({ pyodide: versions.pyodide, wheel, ...(limit ? { limit } : {}) });
await page.goto(`${base}/www/index.html?${q}`);
await page.waitForFunction(() => typeof window.run === "function");
const t0 = Date.now();
const r = await page.evaluate(() => window.run());
clearInterval(sampler);
await browser.close();

r.wall_ms = Date.now() - t0;
r.peak_browser_rss_mb = Math.round(peakRss / 1024);
r.browser = browser.version();
if (r.ok) r.result = JSON.parse(r.result);
fs.writeFileSync(out, JSON.stringify(r, null, 1));
console.log(JSON.stringify({ ok: r.ok, timings: r.timings, first_ops_ms: r.first_ops_ms, heap: [r.heap_after_import, r.heap_peak], rss_mb: r.peak_browser_rss_mb, env: r.result?.env, error: r.error?.slice(0, 1500) }));
if (!r.ok) process.exit(1);
