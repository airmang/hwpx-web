// Build the Playground into dist/playground (a static site: Cloudflare Pages or any static host).
//   - bundles src/main.js (+ CodeMirror) with esbuild into app.js
//   - copies the page, runner, worker and Python bridge
//   - self-hosts the pinned Pyodide core + only the packages the Playground loads (no CDN)
//   - writes examples.json (featured examples + runnable blocks of the python-hwpx manuals) and config.json
// Usage: node scripts/build-playground.mjs [--out dist/playground]
// Needs vendor/pyodide-<v>/ (npm run setup, or this script downloads the Pyodide release itself).
import { build } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const APP = path.join(ROOT, "apps/playground");
const outArg = process.argv.indexOf("--out");
const OUT = path.resolve(ROOT, outArg > 0 ? process.argv[outArg + 1] : "dist/playground");
const versions = JSON.parse(fs.readFileSync(path.join(ROOT, "versions.json"), "utf8"));
const PYV = versions.pyodide;
const VENDOR = path.join(ROOT, "vendor");
const PYDIR = path.join(VENDOR, `pyodide-${PYV}`);

// Pyodide packages the Playground ships (with their dependencies). Others are not hosted.
const PACKAGES = ["micropip", "lxml", "pydantic"];
// PyPI wheels installed with deps=False, in order. python-hwpx-automation needs only python-hwpx at
// import time for the preview and Markdown modules; latex2mathml draws equations in the preview.
const WHEELS = [
  `python-hwpx==${versions.python_hwpx}`,
  `python-hwpx-automation==${versions.python_hwpx_automation}`,
  `latex2mathml==${versions.latex2mathml}`,
];

const sh = (cmd) => execSync(cmd, { stdio: "inherit", cwd: ROOT });
const copy = (from, to) => {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
};

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

// 1. Pyodide core + selected packages
if (!fs.existsSync(path.join(PYDIR, "pyodide.mjs"))) {
  console.log(`== Pyodide ${PYV} (download)`);
  fs.mkdirSync(VENDOR, { recursive: true });
  sh(`curl -fsSL -o vendor/pyodide.tar.bz2 https://github.com/pyodide/pyodide/releases/download/${PYV}/pyodide-${PYV}.tar.bz2`);
  sh(`mkdir -p vendor/_p && tar xjf vendor/pyodide.tar.bz2 -C vendor/_p && mv vendor/_p/pyodide ${PYDIR} && rm -rf vendor/_p vendor/pyodide.tar.bz2`);
}
const lock = JSON.parse(fs.readFileSync(path.join(PYDIR, "pyodide-lock.json"), "utf8"));
const need = new Set();
const norm = (n) => n.toLowerCase().replace(/_/g, "-");
const visit = (name) => {
  const key = Object.keys(lock.packages).find((k) => norm(k) === norm(name));
  if (!key || need.has(key)) return;
  need.add(key);
  for (const d of lock.packages[key].depends) visit(d);
};
PACKAGES.forEach(visit);
for (const f of ["pyodide.mjs", "pyodide.asm.mjs", "pyodide.asm.wasm", "python_stdlib.zip", "pyodide-lock.json"]) {
  copy(path.join(PYDIR, f), path.join(OUT, "pyodide", f));
}
for (const key of need) {
  const f = lock.packages[key].file_name;
  copy(path.join(PYDIR, f), path.join(OUT, "pyodide", f));
}
console.log(`pyodide ${PYV}: core + ${[...need].sort().join(", ")}`);

// 2. PyPI wheels
const wheelDir = path.join(VENDOR, "wheels");
fs.mkdirSync(wheelDir, { recursive: true });
sh(`python3 -m pip download -q --no-deps --only-binary :all: -d vendor/wheels ${WHEELS.map((w) => `"${w}"`).join(" ")}`);
const wheelFiles = WHEELS.map((spec) => {
  const [name, ver] = spec.split("==");
  const stem = `${name.replace(/-/g, "_")}-${ver}-`;
  const f = fs.readdirSync(wheelDir).find((w) => w.startsWith(stem) && w.endsWith(".whl"));
  if (!f) throw new Error(`wheel not found for ${spec}`);
  copy(path.join(wheelDir, f), path.join(OUT, "wheels", f));
  return f;
});

// 3. examples.json
const featured = fs.readdirSync(path.join(APP, "examples/featured")).filter((f) => f.endsWith(".py")).sort().map((f) => {
  const code = fs.readFileSync(path.join(APP, "examples/featured", f), "utf8");
  const first = code.split("\n")[0].replace(/^#\s*/, "");
  return { id: f.replace(/\.py$/, ""), group: "대표 예제", title: first.split(":")[0].trim(), source: "hwpx-web 놀이터", code };
});
const docs = JSON.parse(fs.readFileSync(path.join(APP, "examples/docs.json"), "utf8"));
const docExamples = docs.examples.map((e) => ({ ...e, group: `python-hwpx ${docs.python_hwpx} 문서 · ${e.source}` }));
fs.writeFileSync(path.join(OUT, "examples.json"), JSON.stringify({ python_hwpx: docs.python_hwpx, examples: [...featured, ...docExamples] }));

// 4. config + app files
fs.writeFileSync(path.join(OUT, "config.json"), JSON.stringify({ pyodide: PYV, wheels: wheelFiles }, null, 1));
for (const f of ["index.html", "style.css", "runner.html", "preview.html", "worker.js", "python/playground.py", "_headers"]) {
  copy(path.join(APP, f), path.join(OUT, f));
}
copy(path.join(ROOT, "LICENSE"), path.join(OUT, "LICENSE.txt"));
await build({
  entryPoints: [path.join(APP, "src/main.js")],
  bundle: true,
  format: "esm",
  minify: true,
  target: "es2022",
  outfile: path.join(OUT, "app.js"),
  legalComments: "linked",
});

const size = (dir) => fs.readdirSync(dir, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? size(path.join(dir, e.name)) : fs.statSync(path.join(dir, e.name)).size), 0);
console.log(`built ${path.relative(ROOT, OUT)} (${(size(OUT) / 1048576).toFixed(1)} MB), ${featured.length + docExamples.length} examples`);
