// SPDX-License-Identifier: Apache-2.0
// hwpx-web engine: python-hwpx + hwpx-school running in the browser (Pyodide), no server.
import { VERSIONS, PYODIDE_BASE } from "./versions.js";
import { SCHOOL_COMMIT, SCHOOL_FILES } from "./school-manifest.js";
import { BRIDGE_PY } from "./bridge.js";

const ROOT = "/hwpx-web";
const FEATURES = ["form", "report", "exam", "worksheet", "assessment"];
// When files come straight from the hwpx-school GitHub repo (tests before an npm release),
// the vendored sample lives under its original path.
const REPO_PATHS = { "exam/samples/합성서식_6문항.md": "exam/tests/fixtures/합성서식_6문항.md" };

function defaultSchoolBase() {
  try {
    return new URL("../school/", import.meta.url).href;
  } catch {
    return `https://cdn.jsdelivr.net/gh/airmang/hwpx-school@${SCHOOL_COMMIT}/`;
  }
}

async function fetchBytes(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return new Uint8Array(await r.arrayBuffer());
}

/**
 * Load the engine. Typical Canvas use:  const hwpx = await loadHwpx({ onProgress });
 * @param {object} [o]
 * @param {string[]} [o.features] subset of ["form","report","exam","worksheet","assessment"] (default: all)
 * @param {(p:{step:string,label:string,done:number,total:number})=>void} [o.onProgress]
 * @param {string} [o.schoolBase] where hwpx-school files live (default: this package's school/)
 * @param {"package"|"repo"} [o.schoolLayout] "repo" when schoolBase is the hwpx-school GitHub tree
 */
export async function loadHwpx(o = {}) {
  const features = (o.features || FEATURES).filter((f) => FEATURES.includes(f));
  const progress = o.onProgress || (() => {});
  const steps = [
    ["runtime", "실행 환경 준비"],
    ["engine", "한글 문서 엔진 설치"],
    ["school", "학교 문서 도구 불러오기"],
    ["ready", "준비 완료"],
  ];
  const say = (i) => progress({ step: steps[i][0], label: steps[i][1], done: i, total: steps.length - 1 });
  const t0 = performance.now();

  say(0);
  const { loadPyodide } = await import(/* @vite-ignore */ `${PYODIDE_BASE}pyodide.mjs`);
  const py = await loadPyodide({ indexURL: PYODIDE_BASE });
  await py.loadPackage(VERSIONS.pyodidePackages.base);

  say(1);
  const micropip = py.pyimport("micropip");
  for (const w of VERSIONS.wheels) {
    if (w.feature) continue;
    await micropip.install(`${w.name}==${w.version}`, { deps: false });
  }

  // Pinned single-module fixes. The path is found without importing the
  // package (an import would load the old module first and keep it), and
  // anything already imported from that package is dropped afterwards.
  for (const patch of VERSIONS.patches || []) {
    const file = py.runPython(`import sysconfig, os; os.path.join(sysconfig.get_paths()["purelib"], *"${patch.module}".split(".")) + ".py"`);
    py.FS.writeFile(file, await fetchBytes(patch.url));
    py.runPython(`import sys, importlib
top = "${patch.module}".split(".")[0]
for name in [m for m in sys.modules if m == top or m.startswith(top + ".")]:
    del sys.modules[name]
importlib.invalidate_caches()`);
  }

  say(2);
  const base = (o.schoolBase || defaultSchoolBase()).replace(/\/?$/, "/");
  const layout = o.schoolLayout || (base.includes("/gh/airmang/hwpx-school@") ? "repo" : "package");
  const school = { base, layout };
  // The document catalog (kinds, writing guides, markdown converters) is always there; it is small
  // and tells the app which features a request needs.
  await fetchSchool(py, school, CATALOG_DIRS);
  py.FS.mkdirTree(`${ROOT}/py`);
  py.FS.mkdirTree(`${ROOT}/out`);
  py.FS.writeFile(`${ROOT}/py/hwpx_web_bridge.py`, BRIDGE_PY);
  py.runPython(`import os, sys
os.environ["HWPX_WEB_SCHOOL"] = "${ROOT}/school"
os.environ["HWPX_WEB_OUT"] = "${ROOT}/out"
os.environ.setdefault("HWPX_SCHOOL_HOME", "${ROOT}/home")
sys.path.insert(0, "${ROOT}/py")
import hwpx_web_bridge`);
  const engine = new HwpxEngine(py, { features: [], loadMs: 0 }, school);
  await engine.ensure(features);
  say(3);
  engine.info.loadMs = Math.round(performance.now() - t0);
  return engine;
}

