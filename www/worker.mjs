// Web Worker: self-hosted pinned Pyodide + lxml + python-hwpx wheel (deps=False), then probe/probe.py.
// Query params: pyodide=<version> wheel=<file name in /vendor/wheels/> limit=<n files, optional>
const params = new URL(self.location.href).searchParams;
const PYV = params.get("pyodide");
const WHEEL = params.get("wheel");
const LIMIT = params.get("limit");
const t = {};
const T0 = performance.now();
const mark = (k) => (t[k] = Math.round(performance.now() - T0));
const heap = (py) => py._module.HEAP8.length; // WASM linear memory only grows, so this is the peak

async function bytes(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return new Uint8Array(await r.arrayBuffer());
}

self.onmessage = async () => {
  try {
    const { loadPyodide } = await import(`/vendor/pyodide-${PYV}/pyodide.mjs`);
    const py = await loadPyodide({ indexURL: `/vendor/pyodide-${PYV}/` });
    mark("runtime_ready");
    await py.loadPackage(["micropip", "lxml"]);
    mark("lxml_loaded");
    await py.pyimport("micropip").install(`/vendor/wheels/${WHEEL}`, { deps: false });
    mark("wheel_installed");
    py.runPython("import hwpx");
    mark("hwpx_imported");
    const heapAfterImport = heap(py);

    // Stage the corpus and the probe in the in-memory FS, 16 fetches at a time.
    py.FS.mkdirTree("/corpus");
    // Stage every file (scenarios use fixed fixtures); LIMIT only narrows the corpus loop in probe.run_all.
    const names = (await (await fetch("/vendor/corpus.txt")).text()).trim().split("\n");
    for (let i = 0; i < names.length; i += 16) {
      await Promise.all(
        names.slice(i, i + 16).map(async (n) => py.FS.writeFile(`/corpus/${n}`, await bytes(`/vendor/corpus/${encodeURIComponent(n)}`))),
      );
    }
    py.FS.writeFile("/home/pyodide/probe.py", await (await fetch("/probe/probe.py")).text());
    mark("inputs_staged");

    // Cold vs warm cost of the smallest create+save.
    const firstOps = py
      .runPython(`
import time
from hwpx import HwpxDocument
def _one():
    t = time.perf_counter(); d = HwpxDocument.new(); d.add_paragraph("안녕하세요."); d.to_bytes()
    return round((time.perf_counter() - t) * 1000, 1)
[_one(), _one(), _one()]`)
      .toJs();
    mark("first_ops");

    const result = py.runPython(`
import sys, json
sys.path.insert(0, "/home/pyodide")
import probe
json.dumps(probe.run_all("/corpus", ${LIMIT ? +LIMIT : "None"}), ensure_ascii=False, default=str)`);
    mark("probe_done");
    self.postMessage({ ok: true, timings: t, first_ops_ms: firstOps, heap_after_import: heapAfterImport, heap_peak: heap(py), result });
  } catch (e) {
    self.postMessage({ ok: false, timings: t, error: String((e && e.stack) || e) });
  }
};
