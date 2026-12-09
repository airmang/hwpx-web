// SPDX-License-Identifier: Apache-2.0
// python-hwpx Playground page. The Python itself runs in runner.html (sandboxed iframe → Web Worker).
import { EditorView, basicSetup } from "codemirror";
import { keymap, Decoration } from "@codemirror/view";
import { StateEffect, StateField, Prec } from "@codemirror/state";
import { indentUnit } from "@codemirror/language";
import { python } from "@codemirror/lang-python";

const $ = (id) => document.getElementById(id);
const STORE = "hwpx-playground:code";

// ───────────────────────────────────────────── runner (sandboxed iframe + worker)

class Runner {
  constructor(handlers) {
    this.handlers = handlers;
    this.pending = new Map();
    this.seq = 0;
    this.onWindowMessage = this.onWindowMessage.bind(this);
    window.addEventListener("message", this.onWindowMessage);
  }

  start() {
    this.stop();
    this.ready = new Promise((resolve, reject) => (this.readyHooks = { resolve, reject }));
    const frame = document.createElement("iframe");
    frame.hidden = true;
    frame.title = "python-hwpx runner";
    // allow-scripts only: opaque origin, no same-origin access, no popups, no top navigation.
    frame.setAttribute("sandbox", "allow-scripts");
    frame.src = "runner.html";
    this.frame = frame;
    document.body.append(frame);
    return this.ready;
  }

  stop() {
    if (this.frame) this.frame.remove();
    this.frame = null;
    if (this.port) this.port.close();
    this.port = null;
    for (const { reject } of this.pending.values()) reject(new Error("런타임을 다시 시작했습니다."));
    this.pending.clear();
  }

  onWindowMessage(e) {
    if (!this.frame || e.source !== this.frame.contentWindow || e.data?.type !== "runner-ready") return;
    const { port1, port2 } = new MessageChannel();
    this.port = port1;
    port1.onmessage = (m) => this.onPortMessage(m.data);
    this.frame.contentWindow.postMessage({ type: "port" }, "*", [port2]);
    this.request("boot").then(this.readyHooks.resolve, this.readyHooks.reject);
  }

  onPortMessage(msg) {
    if (msg.id != null && this.pending.has(msg.id)) {
      const { resolve, reject } = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      msg.ok ? resolve(msg.value) : reject(new Error(msg.error));
      return;
    }
    if (msg.type === "fatal") this.readyHooks?.reject(new Error(msg.text));
    this.handlers[msg.type]?.(msg);
  }

  request(op, args = {}, transfer = []) {
    if (!this.port) return Promise.reject(new Error("런타임이 아직 준비되지 않았습니다."));
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.port.postMessage({ id, op, ...args }, transfer);
    });
  }
}

// ───────────────────────────────────────────── state

const state = {
  booted: false,
  busy: false,
  input: null, // { name, bytes: ArrayBuffer } the user opened; re-staged after a restart
  current: null, // file under /work shown in preview/report
  files: [],
  examples: [],
};

// ───────────────────────────────────────────── console

const out = $("console");
function write(text, cls) {
  const span = document.createElement("span");
  if (cls) span.className = cls;
  span.textContent = text;
  out.append(span);
  out.scrollTop = out.scrollHeight;
}
const line = (text, cls) => write(text + "\n", cls);

function setStatus(text, busy = false) {
  $("status").textContent = text;
  $("status").classList.toggle("busy", busy);
}

// ───────────────────────────────────────────── editor

const setErrorLine = StateEffect.define();
const errorLine = StateField.define({
  create: () => Decoration.none,
  update(deco, tr) {
    deco = deco.map(tr.changes);
    for (const e of tr.effects) {
      if (e.is(setErrorLine)) {
        deco = Decoration.none;
        if (e.value && e.value <= tr.state.doc.lines) {
          const l = tr.state.doc.line(e.value);
          deco = Decoration.set([Decoration.line({ class: "cm-error-line" }).range(l.from)]);
        }
      }
    }
    if (tr.docChanged) deco = Decoration.none;
    return deco;
  },
  provide: (f) => EditorView.decorations.from(f),
});

