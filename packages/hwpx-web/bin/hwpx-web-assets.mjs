#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Copy everything the hwpx-web runtime loads into one folder, so it runs with no CDN or PyPI
// (school intranets, offline kiosks, strict CSP). Then:
//   HwpxEngine.create({ assets: { pyodide: "/hwpx/pyodide/", wheels: "/hwpx/wheels/" } })
//
// Usage: npx hwpx-web-assets <outDir> [--features markdown] [--pyodide-from <dir|url>] [--wheels-from <dir>]
import { mkdir, writeFile, readFile, copyFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { PINS, FEATURES, DEFAULT_PYODIDE, wheelFile } from "../src/sdk/assets.js";

const argv = process.argv.slice(2);
const opt = (name) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : undefined);
const out = argv.find((a, i) => !a.startsWith("--") && !(i > 0 && argv[i - 1].startsWith("--")));
if (!out || argv.includes("--help")) {
  console.log("Usage: hwpx-web-assets <outDir> [--features markdown] [--pyodide-from <dir|url>] [--wheels-from <dir>]");
  process.exit(out ? 0 : 1);
}
const features = (opt("--features") || "").split(",").filter(Boolean);
for (const f of features) if (!FEATURES[f]) throw new Error(`unknown feature ${f}; known: ${Object.keys(FEATURES).join(", ")}`);
const pyFrom = opt("--pyodide-from") || DEFAULT_PYODIDE;
const remote = (s) => /^https?:\/\//.test(s);

async function get(src, file) {
  if (remote(src)) {
    const r = await fetch(new URL(file, src.endsWith("/") ? src : `${src}/`));
    if (!r.ok) throw new Error(`${r.status} ${r.url}`);
    return Buffer.from(await r.arrayBuffer());
  }
  return readFile(path.join(src, file));
}

// 1. Pyodide: the core files, the lock file, and the packages the runtime loads (with their deps).
const pyOut = path.join(out, "pyodide");
await mkdir(pyOut, { recursive: true });
const lockBytes = await get(pyFrom, "pyodide-lock.json");
const lock = JSON.parse(lockBytes);
const want = ["micropip", "lxml", ...features.flatMap((f) => FEATURES[f].pyodidePackages)];
const seen = new Set();
const norm = (n) => n.toLowerCase().replace(/[-_.]+/g, "-");
const byName = new Map(Object.entries(lock.packages).map(([k, v]) => [norm(k), v]));
(function walk(names) {
  for (const n of names) {
    const p = byName.get(norm(n));
    if (!p) throw new Error(`pyodide-lock has no package ${n}`);
    if (seen.has(p.file_name)) continue;
    seen.add(p.file_name);
    walk(p.depends || []);
  }
})(want);
const core = ["pyodide.mjs", "pyodide.js", "pyodide.asm.mjs", "pyodide.asm.wasm", "python_stdlib.zip"];
await writeFile(path.join(pyOut, "pyodide-lock.json"), lockBytes);
for (const f of [...core, ...seen]) {
  const bytes = await get(pyFrom, f);
  await writeFile(path.join(pyOut, f), bytes);
}

// 2. Wheels from PyPI (sha256-checked) or a local folder.
const wheelsOut = path.join(out, "wheels");
await mkdir(wheelsOut, { recursive: true });
const names = ["python-hwpx", ...features.flatMap((f) => FEATURES[f].wheels)];
const wheels = {};
for (const name of names) {
  const file = wheelFile(name, PINS[name]);
  const dest = path.join(wheelsOut, file);
  if (opt("--wheels-from")) {
    await copyFile(path.join(opt("--wheels-from"), file), dest);
  } else {
    const meta = await (await fetch(`https://pypi.org/pypi/${name}/${PINS[name]}/json`)).json();
    const u = meta.urls.find((x) => x.filename === file);
    if (!u) throw new Error(`PyPI has no ${file}`);
    const bytes = Buffer.from(await (await fetch(u.url)).arrayBuffer());
    const sha = createHash("sha256").update(bytes).digest("hex");
    if (sha !== u.digests.sha256) throw new Error(`sha256 mismatch for ${file}`);
    await writeFile(dest, bytes);
  }
  wheels[name] = file;
}

const manifest = { pins: PINS, features, pyodide: { from: pyFrom, files: [...core, "pyodide-lock.json", ...seen].sort() }, wheels };
await writeFile(path.join(out, "hwpx-web-assets.json"), JSON.stringify(manifest, null, 2) + "\n");
console.log(`hwpx-web assets → ${out}: Pyodide ${PINS.pyodide} (${core.length + seen.size} files), ${Object.values(wheels).join(", ")}`);
console.log(`Use: HwpxEngine.create({ assets: { pyodide: "<url>/pyodide/", wheels: "<url>/wheels/" }${features.length ? `, features: ${JSON.stringify(features)}` : ""} })`);
