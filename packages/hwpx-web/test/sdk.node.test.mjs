// SPDX-License-Identifier: Apache-2.0
// The SDK end to end in Node (inline mode, real Pyodide + python-hwpx), from self-hosted assets made by
// `npm run test:assets` (bin/hwpx-web-assets.mjs → vendor/sdk-assets). Run: npm test
import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { HwpxEngine, HwpxError, PINS, opsSchema } from "../src/sdk/index.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const ASSETS = path.join(ROOT, "vendor/sdk-assets");
const PYODIDE = path.join(ASSETS, "pyodide/");
const PORT = 8790 + Math.floor(Math.random() * 100);
const ready = existsSync(path.join(ASSETS, "hwpx-web-assets.json"));

test("SDK in Node (inline runtime)", { skip: !ready && "run `npm run test:assets` first" }, async (t) => {
  const server = spawn("python3", [path.join(ROOT, "scripts/serve.py"), String(PORT), "vendor/sdk-assets/wheels"], { cwd: ROOT, stdio: "ignore" });
  t.after(() => server.kill());
  await new Promise((r) => setTimeout(r, 700));

  const steps = [];
  const engine = await HwpxEngine.create({
    assets: { pyodide: PYODIDE, wheels: `http://127.0.0.1:${PORT}/` },
    onProgress: (p) => steps.push(p.step),
  });
  t.after(() => engine.close());

  await t.test("ready reports pinned versions and no exec", () => {
    assert.equal(engine.mode, "inline");
    assert.equal(engine.versions["python-hwpx"], PINS["python-hwpx"]);
    assert.equal(engine.versions.schemaVersion, "hwpx-web.ops/v1");
    assert.equal(engine.capabilities.exec, false);
    assert.deepEqual(steps, ["pyodide", "wheels", "bridge", "ready"]);
  });

  let saved;
  await t.test("create → write ops → edit ops → save", async () => {
    const doc = await engine.create({ name: "안내.hwpx" });
    const w = await doc.apply([
      { op: "add_heading", args: { text: "가정통신문" } },
      { op: "add_paragraph", args: { text: "2025학년도 행사 안내" } },
      { op: "add_table", args: { rows: 2, cols: 2, cells: [["이름", ""], ["반", "3"]] } },
    ]);
    assert.equal(w.kind, "write");
    assert.equal(doc.revision, 1);
    const [table] = await doc.query("tables");
    assert.equal(table.rows, 2);
    const e = await doc.apply([
      { op: "fill_cells", args: { cells: [{ table_index: table.table_index, row: 0, col: 1, text: "홍길동" }] } },
      { op: "apply_body_ops", args: { ops: [{ op: "replace_text", find: "2025학년도", replace: "2026학년도", count: 1 }] } },
    ]);
    assert.equal(e.kind, "edit");
    assert.ok(e.validation.ok);
    const { text } = await doc.query("text");
    assert.match(text, /2026학년도/);
    assert.match(text, /홍길동/);
    saved = await doc.save();
    assert.ok(saved instanceof Uint8Array && saved[0] === 0x50 && saved[1] === 0x4b);
    await doc.close();
  });

  await t.test("open saved bytes; all-or-nothing refusal keeps the document", async () => {
    const doc = await engine.open(saved, { name: "다시.hwpx" });
    const before = await doc.save();
    await assert.rejects(
      doc.apply([
        { op: "fill_cells", args: { cells: [{ table_index: 0, row: 0, col: 1, text: "ok" }] } },
        { op: "fill_cells", args: { cells: [{ table_index: 9, row: 0, col: 0, text: "no" }] } },
      ]),
      (err) => err instanceof HwpxError && err.code === "ops/refused" && err.context.opIndex === 1,
    );
    assert.deepEqual(await doc.save(), before);
    await assert.rejects(doc.apply([{ op: "add_paragraph", args: { text: "x" } }, { op: "strip_trailing_table_captions" }]), { code: "ops/mixed-kinds" });
    await assert.rejects(doc.apply([{ op: "run_python", args: {} }]), { code: "ops/unknown-op" });
    const r = await doc.preview([{ op: "fill_cells", args: { cells: [{ table_index: 0, row: 1, col: 1, text: "4" }] } }]);
    assert.ok(r.dryRun && r.changed);
    assert.deepEqual(await doc.save(), before);
    assert.equal((await doc.query("validate")).ok, true);
  });

  await t.test("real fixture: outline ids + set_text", { skip: !existsSync(path.join(ROOT, "vendor/corpus")) }, async () => {
    const bytes = readFileSync(path.join(ROOT, "vendor/corpus/examples_FormattingShowcase.hwpx"));
    const doc = await engine.open(new Uint8Array(bytes));
    const { items } = await doc.query("outline");
    await doc.apply([{ op: "set_text", args: { changes: { [items[0].id]: "제목 바뀜" } } }]);
    assert.match(await doc.export("txt"), /제목 바뀜/);
  });

  await t.test("schema lists the same ops the runtime accepts", async () => {
    const s = opsSchema();
    assert.deepEqual([...s["x-hwpx-web"].editOps].sort(), [...engine.capabilities.editOps].sort());
    assert.deepEqual([...s["x-hwpx-web"].writeOps].sort(), [...engine.capabilities.writeOps].sort());
    assert.equal(s["x-hwpx-web"].engine["python-hwpx"], engine.versions["python-hwpx"]);
  });
});