const editor = new EditorView({
  parent: $("editor"),
  doc: "",
  extensions: [
    basicSetup,
    python(),
    indentUnit.of("    "),
    errorLine,
    Prec.highest(keymap.of([{ key: "Mod-Enter", run: () => (run(), true) }, { key: "Shift-Enter", run: () => (run(), true) }])),
    EditorView.updateListener.of((u) => u.docChanged && localStorage.setItem(STORE, u.state.doc.toString())),
  ],
});
const getCode = () => editor.state.doc.toString();
function setCode(code) {
  editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: code } });
}
function markError(lineNo) {
  editor.dispatch({ effects: setErrorLine.of(lineNo) });
  if (lineNo && lineNo <= editor.state.doc.lines) {
    const l = editor.state.doc.line(lineNo);
    editor.dispatch({ selection: { anchor: l.from }, scrollIntoView: true });
  }
}

// ───────────────────────────────────────────── examples

async function loadExamples() {
  const data = await (await fetch("examples.json")).json();
  state.examples = data.examples;
  const sel = $("examples");
  sel.replaceChildren(new Option("예제를 고르세요", ""));
  const groups = new Map();
  for (const ex of data.examples) {
    if (!groups.has(ex.group)) {
      const g = document.createElement("optgroup");
      g.label = ex.group;
      groups.set(ex.group, g);
      sel.append(g);
    }
    groups.get(ex.group).append(new Option(ex.title, ex.id));
  }
  return data;
}

function showExample(id, { replace = true } = {}) {
  const ex = state.examples.find((e) => e.id === id);
  if (!ex) return;
  if (replace) setCode(ex.code);
  $("examples").value = id;
  const src = $("example-source");
  src.replaceChildren();
  if (ex.url) {
    const a = document.createElement("a");
    a.href = ex.url;
    a.target = "_blank";
    a.rel = "noopener";
    a.textContent = `출처: ${ex.source}`;
    src.append(a);
  } else {
    src.textContent = ex.source || "";
  }
}

// ───────────────────────────────────────────── share link (code in the URL hash, deflate + base64url)

