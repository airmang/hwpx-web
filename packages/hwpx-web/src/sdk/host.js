// SPDX-License-Identifier: Apache-2.0
// The runtime host: boots Pyodide + python-hwpx and answers protocol messages. It runs inside a
// Web Worker (worker.js) or, where workers are unavailable, on the calling thread. Either way it
// only forwards { type, payload, bytes } to hwpx_web_ops.dispatch_json: no message reaches
// runPython (the one runPython call runs the fixed BOOT_PY).
import { OPS_PY } from "./ops_py.js";
import { PROTOCOL_VERSION, REQUEST_TYPES, HwpxError, errorFrom } from "./protocol.js";
import { resolveAssets, FEATURES } from "./assets.js";

// The only Python source this file runs. Fixed at build time; test/static.test.mjs checks it.
const BOOT_PY = "import sys\nif '/hwpx-web/py' not in sys.path: sys.path.insert(0, '/hwpx-web/py')\nimport hwpx_web_ops";

export function createHost() {
  let py = null;
  let dispatch = null;
  let booting = null;

  async function boot(options, progress) {
    const assets = resolveAssets(options.assets);
    const features = (options.features || []).filter((f) => FEATURES[f]);
    const say = (step, done, total) => progress({ step, done, total });
    say("pyodide", 0, 3);
    const { loadPyodide } = await import(/* @vite-ignore */ /* webpackIgnore: true */ `${assets.pyodide}pyodide.mjs`);
    py = await loadPyodide({ indexURL: assets.pyodide, ...(options.pyodideOptions || {}) });
    const pkgs = ["micropip", "lxml", ...features.flatMap((f) => FEATURES[f].pyodidePackages)];
    await py.loadPackage([...new Set(pkgs)], { messageCallback: () => {}, errorCallback: () => {} });
    say("wheels", 1, 3);
    const micropip = py.pyimport("micropip");
    for (const w of assets.wheelsFor(features)) {
      try {
        await micropip.install(w.spec, { deps: false });
      } catch (e) {
        throw new HwpxError({ code: "runtime/asset-failed", message: `Could not install ${w.name}: ${e.message || e}`, context: { wheel: w.spec } });
      }
    }
    micropip.destroy?.();
    say("bridge", 2, 3);
    py.FS.mkdirTree("/hwpx-web/py");
    py.FS.writeFile("/hwpx-web/py/hwpx_web_ops.py", OPS_PY);
    py.runPython(BOOT_PY);
    dispatch = py.pyimport("hwpx_web_ops").dispatch_json;
    const ready = call("versions", {});
    const want = assets.expect["python-hwpx"];
    if (want && ready.versions["python-hwpx"] !== want) {
      throw new HwpxError({
        code: "runtime/version-mismatch",
        message: `Expected python-hwpx ${want}, got ${ready.versions["python-hwpx"]}.`,
        context: { versions: ready.versions },
        suggestion: "Point assets.wheels at the pinned wheel, or pass assets.expect to accept another version.",
      });
    }
    say("ready", 3, 3);
    return { ...ready, assets: { pyodide: assets.pyodide, wheels: assets.wheelsFor(features).map((w) => w.spec) } };
  }

  function call(type, payload, bytes) {
    const res = dispatch(type, JSON.stringify(payload ?? {}), bytes ?? null);
    let json, blob;
    try {
      const pair = res.toJs();
      json = pair[0];
      blob = pair[1];
      if (blob && !(blob instanceof Uint8Array)) blob = new Uint8Array(blob);
    } finally {
      res.destroy?.();
    }
    const r = JSON.parse(json);
    if (!r.ok) throw new HwpxError(r.error);
    if (blob) r.result.bytes = blob;
    return r.result;
  }

  /**
   * Handle one request message. Returns the response message (never throws).
   * @param {{v:number,id:any,type:string,[k:string]:any}} msg
   * @param {(ev:object)=>void} emit  progress/log events
   */
  async function handle(msg, emit = () => {}) {
    const reply = (body) => ({ v: PROTOCOL_VERSION, id: msg && msg.id, ...body });
    try {
      if (!msg || msg.v !== PROTOCOL_VERSION) throw new HwpxError({ code: "protocol/version", message: `Expected protocol v${PROTOCOL_VERSION}.` });
      if (!REQUEST_TYPES.includes(msg.type)) throw new HwpxError({ code: "protocol/unknown-type", message: `Unknown message type ${JSON.stringify(msg.type)}.` });
      if (msg.type === "init") {
        if (!booting) booting = boot(msg.options || {}, (p) => emit({ v: PROTOCOL_VERSION, id: msg.id, type: "progress", ...p }));
        const ready = await booting;
        return reply({ type: "ready", ...ready });
      }
      if (!dispatch) throw new HwpxError({ code: "protocol/not-ready", message: "Send init first." });
      const { v, id, type, bytes, ...payload } = msg;
      const result = call(type, payload, bytes);
      return reply({ type: "result", result });
    } catch (e) {
      if (msg && msg.type === "init") booting = null;
      return reply({ type: "error", error: errorFrom(e).toJSON() });
    }
  }

  return { handle };
}