// hwpx-school folders that hold the document catalog (no engine; pure Python + catalog.json).
const CATALOG_DIRS = ["openwebui/"];

async function fetchSchool(py, school, prefixes) {
  const wanted = SCHOOL_FILES.filter((f) => prefixes.some((p) => f.startsWith(p)));
  const enc = (p) => p.split("/").map(encodeURIComponent).join("/");
  for (let i = 0; i < wanted.length; i += 12) {
    await Promise.all(
      wanted.slice(i, i + 12).map(async (f) => {
        const from = school.layout === "repo" ? REPO_PATHS[f] || f : f;
        const bytes = await fetchBytes(school.base + enc(from));
        const dest = `${ROOT}/school/${f}`;
        py.FS.mkdirTree(dest.slice(0, dest.lastIndexOf("/")));
        py.FS.writeFile(dest, bytes);
      }),
    );
  }
}

export class HwpxError extends Error {
  constructor(message, trace) {
    super(message);
    this.name = "HwpxError";
    this.trace = trace;
  }
}

export class HwpxEngine {
  constructor(py, info, school) {
    this.py = py;
    this.info = info;
    this._school = school;
    this._call = py.globals.get("hwpx_web_bridge").call;
  }

  /** Load more engines into this runtime (e.g. after the request shows which document is wanted). */
  async ensure(features = []) {
    const add = features.filter((f) => FEATURES.includes(f) && !this.info.features.includes(f));
    if (!add.length) return this;
    const pkgs = add.flatMap((f) => VERSIONS.pyodidePackages[f] || []);
    if (pkgs.length) await this.py.loadPackage(pkgs);
    const micropip = this.py.pyimport("micropip");
    for (const w of VERSIONS.wheels) if (w.feature && add.includes(w.feature)) await micropip.install(`${w.name}==${w.version}`, { deps: false });
    await fetchSchool(this.py, this._school, add.map((f) => `${f}/`));
    this.py.runPython("import importlib; importlib.invalidate_caches()");
    this.info.features = [...this.info.features, ...add];
    return this;
  }

  /** Document kinds this runtime can make, from hwpx-school: [{종류, 엔진, 설명}]. */
  docKinds() { return this.call("doc_kinds", { engines: FEATURES }); }

  /** hwpx-school's writing guide for one kind (what the manuscript looks like, which fields, rules). */
  docGuide(kind) { return this.call("doc_guide", { kind }); }

  /** Build a document from a manuscript written per docGuide(kind). Loads the needed engine first. */
  async makeDoc(kind, markdown, { name, profile = {} } = {}) {
    const spec = this.call("doc_spec", { kind });
    await this.ensure([spec.engine]);
    const r = this.call("make_doc", { kind, markdown, stem: name || kind, profile });
    return { ...r, files: (r.files || []).map((f) => ({ label: f.label, name: f.name, bytes: this._take(f.file) })) };
  }

  /** Low-level: call a bridge function with keyword args. */
  call(fn, args = {}) {
    const r = JSON.parse(this._call(fn, JSON.stringify(args)));
    if (!r.ok) throw new HwpxError(r.error, r.trace);
    return r.result;
  }

  _take(path) {
    if (!path) return null;
    const bytes = this.py.FS.readFile(path);
    try { this.py.FS.unlink(path); } catch { /* already gone */ }
    return bytes;
  }

  versions() { return { ...this.call("versions"), schoolCommit: SCHOOL_COMMIT, pyodide: VERSIONS.pyodide }; }

  /** Read the plain text of a .hwpx/.hwp file (Uint8Array). */
  readText(bytes, limit = 20000) {
    const p = `${ROOT}/out/_in_${Date.now()}.bin`;
    this.py.FS.writeFile(p, bytes);
    try { return this.call("read_text", { path: p, limit }); } finally { this.py.FS.unlink(p); }
  }