async function pack(text) {
  const s = new Blob([text]).stream().pipeThrough(new CompressionStream("deflate-raw"));
  const bytes = new Uint8Array(await new Response(s).arrayBuffer());
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
async function unpack(str) {
  const bin = atob(str.replace(/-/g, "+").replace(/_/g, "/"));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  const s = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return await new Response(s).text();
}

// ───────────────────────────────────────────── runtime lifecycle

const runner = new Runner({
  status: (m) => setStatus(`${m.text} · ${(m.ms / 1000).toFixed(1)}초`, true),
  stdout: (m) => write(m.text + "\n"),
  stderr: (m) => write(m.text + "\n", "err"),
});

async function boot(reason) {
  state.booted = false;
  $("run").disabled = true;
  setStatus("런타임 시작 중", true);
  const t0 = performance.now();
  try {
    const info = await runner.start();
    const v = info.versions;
    $("v-hwpx").textContent = `python-hwpx ${v["python-hwpx"]}`;
    $("v-auto").textContent = `python-hwpx-automation ${v["python-hwpx-automation"]}`;
    $("v-py").textContent = `Pyodide ${info.pyodide} · Python ${v.python}`;
    state.booted = true;
    state.files = [];
    renderFiles();
    const sec = ((performance.now() - t0) / 1000).toFixed(1);
    setStatus(`준비됨 · ${sec}초`);
    line(`${reason || "런타임 준비됨"} (${sec}초)`, "sys");
    if (state.input) await stageInput(state.input);
    $("run").disabled = false;
  } catch (e) {
    setStatus("시작 실패");
    line("런타임을 시작하지 못했습니다: " + e.message, "err");
  }
}

async function restart() {
  if (state.busy) line("실행을 멈췄습니다.", "sys");
  state.busy = false;
  setRunLabel(false);
  clearViews();
  await boot("다시 시작했습니다");
}

function setRunLabel(running) {
  const b = $("run");
  b.innerHTML = running ? "실행 중…" : "실행 <kbd>Ctrl</kbd>+<kbd>Enter</kbd>";
}

// ───────────────────────────────────────────── run

async function run() {
  if (!state.booted || state.busy) return;
  state.busy = true;
  setRunLabel(true);
  $("run").disabled = true;
  markError(null);
  const now = new Date().toLocaleTimeString("ko-KR", { hour12: false });
  line(`── 실행 ${now}`, "sep");
  setStatus("실행 중 (멈추려면 [다시 시작])", true);
  try {
    const r = await runner.request("run", { code: getCode() });
    state.files = r.files;
    if (r.error) {
      line(r.error.traceback.trimEnd(), "err");
      markError(r.error.line);
      setStatus(`오류 · ${r.error.type}`);
    } else {
      setStatus(`완료 · ${r.ms} ms`);
    }
    const docs = r.changed.filter((n) => /\.hwpx$/i.test(n));
    for (const n of r.changed) line(`저장됨: /work/${n}`, "sys");
    renderFiles();
    if (docs.length) await show(docs[docs.length - 1]);
  } catch (e) {
    if (!/다시 시작/.test(e.message)) line("실행 실패: " + e.message, "err");
  } finally {
    state.busy = false;
    setRunLabel(false);
    $("run").disabled = !state.booted;
  }
}

// ───────────────────────────────────────────── files

const fmtSize = (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`);

function renderFiles() {
  const body = $("files").tBodies[0];
  body.replaceChildren();
  if (!state.files.length) {
    const tr = body.insertRow();
    const td = tr.insertCell();
    td.colSpan = 3;
    td.className = "empty";
    td.textContent = "작업 폴더(/work)가 비어 있습니다.";
    return;
  }
  for (const f of state.files) {
    const tr = body.insertRow();
    if (f.name === state.current) tr.className = "current";
    tr.insertCell().textContent = f.name + (state.input && f.name === state.input.name ? "  (연 파일 · INPUT)" : "");
    const size = tr.insertCell();
    size.className = "num";
    size.textContent = fmtSize(f.size);
    const act = tr.insertCell();
    if (/\.hwpx?$/i.test(f.name)) act.append(button("보기", () => show(f.name)));
    act.append(button("내려받기", () => download(f.name)));
  }
}
function button(label, onclick) {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = label;
  b.onclick = onclick;
  return b;
}

async function openFile(file) {
  if (!file) return;
  if (!/\.hwpx?$/i.test(file.name)) {
    line(`${file.name}: .hwpx 또는 .hwp 파일만 열 수 있습니다.`, "err");
    return;
  }
  const bytes = await file.arrayBuffer();
  const name = file.name.replace(/[\\/]/g, "_");
  state.input = { name, bytes };
  $("input-name").textContent = `INPUT = /work/${name}`;
  if (!state.booted) {
    line(`${name}을(를) 열었습니다. 런타임이 준비되면 올립니다.`, "sys");
    return;
  }
  await stageInput(state.input);
}

async function stageInput(input) {
  const { name, bytes } = input;
  const files = await runner.request("putFile", { name, bytes: bytes.slice(0), input: true });
  if (input !== state.input) return;
  state.files = files;
  line(`열었습니다: /work/${name} (${fmtSize(bytes.byteLength)}) · 코드에서는 INPUT`, "sys");
  renderFiles();
  await show(name);
}

async function download(name) {
  const { bytes } = await runner.request("getFile", { name });
  const blob = new Blob([bytes], { type: /\.hwpx$/i.test(name) ? "application/hwp+zip" : "application/octet-stream" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name.split("/").pop();
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

// ───────────────────────────────────────────── preview + report

function clearViews() {
  state.current = null;
  $("doc-name").textContent = "";
  $("download").disabled = true;
  $("preview-bar").hidden = true;
  $("pages").innerHTML = '<div class="empty"><p>코드를 실행해 <code>.hwpx</code>를 저장하거나 [파일 열기]로 문서를 열면 여기에 쪽 모양 그대로 나타납니다.</p></div>';
  $("report").innerHTML = '<p class="empty">문서를 열거나 만들면 구조와 검증 결과가 나옵니다.</p>';
}

let showSeq = 0;
async function show(name) {
  const seq = ++showSeq;
  state.current = name;
  $("doc-name").textContent = name;
  $("download").disabled = false;
  renderFiles();
  setStatus(`미리보기 그리는 중 · ${name}`, true);
  const [prev, rep] = await Promise.allSettled([runner.request("preview", { name }), runner.request("inspect", { name })]);
  if (seq !== showSeq) return;
  if (prev.status === "fulfilled") renderPreview(prev.value);
  else renderPreview({ ok: false, error: prev.reason.message });
  if (rep.status === "fulfilled") renderReport(rep.value);
  else renderReport({ ok: false, error: rep.reason.message });
  const pv = prev.value;
  setStatus(pv && pv.ok ? `미리보기 ${pv.pages.length}쪽 · ${pv.ms} ms` : "미리보기 실패");
}

const MM = 96 / 25.4;
// Each preview frame asks for its page once it has loaded; the reply is the page HTML.
const pageHtml = new WeakMap();
window.addEventListener("message", (e) => {
  if (e.data?.type !== "preview-ready") return;
  const iframe = [...document.querySelectorAll("#pages iframe")].find((f) => f.contentWindow === e.source);
  const html = iframe && pageHtml.get(iframe);
  if (html == null) return;
  pageHtml.delete(iframe);
  e.source.postMessage({ html }, "*");
});
let lastPreview = null;
function renderPreview(p) {
  lastPreview = p;
  const host = $("pages");
  host.replaceChildren();
  if (!p.ok) {
    $("preview-bar").hidden = true;
    host.innerHTML = '<div class="empty"></div>';
    host.firstChild.textContent = "미리보기를 그리지 못했습니다: " + p.error;
    return;
  }
  $("preview-bar").hidden = false;
  const lim = p.limitations.reduce((n, l) => n + l.count, 0);
  $("preview-badge").textContent = `${p.badge}${lim ? ` · 근사 ${lim}곳(구조·검증 탭)` : ""}`;
  p.pages.forEach((html, i) => {
    const size = p.sizes[i] || { w: 210, h: 297 };
    const page = document.createElement("div");
    page.className = "page";
    const label = document.createElement("div");
    label.className = "label";
    label.innerHTML = `<span>${i + 1} / ${p.pages.length}쪽</span><span>${Math.round(size.w)} × ${Math.round(size.h)} mm</span>`;
    const frame = document.createElement("div");
    frame.className = "frame";
    const iframe = document.createElement("iframe");
    // The page HTML comes from the document: scripts only (the renderer's own fitting script), opaque origin.
    iframe.setAttribute("sandbox", "allow-scripts");
    iframe.setAttribute("title", `${p.name} ${i + 1}쪽`);
    iframe.setAttribute("loading", i > 2 ? "lazy" : "eager");
    iframe.src = "preview.html";
    pageHtml.set(iframe, html);
    iframe.dataset.w = size.w * MM;
    iframe.dataset.h = size.h * MM;
    frame.append(iframe);
    page.append(label, frame);
    host.append(page);
  });
  fitPages();
}

function fitPages() {
  const host = $("pages");
  const zoom = $("zoom").value;
  const avail = host.clientWidth - 36;
  for (const iframe of host.querySelectorAll("iframe")) {
    const w = +iframe.dataset.w, h = +iframe.dataset.h;
    const s = zoom === "fit" ? Math.min(1.25, avail / w) : +zoom;
    iframe.style.width = `${w}px`;
    iframe.style.height = `${h}px`;
    iframe.style.transform = `scale(${s})`;
    const frame = iframe.parentElement;
    frame.style.width = `${w * s + 2}px`;
    frame.style.height = `${h * s + 2}px`;
    frame.parentElement.style.width = `${w * s + 2}px`;
  }
}

// Is a font face installed here? Compare text width against two generic fallbacks.
function fontInstalled(face) {
  const c = fontInstalled.ctx || (fontInstalled.ctx = document.createElement("canvas").getContext("2d"));
  const sample = "가나다라마바사 한글 HWPX 0123 ㈜※";
  return ["monospace", "serif"].some((base) => {
    c.font = `32px ${base}`;
    const a = c.measureText(sample).width;
    c.font = `32px "${face.replace(/"/g, "")}", ${base}`;
    return c.measureText(sample).width !== a;
  });
}

