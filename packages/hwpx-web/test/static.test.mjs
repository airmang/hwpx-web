// SPDX-License-Identifier: Apache-2.0
// Checks that need no runtime: SSR-safe import, ops-only host, generated files up to date.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const PKG = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (f) => readFileSync(path.join(PKG, f), "utf8");

test("importing the SDK touches no browser globals (SSR-safe)", async () => {
  for (const g of ["window", "document", "Worker", "self"]) assert.equal(typeof globalThis[g], "undefined", g);
  const m = await import("../src/sdk/index.js");
  assert.equal(typeof m.HwpxEngine.create, "function");
});

test("ops-only: message content never reaches runPython", () => {
  const host = read("src/sdk/host.js");
  const calls = [...host.matchAll(/runPython(?:Async)?\(([^)]*)\)/g)].map((m) => m[1].trim());
  assert.deepEqual(calls, ["BOOT_PY"], "runPython may only run the fixed BOOT_PY");
  assert.match(host, /^const BOOT_PY = "[^"`$]*";$/m, "BOOT_PY must be a plain string literal");
  assert.doesNotMatch(host, /\beval\(|new Function\(|pyexec|exec\(/);
  for (const f of ["src/sdk/engine.js", "src/sdk/worker.js", "src/sdk/protocol.js"]) assert.doesNotMatch(read(f), /runPython|\beval\(|new Function\(/, f);
  const { REQUEST_TYPES } = { REQUEST_TYPES: JSON.parse(read("src/sdk/protocol.js").match(/REQUEST_TYPES = Object\.freeze\((\[[^\]]*\])/)[1]) };
  assert.ok(!REQUEST_TYPES.includes("exec"));
});

test("generated files match their sources", () => {
  const py = read("python/hwpx_web_ops.py");
  const embedded = JSON.parse(read("src/sdk/ops_py.js").match(/export const OPS_PY = (.*);\n$/s)[1]);
  assert.equal(embedded, py, "run `npm run gen`");
  const schema = JSON.parse(read("schema/ops-v1.schema.json"));
  const inModule = JSON.parse(read("src/sdk/schema.js").match(/export const OPS_SCHEMA = (.*);\n$/s)[1]);
  assert.deepEqual(inModule, schema, "run `npm run gen`");
});

test("tool declaration has no $ref/oneOf (Gemini function calling subset)", async () => {
  const { opsToolDeclaration } = await import("../src/sdk/index.js");
  const s = JSON.stringify(opsToolDeclaration());
  assert.doesNotMatch(s, /\$ref|oneOf|\$defs/);
  assert.equal(opsToolDeclaration({ kinds: ["edit"] }).parameters.properties.ops.items.properties.op.enum.length, 7);
});