  /** Open a teacher's .hwpx or .hwp (converted). Returns { bytes (hwpx), outline, complete, converted }. */
  openFile(bytes, name = "문서.hwpx") {
    const p = `${ROOT}/out/_in_${Date.now()}.bin`;
    this.py.FS.writeFile(p, bytes);
    try {
      const r = this.call("open_file", { path: p, name: `_open_${Date.now()}.hwpx` });
      return { ...r, bytes: this._take(r.file), name };
    } finally { this.py.FS.unlink(p); }
  }

  /** Apply edits to a teacher's file: changes {outline id: new text}, replace [{찾기, 바꿀글}]. */
  editFile(bytes, { changes = {}, replace = [], name = "고친 문서.hwpx" } = {}) {
    const p = `${ROOT}/out/_in_${Date.now()}.bin`;
    this.py.FS.writeFile(p, bytes);
    try {
      const r = this.call("edit_file", { path: p, changes, replace, name: `_edit_${Date.now()}.hwpx` });
      return { ...r, bytes: this._take(r.file), name };
    } finally { this.py.FS.unlink(p); }
  }

  /** Engine layout preview of .hwpx bytes: { pages: [html, ...], tier, badge }. Breaks are estimates. */
  previewPages(bytes, title = "문서") {
    const p = `${ROOT}/out/_pv_${Date.now()}.hwpx`;
    this.py.FS.writeFile(p, bytes);
    try { return this.call("preview_pages", { path: p, title }); } finally { this.py.FS.unlink(p); }
  }

  newDocument({ title = "", paragraphs = [], name = "문서.hwpx" } = {}) {
    const r = this.call("new_document", { title, paragraphs, name });
    return { ...r, bytes: this._take(r.file), name };
  }

  /** Form kits that ship a sample form: { kitId: { name, about, forms: { formName: { fields, defaults } } } } */
  formKits() { return this.call("form_kits"); }

  fillForm({ kit, form, values, name = `${form || "양식"}.hwpx` }) {
    const r = this.call("fill_form", { kit, form, values, name });
    return { ...r, bytes: this._take(r.file), name };
  }

  reportRoles() { return this.call("report_roles"); }

  /** The kit's worked example plan: kind "계획" or "결과보고". Handy as a few-shot for Gemini. */
  reportExample(kind = "계획") {
    const p = `${ROOT}/school/report/kits/standard/예시_${kind}.json`;
    return JSON.parse(new TextDecoder().decode(this.py.FS.readFile(p)));
  }

  makeReport(plan, { name = "보고서.hwpx" } = {}) {
    const r = this.call("make_report", { plan, name });
    return { ...r, bytes: this._take(r.file), name };
  }

  examSample() { return this.call("exam_sample"); }
  lintExam(md) { return this.call("lint_exam", { md }); }

  composeExam(md, { stem = "시험지" } = {}) {
    const r = this.call("compose_exam", { md, stem });
    if (!r.ok) return r;
    const files = {};
    for (const [label, path] of Object.entries(r.files)) files[label] = { name: `${stem}_${label}.hwpx`, bytes: this._take(path) };
    return { ...r, files };
  }

  /** Worksheet markdown -> { ok, files: { hwpx: {name, bytes}, docx: {name, bytes} }, pages } or { ok:false, lint }. */
  composeWorksheet(md, { school = "", teacher = "", subject = "", stem = "학습지" } = {}) {
    const r = this.call("compose_worksheet", { md, school, teacher, subject, stem });
    if (!r.ok) return r;
    const files = {};
    for (const [ext, path] of Object.entries(r.files)) files[ext] = { name: `${stem}.${ext}`, bytes: this._take(path) };
    return { ...r, files };
  }

  /** Assessment markdown -> { ok, files: { 학생용, 정답용 } } (answers are memos in 정답용) or { ok:false, lint }. */
  composeAssessment(md, { stem = "수행평가" } = {}) {
    const r = this.call("compose_assessment", { md, stem });
    if (!r.ok) return r;
    const files = {};
    for (const [label, path] of Object.entries(r.files)) files[label] = { name: `${stem}_${label}.hwpx`, bytes: this._take(path) };
    return { ...r, files };
  }
}

/** Save bytes as a file download (works inside Gemini Canvas). */
export function download(bytes, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([bytes], { type: /\.docx$/i.test(name) ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document" : "application/vnd.hancom.hwpx" }));
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
}