function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) n[k] = v;
  n.append(...kids.filter((k) => k != null));
  return n;
}
function table(head, rows) {
  const t = el("table", { className: "ruled" });
  if (head) t.createTHead().append(el("tr", {}, ...head.map((h) => el("th", {}, h))));
  const b = t.createTBody();
  for (const r of rows) b.append(el("tr", {}, ...r.map((c) => (c instanceof Node ? el("td", {}, c) : el("td", { className: typeof c === "number" ? "num" : "" }, String(c ?? ""))))));
  return t;
}

function renderReport(r) {
  const host = $("report");
  host.replaceChildren();
  if (!r.ok) {
    host.append(el("div", { className: "verdict" }, el("b", {}, "열 수 없음"), el("span", {}, r.error)));
    return;
  }
  const errors = r.issues.filter((i) => /error/i.test(i.severity)).length;
  host.append(el("div", { className: "verdict" },
    el("b", {}, r.valid ? "검증 통과" : `문제 ${r.issues.length}건`),
    el("span", {}, `${r.name} · ${fmtSize(r.size)} · 스키마 검사 ${r.validatedParts.length}개 파트${errors ? ` · 오류 ${errors}` : ""}${r.converted ? " · HWP에서 변환해 읽음" : ""} · ${r.ms} ms`)));

  if (r.issues.length) {
    host.append(el("h3", {}, "검증 문제"));
    host.append(table(["수준", "파트", "줄", "내용"], r.issues.map((i) => [i.severity, i.part, i.line ?? "", i.message])));
  }

  host.append(el("h3", {}, "구성"));
  const counts = el("dl", { className: "counts" });
  for (const [k, v] of Object.entries(r.counts)) counts.append(el("div", {}, el("dt", {}, k), el("dd", {}, v == null ? "—" : String(v))));
  host.append(counts);

  if (r.pages.length) {
    host.append(el("h3", {}, "용지"));
    host.append(table(["구역", "크기(mm)", "방향", "여백 위·아래·왼·오른(mm)"], r.pages.map((p) => [
      p.section, `${p.widthMm ?? "?"} × ${p.heightMm ?? "?"}`, p.landscape === "WIDELY" ? "세로" : p.landscape === "NARROWLY" ? "가로" : p.landscape ?? "",
      p.margins ? `${p.margins.top} · ${p.margins.bottom} · ${p.margins.left} · ${p.margins.right}` : "",
    ])));
  }

  // Fonts: which faces the file names, and whether this computer has them (else the preview substitutes).
  const faces = [...new Set(r.fonts.filter((f) => ["HANGUL", "LATIN"].includes(f.lang)).map((f) => f.face))];
  if (faces.length) {
    host.append(el("h3", {}, "글꼴"));
    host.append(table(["문서의 글꼴", "이 컴퓨터"], faces.map((f) => [f, fontInstalled(f) ? "있음 (그대로 표시)" : "없음 (비슷한 글꼴로 대신 표시)"])));
  }

  if (r.tables.length) {
    host.append(el("h3", {}, `표 ${r.tables.length}개`));
    host.append(table(["#", "행 × 열", "위치", "첫 칸 글"], r.tables.map((t, i) => [i, `${t.rows} × ${t.cols}`, t.nested ? "칸 안" : "본문", t.first])));
  }

  if (lastPreview?.ok && lastPreview.name === r.name && (lastPreview.limitations.length || lastPreview.warnings.length)) {
    const d = el("details", {}, el("summary", {}, `미리보기 근사 ${lastPreview.limitations.length}종`));
    d.append(table(["종류", "까닭", "곳"], lastPreview.limitations.map((l) => [l.kind, l.reason, l.count])));
    host.append(d);
  }

  const parts = el("details", {}, el("summary", {}, `패키지 파트 ${r.parts.length}개`));
  parts.append(table(["파트", "크기"], r.parts.map((p) => [p.name, p.size == null ? "" : fmtSize(p.size)])));
  host.append(parts);

  const text = el("details", {}, el("summary", {}, "평문"));
  text.append(el("pre", { className: "plain" }, r.text || "(글 없음)"));
  host.append(text);
}

