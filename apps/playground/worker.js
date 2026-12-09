// SPDX-License-Identifier: Apache-2.0
// Playground worker: Pyodide + python-hwpx + python-hwpx-automation. Runs the user's Python.
//
// It is started by runner.html, a page the Playground loads in <iframe sandbox="allow-scripts"> (an opaque
// origin: no cookies, storage or DOM of the Playground). The Playground talks to it over a MessagePort;
// every request carries an id and gets one reply { id, ok, value | error }. Printed output streams as
// { type: "stdout" | "stderr", text } between requests.
const BASE = new URL("./", import.meta.url).href;
let py = null;
let port = null;
let bridge = null;

const post = (msg, transfer) => port.postMessage(msg, transfer || []);
const json = (v) => JSON.parse(v);

async function boot() {
  const t0 = performance.now();
  const cfg = await (await fetch(BASE + "config.json")).json();
  const status = (text) => post({ type: "status", text, ms: Math.round(performance.now() - t0) });
  status("Python 런타임 내려받는 중");
  const { loadPyodide } = await import(BASE + "pyodide/pyodide.mjs");
  py = await loadPyodide({ indexURL: BASE + "pyodide/", fullStdLib: false });
  status("lxml 불러오는 중");
  await py.loadPackage(["micropip", "lxml"], { messageCallback: () => {} });
  status("python-hwpx 설치 중");
  const micropip = py.pyimport("micropip");
  for (const w of cfg.wheels) await micropip.install(BASE + "wheels/" + w, { deps: false });
  const src = await (await fetch(BASE + "python/playground.py")).text();
  py.FS.mkdirTree("/bridge");
  py.FS.writeFile("/bridge/playground.py", src);
  py.runPython("import sys; sys.path.insert(0, '/bridge'); import playground, hwpx, json");
  bridge = py.pyimport("playground");
  const versions = bridge.setup().toJs({ dict_converter: Object.fromEntries });
  status("hwpx 미리보기 엔진 불러오는 중");
  py.runPython("import hwpx_automation.preview");
  // From here on, what Python prints is the user's: stream it to the page.
  py.setStdout({ batched: (text) => post({ type: "stdout", text }) });
  py.setStderr({ batched: (text) => post({ type: "stderr", text }) });
  return { versions, ms: Math.round(performance.now() - t0), pyodide: py.version };
}

function call(fn, ...args) {
  py.globals.set("_pg_args", JSON.stringify(args));
  return json(py.runPython(`json.dumps(playground.${fn}(*json.loads(_pg_args)), ensure_ascii=False)`));
}

const handlers = {
  boot,
  async run({ code }) {
    // Load Pyodide packages the code imports (only those shipped with the Playground are there).
    try {
      await py.loadPackagesFromImports(code, { messageCallback: () => {}, errorCallback: () => {} });
    } catch (e) {
      post({ type: "stderr", text: "패키지를 불러오지 못했습니다: " + String(e.message || e).split("\n")[0] });
    }
    return call("run", code);
  },
  putFile({ name, bytes, input }) {
    const path = "/work/" + name;
    py.FS.mkdirTree(path.slice(0, path.lastIndexOf("/")));
    py.FS.writeFile(path, new Uint8Array(bytes));
    if (input) bridge.set_input(name);
    return call("files");
  },
  getFile({ name }) {
    const data = py.FS.readFile("/work/" + name);
    return { name, bytes: data.buffer };
  },
  removeFile({ name }) {
    py.FS.unlink("/work/" + name);
    return call("files");
  },
  inspect: ({ name }) => call("inspect", name),
  preview: ({ name }) => call("preview", name),
  files: () => call("files"),
};

function attach(p) {
  port = p;
  port.onmessage = async (e) => {
    const { id, op, ...args } = e.data || {};
    if (!handlers[op]) return post({ id, ok: false, error: "unknown op " + op });
    try {
      const value = await handlers[op](args);
      post({ id, ok: true, value }, value && value.bytes ? [value.bytes] : []);
    } catch (err) {
      post({ id, ok: false, error: String((err && err.message) || err) });
    }
  };
}

self.onmessage = (e) => {
  if (e.data && e.data.type === "port" && !port) attach(e.ports[0]);
};
self.postMessage({ type: "loaded" });