// ───────────────────────────────────────────── tabs

for (const tab of document.querySelectorAll('[role="tab"]')) {
  tab.onclick = () => {
    for (const t of document.querySelectorAll('[role="tab"]')) {
      const on = t === tab;
      t.setAttribute("aria-selected", String(on));
      $(t.getAttribute("aria-controls")).hidden = !on;
    }
    if (tab.id === "tab-preview") fitPages();
  };
}

// ───────────────────────────────────────────── wiring

$("run").onclick = run;
$("restart").onclick = restart;
$("clear").onclick = () => out.replaceChildren();
$("open").onclick = () => $("file").click();
$("file").onchange = (e) => openFile(e.target.files[0]).finally(() => (e.target.value = ""));
$("download").onclick = () => state.current && download(state.current);
$("zoom").onchange = fitPages;
$("examples").onchange = (e) => e.target.value && showExample(e.target.value);
$("share").onclick = async () => {
  const url = `${location.origin}${location.pathname}#code=${await pack(getCode())}`;
  try {
    await navigator.clipboard.writeText(url);
    line("코드가 담긴 링크를 복사했습니다. (연 파일은 담기지 않습니다)", "sys");
  } catch {
    window.prompt("공유 링크를 복사하세요.", url);
  }
};
new ResizeObserver(() => fitPages()).observe($("pages"));
for (const ev of ["dragover", "drop"]) {
  document.addEventListener(ev, (e) => {
    e.preventDefault();
    if (ev === "drop") openFile(e.dataTransfer.files[0]);
  });
}

// ───────────────────────────────────────────── start

(async () => {
  const booting = boot();
  try {
    await loadExamples();
  } catch (e) {
    line("예제 목록을 불러오지 못했습니다: " + e.message, "err");
  }
  const hash = new URLSearchParams(location.hash.slice(1));
  if (hash.get("code")) {
    try {
      setCode(await unpack(hash.get("code")));
      history.replaceState(null, "", location.pathname + location.search);
      $("example-source").textContent = "공유 링크의 코드";
    } catch {
      line("링크의 코드를 읽지 못했습니다.", "err");
    }
  } else if (hash.get("example")) {
    showExample(hash.get("example"));
    history.replaceState(null, "", location.pathname + location.search);
  } else if (localStorage.getItem(STORE) !== null) {
    setCode(localStorage.getItem(STORE));
    $("example-source").textContent = "지난번 코드";
  } else if (state.examples[0]) {
    showExample(state.examples[0].id);
  }
  await booting;
})();

window.playground = { state, run, restart, openFile, show, runner, setCode, getCode };
