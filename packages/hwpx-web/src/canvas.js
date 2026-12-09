// SPDX-License-Identifier: Apache-2.0
// hwpx-web/canvas: the whole Gemini Canvas app is one call, mountDoc(DOC).
// The teacher shapes the document by chatting with Gemini; Gemini only rewrites the DOC object.
// This screen shows the document as paper and offers the .hwpx download. No menus, no forms.
import { loadHwpx } from "./engine.js";
import { askGemini } from "./gemini.js";
import { VERSIONS } from "./versions.js";
import { h, injectStyles, toast } from "./ui.js";

// A real <a download> link, made when the file is ready. Inside Gemini Canvas a script-made click
// was sometimes ignored on the first press; a native link the teacher clicks is the browser's own path.
function saveLink(bytes, name, label, cls = "") {
  const href = URL.createObjectURL(new Blob([bytes], { type: /\.docx$/i.test(name) ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document" : "application/vnd.hancom.hwpx" }));
  return h("a", { class: `hw-btn ${cls}`.trim(), href, download: name }, label);
}

const DOC_CSS = `
html,body{background:#ecece9}
.dc-bar{position:sticky;top:0;z-index:5;background:var(--paper);border-bottom:1px solid var(--rule);display:flex;align-items:center;gap:12px;padding:10px 20px;flex-wrap:wrap}
.dc-bar .t{font-family:var(--serif);font-weight:700;font-size:var(--text-heading);line-height:1.3}
.dc-bar .k{color:var(--muted);font-size:var(--text-sm)}
.dc-bar .sp{flex:1}
.dc-bar .st{font-size:var(--text-sm);color:var(--muted)}
.dc-bar .st.ready::before{content:"";display:inline-block;width:7px;height:7px;background:var(--seal);margin-right:7px;vertical-align:1px}
.dc-notes{max-width:794px;margin:16px auto 0;padding:0 12px}
.dc-notes .hw-note{margin:0 0 8px;font-size:var(--text-sm)}
.dc-wrap{padding:20px 12px 64px}
.dc-pages{max-width:1123px;margin:0 auto}
.dc-slot{width:794px;max-width:100%;overflow:hidden;margin:0 auto 18px;background:#fff;box-shadow:0 0 0 1px #cfd4dc,0 6px 18px rgba(15,23,42,.16)}
.dc-frame{display:block;width:794px;border:0;transform-origin:0 0;background:#fff}
.dc-tabs{max-width:794px;margin:0 auto 8px;padding:0 12px}
.dc-wait,.dc-empty{background:var(--paper);max-width:794px;margin:12mm auto;padding:72px 60px;box-shadow:0 0 0 1px #cfd4dc,0 6px 18px rgba(15,23,42,.16);font-family:var(--serif);text-align:center}
.dc-wait{color:var(--muted);min-height:400px;display:grid;place-items:center}
.dc-empty{min-height:700px;display:grid;place-items:center}
.dc-empty h1{font-size:26px;margin:0 0 10px}
.dc-empty .m{color:#666}
.dc-empty ul{list-style:none;padding:0;margin:18px 0 0;font-family:var(--sans);font-size:14.5px;color:#333;text-align:left}
.dc-empty li{padding:6px 0;margin:0;border-bottom:1px solid #e3e3e0}
.dc-drop{margin:26px 0 0;border:1.5px dashed #9a9a96;padding:18px 16px;font-family:var(--sans);font-size:14.5px;color:#333;cursor:pointer;background:#fbfbf9}
.dc-drop.over{border-color:var(--ink);background:#f1f1ec}
.dc-drop b{display:block;font-family:var(--serif);font-size:16px;margin-bottom:4px;color:var(--ink)}
@media (max-width:820px){.dc-empty,.dc-wait{padding:36px 20px;margin:16px 8px}}
`;

const KIND_LABEL = { 양식: "학교 서식", 보고서: "계획서·보고서", 시험지: "시험지", 학습지: "학습지", 수행평가: "수행평가지", 문서: "한글 문서", 고치기: "내 문서 고치기" };
const safeName = (s) => String(s || "문서").replace(/[\\/:*?"<>|｢｣「」]/g, "").replace(/\s+/g, " ").trim() || "문서";
const tick = () => new Promise((r) => setTimeout(r, 20));

/** Plain-language versions of engine messages, phrased so the teacher can say them to Gemini. */
export function explain(msg) {
  const s = String(msg);
  let m;
  if ((m = s.match(/MARKED_ROW_EMPTY: (\S+) (\d+)행 \[([^\]]*)\]/))) return `${m[1]} ${m[2]}번째 줄의 ${m[3].replace(/'/g, "")} 칸이 비어 있어요.`;
  if ((m = s.match(/no role '([^']+)'/))) return `'${m[1]}'은(는) 이 양식에 없는 구성 요소예요. 채팅에서 다른 형태로 바꿔 달라고 하세요.`;
  if (/front-matter가 없다/.test(s)) return "시험 정보 머리말이 없어요. markdown 맨 앞에 --- 로 감싼 학년도·학년·학기·차·과목·시행·출제교사·만점을 넣어야 해요.";
  if ((m = s.match(/필수 키 누락: \[(.*)\]/))) return `시험 정보가 빠졌어요: ${m[1].replace(/'/g, "")}`;
  return s.replace(/^\w+Error: /, "");
}

// ---------------------------------------------------------------- preview
// The preview is drawn by our engine from the real .hwpx file (python-hwpx-automation layout preview),
// so what you see is what you download. Page and line breaks are the engine's estimate of Hancom's.

const A4_W = 794; // 210mm at 96dpi; the real width comes from the page itself
// Page documents are made for one-page capture (no padding, no shadow). Hide the engine's debug
// outlines so the sheet looks like 한/글; the paper edge and shadow come from .dc-slot.
const PAGE_FIX = `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Nanum+Gothic:wght@400;700;800&family=Nanum+Myeongjo:wght@400;700;800&display=swap"><style>html,body{margin:0!important;padding:0!important;background:#fff!important;overflow:hidden}
[data-approx]{outline:none!important}.hwpx-engine-page[data-float-overflow=true]{outline:none!important}</style>`;

function framePage(html) {
  const f = h("iframe", { class: "dc-frame", title: "문서 미리보기", sandbox: "allow-same-origin", scrolling: "no" });
  f.srcdoc = html.replace("</head>", `${PAGE_FIX}</head>`);
  const slot = h("div", { class: "dc-slot" }, f);
  const fit = () => {
    const d = f.contentDocument;
    const pg = d?.querySelector(".hwpx-preview-page");
    if (!pg) return;
    const w = Math.ceil(pg.getBoundingClientRect().width) || A4_W;
    f.style.width = `${w}px`;
    const hgt = Math.ceil(Math.max(pg.scrollHeight, d.documentElement.scrollHeight));
    f.style.height = `${hgt}px`;
    const avail = (slot.parentElement?.clientWidth || w) - 0;
    const scale = Math.min(1, avail / w);
    f.style.transform = scale < 1 ? `scale(${scale})` : "";
    slot.style.width = `${Math.floor(w * scale)}px`;
    slot.style.height = `${Math.ceil(hgt * scale)}px`;
  };
  f.addEventListener("load", () => { fit(); setTimeout(fit, 400); });
  addEventListener("resize", fit);
  return slot;
}

function showPages(box, pv) {
  box.replaceChildren(...pv.pages.map(framePage));
}

// ---------------------------------------------------------------- the teacher's own file
// A dropped .hwp/.hwpx stays in this browser (IndexedDB) so it survives Canvas re-running the code
// when Gemini edits DOC. It is never sent anywhere.

const STORE = { db: "hwpx-web", os: "files", key: "current" };
let memFile = null;
function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(STORE.db, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE.os);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function saveFile(f) {
  memFile = f;
  try { const db = await idb(); await new Promise((res, rej) => { const t = db.transaction(STORE.os, "readwrite"); t.objectStore(STORE.os).put(f, STORE.key); t.oncomplete = res; t.onerror = () => rej(t.error); }); } catch { /* storage blocked: memory only */ }
}
async function loadFile() {
  if (memFile) return memFile;
  try { const db = await idb(); return await new Promise((res) => { const r = db.transaction(STORE.os).objectStore(STORE.os).get(STORE.key); r.onsuccess = () => res(r.result || null); r.onerror = () => res(null); }); } catch { return null; }
}


// Gemini re-runs the Canvas app in a new iframe with a new random origin on every edit (and on
// expand), so the app's own storage is always empty. A small page at a fixed address (VERSIONS.keep),
// embedded hidden, has the same storage on every run. The file is encrypted here (AES-GCM); the
// key never goes there. Older chats carried the key ("열쇠") in DOC; new ones derive it from 방 (below).
const b64u = { enc: (u8) => btoa(String.fromCharCode(...u8)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""),
  dec: (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0)) };
let keepP = null;
function keepBox() {
  if (keepP) return keepP;
  keepP = new Promise((res) => {
    if (!VERSIONS.keep) return res(null);
    const f = document.createElement("iframe");
    f.src = VERSIONS.keep;
    f.title = "hwpx-web keep";
    f.style.cssText = "position:absolute;width:1px;height:1px;border:0;left:-9999px;top:0";
    f.setAttribute("aria-hidden", "true");
    const origin = new URL(VERSIONS.keep).origin;
    let seq = 0;
    const waits = new Map();
    const done = setTimeout(() => res(null), 6000);
    addEventListener("message", (e) => {
      if (e.origin !== origin || !e.data || e.data.hwpxKeep !== 1) return;
      if (e.data.ready) { clearTimeout(done); res(api); return; }
      const w = waits.get(e.data.seq); if (w) { waits.delete(e.data.seq); w(e.data); }
    });
    const call = (msg, transfer) => new Promise((ok) => {
      const n = ++seq; waits.set(n, ok);
      f.contentWindow.postMessage({ hwpxKeep: 1, seq: n, ...msg }, origin, transfer || []);
      setTimeout(() => { if (waits.delete(n)) ok({ ok: false }); }, 8000);
    });
    const api = { put: (id, data) => call({ op: "put", id, data }, [data]), get: (id) => call({ op: "get", id }) };
    document.body.appendChild(f);
  });
  return keepP;
}
async function keepGet(열쇠) {
  try {
    const [id, k] = String(열쇠 || "").split(".");
    if (!id || !k) return null;
    const box = await keepBox(); if (!box) return null;
    const r = await box.get(id); if (!r.ok || !r.data) return null;
    const data = new Uint8Array(r.data);
    const key = await crypto.subtle.importKey("raw", b64u.dec(k), "AES-GCM", false, ["decrypt"]);
    const plain = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: data.slice(0, 12) }, key, data.slice(12)));
    const n = (plain[0] << 8) | plain[1];
    return { name: new TextDecoder().decode(plain.slice(2, 2 + n)), bytes: plain.slice(2 + n) };
  } catch (e) { console.warn("[hwpx-web] keep get failed", e); return null; }
}

// A "방" (room) is a long random string Gemini writes into the Canvas code once per chat and keeps.
// It names this chat's slots in the keep page and is the key that encrypts them, so a teacher can
// drop a file and then just say the edit in chat: no copy, no paste. Slot ids start with "r", which
// the keep page serves only to Gemini Canvas frames.
const enc8 = (s) => new TextEncoder().encode(s);
async function roomOf(방) {
  if (typeof 방 !== "string" || 방.length < 16) return null;
  const idBytes = new Uint8Array(await crypto.subtle.digest("SHA-256", enc8(`hwpx-web/room-id/${방}`)));
  const raw = new Uint8Array(await crypto.subtle.digest("SHA-256", enc8(`hwpx-web/room-key/${방}`)));
  return { id: "r" + b64u.enc(idBytes.slice(0, 16)), raw };
}
async function sealPut(id, raw, meta, bytes) {
  const box = await keepBox(); if (!box) return false;
  const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const m = enc8(JSON.stringify(meta));
  const plain = new Uint8Array(4 + m.length + bytes.length);
  new DataView(plain.buffer).setUint32(0, m.length); plain.set(m, 4); plain.set(bytes, 4 + m.length);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plain));
  const data = new Uint8Array(12 + ct.length); data.set(iv); data.set(ct, 12);
  return (await box.put(id, data.buffer)).ok;
}
async function sealGet(id, raw) {
  try {
    const box = await keepBox(); if (!box) return null;
    const r = await box.get(id); if (!r.ok || !r.data) return null;
    const data = new Uint8Array(r.data);
    const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]);
    const plain = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: data.slice(0, 12) }, key, data.slice(12)));
    const n = new DataView(plain.buffer).getUint32(0);
    return { meta: JSON.parse(new TextDecoder().decode(plain.slice(4, 4 + n))), bytes: plain.slice(4 + n) };
  } catch (e) { console.warn("[hwpx-web] keep get failed", e); return null; }
}
const roomPut = async (room, slot, meta, bytes) => { try { return await sealPut(room.id + slot, room.raw, meta, bytes); } catch (e) { console.warn("[hwpx-web] keep put failed", e); return false; } };
const roomGet = (room, slot) => sealGet(room.id + slot, room.raw);

// The in-app Gemini call (Canvas supplies the teacher's own access) turns the teacher's words into
// edits on the numbered outline. Only the outline text is sent, the same text the chat would see.
const EDIT_SYSTEM = `너는 한국 학교 한글 문서를 고치는 도우미다. 문서의 글 목록이 한 줄에 "[번호] 자리: 글" 꼴로 주어진다.
요청대로 고칠 자리를 찾아 JSON으로만 답한다.
- 고쳐쓰기: 고칠 자리마다 { 번호, 글 }. 글은 그 자리의 새 글 전체다. 번호는 [ ] 안의 글자 그대로.
- 바꾸기: 같은 말이 여러 자리에 있어 한꺼번에 바꿀 때만 { 찾기, 바꿀글 }. 고쳐쓰기로 바꾼 자리는 바꾸기에 다시 넣지 않는다.
- 못함: 문서에 그런 자리가 없거나 정보가 모자라 못 고친 요청을 한국어 한 줄씩.
요청에 없는 곳은 바꾸지 않고, 요청에 없는 사실(날짜, 이름, 숫자 등)은 지어내지 않는다. 원래 글의 말투와 꼴(번호, 띄어쓰기, 날짜 쓰는 법)을 따른다.`;
const EDIT_SCHEMA = { type: "OBJECT", properties: {
  고쳐쓰기: { type: "ARRAY", items: { type: "OBJECT", properties: { 번호: { type: "STRING" }, 글: { type: "STRING" } }, required: ["번호", "글"] } },
  바꾸기: { type: "ARRAY", items: { type: "OBJECT", properties: { 찾기: { type: "STRING" }, 바꿀글: { type: "STRING" } }, required: ["찾기", "바꿀글"] } },
  못함: { type: "ARRAY", items: { type: "STRING" } } }, required: ["고쳐쓰기", "바꾸기", "못함"] };
async function planEdits(outline, asks) {
  const r = await askGemini(`## 문서의 글\n${outline}\n\n## 요청 (차례대로)\n${asks.map((a, i) => `${i + 1}. ${a}`).join("\n")}`, { system: EDIT_SYSTEM, schema: EDIT_SCHEMA, thinking: "low" });
  const changes = {};
  for (const c of r.고쳐쓰기 || []) if (c && c.번호) changes[String(c.번호).replace(/^\[|\]$/g, "")] = String(c.글 ?? "");
  return { changes, replace: (r.바꾸기 || []).filter((x) => x && x.찾기), cannot: (r.못함 || []).filter(Boolean) };
}

// Writing a new document: which kinds exist and how each manuscript looks come from hwpx-school at
// run time (docKinds, docGuide). These prompts only say how to use what they are given.
const PICK_SYSTEM = `너는 한국 학교 선생님의 요청을 보고 어떤 문서를 만들지 고른다. 주어진 종류 목록에서 하나만 고른다.
맞는 종류가 없으면 "없음"을 고른다. 회신(참가 동의·신청)을 받아야 하는 안내문이면 회신서가 붙은 종류를 고른다.`;
async function pickKind(kinds, asks) {
  const names = kinds.map((k) => k.종류);
  const r = await askGemini(`## 종류\n${kinds.map((k) => `- ${k.종류}: ${k.설명}`).join("\n")}\n\n## 선생님 요청\n${asks.join("\n")}`, {
    system: PICK_SYSTEM, thinking: "minimal", schema: { type: "OBJECT", properties: { 종류: { type: "STRING", enum: [...names, "없음"] } }, required: ["종류"] } });
  return names.includes(r.종류) ? r.종류 : null;
}

const WRITE_SYSTEM = `너는 한국 학교 문서의 원고를 쓰는 도우미다. 아래 [작성 안내]가 원고의 꼴과 규칙이다. 안내대로만 쓴다.
- 선생님이 말하지 않은 사실(날짜, 시간, 장소, 이름, 숫자, 금액)과 세부 내용(준비물, 활동 내용, 일정 항목)은 지어내지 않는다. 모르면 비우거나 ○○로 두고 확인할것에 적는다.
- 연도를 말하지 않았으면 오늘 날짜 기준으로 가장 가까운 앞으로의 날짜(결과 보고·회의록은 지난 날짜)로 보고 연도를 쓴다. 선생님이 말한 요일은 그대로 쓴다.
- 학생 실명은 쓰지 않는다. 한국어로만 쓴다.
- 고칠 때는 지금 원고에서 새 요청이 말한 곳만 바꾸고 나머지는 그대로 둔다.
- 학교정보에는 선생님이 말한 학교 사실(학교명, 학교급, 학교장, 작성자, 교사, 과목 등)만 넣는다.
- 제목은 화면 위에 보일 짧은 문서 이름이다.`;
const WRITE_SCHEMA = { type: "OBJECT", properties: {
  종류: { type: "STRING" }, 제목: { type: "STRING" }, 원고: { type: "STRING" },
  학교정보: { type: "OBJECT", properties: { 학교명: { type: "STRING" }, 학교급: { type: "STRING" }, 학교장: { type: "STRING" }, 작성자: { type: "STRING" }, 교사: { type: "STRING" }, 과목: { type: "STRING" } } },
  확인할것: { type: "ARRAY", items: { type: "STRING" } } }, required: ["제목", "원고", "확인할것"] };
async function writeManuscript(hwpx, d, todo, given, kinds, problems = null, depth = 0) {
  const g = hwpx.docGuide(d.kind);
  const parts = [];
  if (kinds && d.md) parts.push(`## 종류를 바꿔야 할 때만 종류에 새 이름을 쓴다(아니면 "${d.kind}")\n${kinds.map((k) => `- ${k.종류}: ${k.설명}`).join("\n")}`);
  if (Object.keys(given).length || Object.keys(d.info || {}).length) parts.push(`## 이미 아는 학교 정보\n${JSON.stringify({ ...d.info, ...given }, null, 0)}`);
  if (d.md) parts.push(`## 지금 원고\n${d.md}`);
  if (problems?.length) parts.push(`## 엔진이 알려 준 원고 문제(이것만 고친다)\n${problems.map((p) => `- ${typeof p === "string" ? p : p.message || JSON.stringify(p)}`).join("\n")}`);
  const said = d.md ? todo : d.applied.concat(todo);
  if (said.length) parts.push(`## ${d.md ? "새 요청" : "선생님 요청"}\n${said.map((a, i) => `${i + 1}. ${a}`).join("\n")}`);
  const now = new Date();
  parts.unshift(`## 오늘\n${now.getFullYear()}. ${now.getMonth() + 1}. ${now.getDate()}.(${"일월화수목금토"[now.getDay()]})`);
  const r = await askGemini(parts.join("\n\n"), { system: `${WRITE_SYSTEM}\n\n[작성 안내]\n${g.guide}`, schema: WRITE_SCHEMA, thinking: "low" });
  const out = { md: String(r.원고 || ""), title: String(r.제목 || "").trim() || d.title, name: safeName(String(r.제목 || d.kind)),
    info: { ...(d.info || {}), ...Object.fromEntries(Object.entries(r.학교정보 || {}).filter(([, v]) => v && String(v).trim())) },
    check: (r.확인할것 || []).map(String).filter((x) => x.trim()) };
  const to = String(r.종류 || "").trim();
  if (kinds && depth === 0 && to && to !== d.kind && kinds.some((k) => k.종류 === to)) {
    // Kind changed (e.g. "회신서도 붙여 줘"): write again from the new kind's guide, using the old text.
    return writeManuscript(hwpx, { ...d, ...out, kind: to }, todo, given, null, null, 1).then((o) => ({ ...o, kind: to }));
  }
  return out;
}

function dropZone(text, onFile) {
  const input = h("input", { type: "file", accept: ".hwp,.hwpx", style: { display: "none" } });
  const z = h("div", { class: "dc-drop", role: "button", tabindex: "0" }, h("b", null, text), "한글 파일(.hwp, .hwpx)을 여기에 끌어다 놓거나 눌러서 고르세요. 파일은 이 화면 안에서만 열려요.", input);
  const take = async (file) => {
    if (!file) return;
    if (!/\.(hwpx?|HWPX?)$/.test(file.name)) { toast("한글 파일(.hwp, .hwpx)만 열 수 있어요"); return; }
    onFile({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) });
  };
  z.addEventListener("click", () => input.click());
  z.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") input.click(); });
  input.addEventListener("change", () => take(input.files[0]));
  z.addEventListener("dragover", (e) => { e.preventDefault(); z.classList.add("over"); });
  z.addEventListener("dragleave", () => z.classList.remove("over"));
  z.addEventListener("drop", (e) => { e.preventDefault(); z.classList.remove("over"); take(e.dataTransfer.files[0]); });
  return z;
}

const stem = (n) => String(n || "문서").replace(/\.(hwpx?|HWPX?)$/, "");

// ---------------------------------------------------------------- app

/**
 * Mount the chat-driven document view.
 * DOC shapes. The start prompt only has Gemini write the first one; the app does the rest:
 *   { 요청:["teacher's words", …], 학교정보:{ 학교명, 학교급, 작성자, 과목 } }
 *     A new document: the kind and its manuscript rules come from hwpx-school at run time
 *     (docKinds/docGuide); the in-app Gemini call writes and revises the manuscript. If a file was
 *     dropped in this chat first, the same 요청 list edits that file instead.
 * Older shapes (chats started from earlier start prompts) still work:
 *   { kind:"양식", kit:"가정통신문", form:"가정통신문_회신서", values:{...} }
 *   { kind:"보고서", plan:{ blocks:[...] } }
 *   { kind:"시험지", markdown:"---\n...\n---\n\n## 1. [5점] ..." }
 *   { kind:"학습지", 학교:"○○고등학교", 교사:"김○○", 과목:"정보", markdown:"---\nkit: standard\ntitle: ...\n---\n\n## ..." }
 *   { kind:"수행평가", markdown:"---\nkit: standard\ntitle: ...\ntotal: 10\n---\n\n## 발문 {3점} ..." }
 *   { kind:"문서", title:"...", paragraphs:["..."] }
 *   { kind:"고치기", 요청:["학교명을 과천중학교로", "2025를 2026으로"] }   (file dropped in this chat; needs 방)
 *   (older chats: { kind:"고치기", 파일, 열쇠, 고쳐쓰기, 바꾸기 } still opens)
 */
export async function mountDoc(DOC, { root = document.body, 방 = "" } = {}) {
  const room = await roomOf(방);
  injectStyles();
  const s = document.createElement("style");
  s.textContent = DOC_CSS;
  document.head.appendChild(s);

  const asks = [].concat(DOC?.요청 || []).map(String).filter((x) => x.trim());
  const kind = DOC?.kind || (asks.length ? "요청" : undefined);
  const title = DOC?.kind ? docTitle(DOC) : "새 문서";
  document.title = title;
  const st = h("span", { class: "st" }, kind ? "문서 엔진 준비 중" : "");
  const actions = h("span", { style: { display: "flex", gap: "8px" } });
  const notes = h("div", { class: "dc-notes" });
  const tabs = h("div", { class: "dc-tabs" });
  const pages = h("div", { class: "dc-pages" });
  root.append(
    h("div", { class: "dc-bar" }, h("span", { class: "t" }, title), kind && kind !== "요청" && h("span", { class: "k" }, KIND_LABEL[kind] || kind), h("span", { class: "sp" }), st, actions),
    notes, h("div", { class: "dc-wrap" }, tabs, pages));

  const note = (text, k = "warn") => notes.append(h("div", { class: `hw-note ${k}` }, text));
  const ready = (hwpx) => { st.textContent = `준비됨 · ${(hwpx.info.loadMs / 1000).toFixed(1)}초`; st.classList.add("ready"); };
  const fail = (e) => {
    console.error(e);
    st.textContent = "만들지 못했어요";
    pages.replaceChildren();
    const list = e.lint || [e.message || String(e)];
    list.forEach((m) => note(typeof m === "string" ? explain(m) : `${m.line ? `${m.line}행: ` : ""}${explain(m.message)}`, "bad"));
    note("채팅창에 위 내용을 그대로 붙여 고쳐 달라고 하면 돼요.", "info");
  };

  // The teacher dropped a file: show it and hand Gemini its numbered text.
  const openOwn = async (f) => {
    await saveFile(f);
    root.querySelector(".dc-bar .t").textContent = stem(f.name);
    document.title = stem(f.name);
    pages.replaceChildren(h("div", { class: "dc-wait" }, "파일을 여는 중이에요"));
    notes.replaceChildren();
    try {
      const hwpx = await loadHwpx({ features: [], onProgress: (p) => { st.textContent = p.label; } });
      await tick();
      const r = hwpx.openFile(f.bytes, `${stem(f.name)}.hwpx`);
      showPages(pages, hwpx.previewPages(r.bytes, f.name));
      if (r.converted) note("한글 97~2022(.hwp) 파일을 .hwpx로 바꿔 열었어요. 내려받는 파일은 .hwpx예요.", "info");
      actions.replaceChildren(saveLink(r.bytes, `${stem(f.name)}.hwpx`, ".hwpx로 내려받기"));
      if (room && await roomPut(room, "o", { name: f.name }, r.bytes)) {
        await roomPut(room, "c", { name: f.name, applied: [] }, new Uint8Array(0));
        await roomPut(room, "d", { mode: "file", from: asks.length }, new Uint8Array(0));
        notes.prepend(h("div", { class: "hw-note ok" }, h("b", null, "이제 채팅창에 고칠 내용을 말하세요. "), "예: “학교명을 과천중학교로 바꿔 줘”, “2025를 2026으로 모두 바꿔 줘”. 파일은 이 브라우저 안에만 있어요."));
        ready(hwpx);
        return;
      }
      note(room ? "파일을 이 브라우저에 보관하지 못했어요. 브라우저가 저장을 막고 있으면 고친 뒤에 파일을 한 번 더 놓아야 해요." : "이 Canvas에는 방 번호가 없어 파일을 기억할 수 없어요. 노트북 요청 사항(또는 시작 규칙)을 최신으로 바꾼 뒤 새 채팅에서 다시 해 주세요.", "warn");
      ready(hwpx);
    } catch (e) { fail(e); }
  };

  if (!kind) {
    pages.append(h("div", { class: "dc-empty" }, h("div", null, h("h1", null, "어떤 문서를 만들까요?"), h("p", { class: "m" }, "아래 채팅창에 말하면 이 자리에 실제 한글 문서가 그려져요."),
      h("ul", null, ["12월 19일 2학년 현장체험학습 가정통신문 써 줘. 회신서도 붙여 줘", "디지털 수업 나눔 운영 계획서 만들어 줘", "정보 2단원 5지선다 10문항 시험지 만들어 줘", "어제 학년 협의회 회의록 정리해 줘"].map((t) => h("li", null, `“${t}”`))),
      dropZone("작년 문서나 받은 양식을 고칠 때", openOwn))));
    return;
  }

  if (kind === "요청") {
    st.textContent = "문서 엔진 준비 중";
    const state = room ? (await roomGet(room, "d"))?.meta : null;
    if (state?.mode === "file") { await editOwn(asks.slice(state.from || 0)); return; }
    await writeDoc(state);
    return;
  }

  if (kind === "고치기" && asks.length) { await editOwn(asks); return; }

  async function editOwn(asks) {
    st.textContent = "파일 찾는 중";
    const orig = room && await roomGet(room, "o");
    if (!orig) {
      st.textContent = "";
      pages.replaceChildren(h("div", { class: "dc-empty" }, h("div", null, h("h1", null, "고칠 파일을 놓아 주세요"),
        h("p", { class: "m" }, "아래에 파일을 놓은 뒤, 채팅창에 고칠 내용을 한 번 더 말해 주세요."), dropZone("고칠 파일", openOwn))));
      return;
    }
    pages.replaceChildren(h("div", { class: "dc-wait" }, "문서를 고치는 중이에요"));
    try {
      const hwpx = await loadHwpx({ features: [], onProgress: (p) => { st.textContent = p.label; } });
      const name = `${stem(orig.meta.name)}_고침.hwpx`;
      document.title = `${stem(orig.meta.name)} (고침)`;
      root.querySelector(".dc-bar .t").textContent = document.title;
      // Edits already made in this chat are kept as a file; only new requests go to Gemini, so
      // earlier edits never change under the teacher. If the list was rewritten, start over.
      const cur = await roomGet(room, "c");
      const done = cur && cur.meta.name === orig.meta.name && Array.isArray(cur.meta.applied) && cur.bytes.length
        && cur.meta.applied.length <= asks.length && cur.meta.applied.every((a, i) => a === asks[i]) ? cur : null;
      let bytes = done ? done.bytes : orig.bytes;
      const todo = asks.slice(done ? done.meta.applied.length : 0);
      const cannot = [...(done?.meta.cannot || [])];
      let report = {};
      if (todo.length) {
        st.textContent = "고칠 자리 찾는 중";
        await tick();
        const outline = hwpx.openFile(bytes, "고칠.hwpx").outline;
        const plan = await planEdits(outline, todo);
        report = hwpx.editFile(bytes, { changes: plan.changes, replace: plan.replace, name });
        bytes = report.bytes;
        cannot.push(...plan.cannot);
        await roomPut(room, "c", { name: orig.meta.name, applied: asks, cannot }, bytes);
      }
      st.textContent = "미리보기 그리는 중";
      await tick();
      showPages(pages, hwpx.previewPages(bytes, name));
      actions.replaceChildren(saveLink(bytes, name, "고친 문서 내려받기", "primary"));
      if (cannot.length) note(`이건 고치지 못했어요: ${cannot.map((c) => String(c).trim().replace(/[.。]+$/, "")).join(" / ")}. 채팅에서 어느 자리인지 더 자세히 말해 주세요.`);
      if (report.not_found?.length) note(`이 말은 문서에서 찾지 못했어요: ${report.not_found.join(", ")}`);
      if (report.overflow?.length) note(`글이 길어 칸을 넘칠 수 있어요: ${report.overflow.join(", ")}`);
      note("미리보기는 엔진이 실제 파일을 그린 화면이에요. 쪽·줄 나눔은 추정이라 한/글과 조금 다를 수 있어요.", "info");
      ready(hwpx);
    } catch (e) { fail(e); }
  }

  // A document asked for in words: hwpx-school says which kinds exist and how each manuscript is
  // written; the in-app Gemini call picks the kind and writes (then revises) the manuscript; the
  // engine builds the real file. Nothing about any kind is written in this app or the start prompt.
  async function writeDoc(state) {
    pages.replaceChildren(h("div", { class: "dc-wait" }, "문서를 만드는 중이에요"));
    const t0 = performance.now(), times = {};
    const lap = (k) => { times[k] = Math.round(performance.now() - t0); };
    try {
      const hwpx = await loadHwpx({ features: [], onProgress: (p) => { st.textContent = p.label; } });
      lap("engine");
      const fresh = !(state?.mode === "doc" && Array.isArray(state.applied) && state.applied.length <= asks.length
        && state.applied.every((a, i) => a === asks[i]));
      let d = fresh ? { mode: "doc", applied: [], info: {}, check: [] } : { ...state };
      const todo = asks.slice(d.applied.length);
      const given = { ...(DOC.학교정보 || {}) };
      if (todo.length) {
        const kinds = hwpx.docKinds();
        if (!d.kind) {
          st.textContent = "어떤 문서인지 보는 중";
          d.kind = await pickKind(kinds, asks);
          lap("pick");
          if (!d.kind) {
            st.textContent = "";
            pages.replaceChildren(h("div", { class: "dc-empty" }, h("div", null, h("h1", null, "이 문서는 아직 만들 수 없어요"),
              h("p", { class: "m" }, "지금 만들 수 있는 문서예요. 이 중 하나로 말해 주세요."),
              h("ul", null, kinds.map((k) => h("li", null, `${k.종류.replace(/_/g, " ")} — ${k.설명}`))))));
            return;
          }
        }
        st.textContent = d.md ? "원고 고치는 중" : "원고 쓰는 중";
        await tick();
        // Load this kind's engine while Gemini writes (both mostly wait on the network).
        const engine = kinds.find((k) => k.종류 === d.kind)?.엔진;
        const writing = writeManuscript(hwpx, d, todo, given, kinds);
        if (engine) await hwpx.ensure([engine]);
        try { hwpx.call("warm"); } catch (e) { console.warn(e); }
        const w = await writing;
        Object.assign(d, w);
        lap("write");
      }
      st.textContent = "문서 조판 중";
      await tick();
      let r = await hwpx.makeDoc(d.kind, d.md, { name: d.name || d.kind, profile: { ...d.info, ...given } });
      if (!r.ok && todo.length) {
        // The engine names what is wrong with the manuscript; one more pass with that list.
        st.textContent = "원고 다듬는 중";
        Object.assign(d, await writeManuscript(hwpx, d, [], given, null, r.problems));
        r = await hwpx.makeDoc(d.kind, d.md, { name: d.name || d.kind, profile: { ...d.info, ...given } });
      }
      lap("build");
      if (!r.ok) throw Object.assign(new Error("원고 형식을 확인해 주세요"), { lint: r.problems });
      d.applied = asks;
      if (room && todo.length) await roomPut(room, "d", d, new Uint8Array(0));
      const label = d.kind.replace(/_/g, " ");
      const docTitleText = d.title || label;
      root.querySelector(".dc-bar .t").textContent = docTitleText;
      document.title = docTitleText;
      root.querySelector(".dc-bar .k")?.remove();
      root.querySelector(".dc-bar .t").after(h("span", { class: "k" }, label));
      st.textContent = "미리보기 그리는 중";
      await tick();
      const shown = r.files.filter((f) => /\.hwpx$/i.test(f.name));
      const previews = shown.map((f) => hwpx.previewPages(f.bytes, f.name));
      showPages(pages, previews[0]);
      lap("preview");
      console.info("[hwpx-web] timings ms", times);
      st.title = Object.entries(times).map(([k, v]) => `${k} ${(v / 1000).toFixed(1)}s`).join(" · ");
      tabs.replaceChildren();
      if (shown.length > 1) {
        const seg = h("div", { class: "hw-seg", role: "radiogroup" });
        const draw = (i) => seg.replaceChildren(...shown.map((f, j) => h("button", { type: "button", role: "radio", "aria-checked": String(i === j), class: i === j ? "on" : "", onclick: () => { draw(j); showPages(pages, previews[j]); } }, f.label)));
        draw(0);
        tabs.append(seg);
      }
      actions.replaceChildren(...r.files.map((f, i) => saveLink(f.bytes, f.name, r.files.length > 1 ? `${f.label} 내려받기` : "내려받기", i === 0 ? "primary" : "")));
      for (const c of d.check || []) note(`확인해 주세요: ${c}`);
      // A weekday the engine changed to match the calendar is something the teacher must confirm.
      for (const w of r.notes || []) note(/요일을 달력에 맞게/.test(w) ? `확인해 주세요: ${w}` : explain(w), /요일/.test(w) ? "warn" : "info");
      const quiet = new Set(["교육목표", "누리집", "학교영문명", "회신안내", "불참", "주소", "전화"]);
      const blank = (r.blanks || []).filter((k) => !quiet.has(k));
      if (blank.length) note(`비어 있는 칸: ${blank.join(", ")}. 채팅에서 알려 주면 채워요.`);
      note("미리보기는 엔진이 실제 파일을 그린 화면이에요. 쪽·줄 나눔은 추정이라 한/글과 조금 다를 수 있어요.", "info");
      ready(hwpx);
    } catch (e) { fail(e); }
  }

  if (kind === "고치기") {
    const run = async (f) => {
      pages.replaceChildren(h("div", { class: "dc-wait" }, "문서를 고치는 중이에요"));
      try {
        const hwpx = await loadHwpx({ features: [], onProgress: (p) => { st.textContent = p.label; } });
        await tick();
        const src = hwpx.openFile(f.bytes, "원본.hwpx");
        const name = `${stem(f.name)}_고침.hwpx`;
        const r = hwpx.editFile(src.bytes, { changes: DOC.고쳐쓰기 || {}, replace: DOC.바꾸기 || [], name });
        st.textContent = "미리보기 그리는 중";
        await tick();
        showPages(pages, hwpx.previewPages(r.bytes, name));
        actions.replaceChildren(saveLink(r.bytes, name, "고친 문서 내려받기", "primary"));
        if (r.unknown_ids?.length) note(`이 번호는 문서에 없어요: ${r.unknown_ids.join(", ")}. 채팅에 그대로 붙여 다시 고쳐 달라고 하세요.`);
        if (r.not_found?.length) note(`이 말은 문서에서 찾지 못했어요: ${r.not_found.join(", ")}`);
        if (r.overflow?.length) note(`글이 길어 칸을 넘칠 수 있어요: ${r.overflow.join(", ")}`);
        note("미리보기는 엔진이 실제 파일을 그린 화면이에요. 쪽·줄 나눔은 추정이라 한/글과 조금 다를 수 있어요.", "info");
        ready(hwpx);
      } catch (e) { fail(e); }
    };
    st.textContent = "파일 찾는 중";
    const f = DOC.열쇠 ? await keepGet(DOC.열쇠) : await loadFile();
    if (f && (!DOC.파일 || f.name === DOC.파일)) { run(f); return; }
    st.textContent = "";
    pages.replaceChildren(h("div", { class: "dc-empty" }, h("div", null, h("h1", null, "고칠 파일을 한 번 더 놓아 주세요"),
      h("p", { class: "m" }, DOC.파일 ? `Gemini가 화면을 새로 만들 때마다 놓았던 파일이 비워져요. “${DOC.파일}”을(를) 아래에 놓으면 채팅에서 말한 대로 고쳐서 보여 드려요.` : "아래에 파일을 놓으면 채팅에서 말한 대로 고쳐서 보여 드려요."),
      dropZone("고칠 파일", async (nf) => { await saveFile(nf); run(nf); }))));
    return;
  }
  pages.append(h("div", { class: "dc-wait" }, "문서를 만드는 중이에요"));
  try {
    const features = { 양식: ["form"], 보고서: ["report"], 시험지: ["exam"], 학습지: ["worksheet"], 수행평가: ["assessment"], 문서: [] }[kind] || [];
    const hwpx = await loadHwpx({ features, onProgress: (p) => { st.textContent = p.label; } });
    await tick();
    const files = build(hwpx, DOC, title);
    st.textContent = "미리보기 그리는 중";
    await tick();
    const previews = files.map((f) => hwpx.previewPages(f.bytes, f.name));
    showPages(pages, previews[0]);
    if (files.length > 1) {
      const seg = h("div", { class: "hw-seg", role: "radiogroup" });
      const draw = (i) => seg.replaceChildren(...files.map((f, j) => h("button", { type: "button", role: "radio", "aria-checked": String(i === j), class: i === j ? "on" : "", onclick: () => { draw(j); showPages(pages, previews[j]); } }, f.label)));
      draw(0);
      tabs.append(seg);
    }
    for (const [i, f] of [...files, ...(files.extra || [])].entries()) {
      actions.append(saveLink(f.bytes, f.name, f.label ? `${f.label} 내려받기` : "내려받기", i === 0 ? "primary" : ""));
    }
    for (const w of files.warnings || []) note(explain(w));
    note("미리보기는 엔진이 실제 파일을 그린 화면이에요. 쪽·줄 나눔은 추정이라 한/글과 조금 다를 수 있어요.", "info");
    ready(hwpx);
  } catch (e) { fail(e); }
}

function docTitle(D) {
  if (D.kind === "양식") return D.values?.제목 || D.form || "서식";
  if (D.kind === "보고서") return D.plan?.blocks?.find((b) => b.role === "표제")?.values?.아래 || "보고서";
  if (D.kind === "시험지") { const f = (k) => (D.markdown || "").match(new RegExp(`^${k}:\\s*(.+)$`, "m"))?.[1]; return `${f("학년") || ""}학년 ${f("과목") || ""} 시험지`.trim(); }
  if (D.kind === "학습지" || D.kind === "수행평가") return (D.markdown || "").match(/^title:\s*(.+)$/m)?.[1]?.trim() || KIND_LABEL[D.kind];
  if (D.kind === "고치기") return `${stem(D.파일 || "문서")} (고침)`;
  return D.title || "문서";
}

function build(hwpx, D, title) {
  const name = `${safeName(title)}.hwpx`;
  if (D.kind === "양식") {
    const r = hwpx.fillForm({ kit: D.kit, form: D.form, values: D.values || {}, name });
    if (!r.ok) throw new Error("서식을 채우지 못했어요");
    const files = [{ name, bytes: r.bytes }];
    const blank = (r.blank || []).filter((k) => !["교육목표", "누리집", "학교영문명", "회신안내", "불참"].includes(k));
    files.warnings = blank.length ? [`비어 있는 칸: ${blank.join(", ")}`] : [];
    return files;
  }
  if (D.kind === "보고서") {
    const r = hwpx.makeReport(D.plan, { name });
    if (!r.ok) throw Object.assign(new Error("보고서를 만들지 못했어요"), { lint: (r.errors || []).map(String) });
    return Object.assign([{ name, bytes: r.bytes }], { warnings: r.warnings || [] });
  }
  if (D.kind === "시험지") {
    const stem = safeName(title).replace(/\s+/g, "_");
    const r = hwpx.composeExam(D.markdown || "", { stem });
    if (!r.ok) throw Object.assign(new Error("원고 형식을 확인해 주세요"), { lint: r.lint });
    const files = Object.entries(r.files).map(([label, f]) => ({ ...f, label }));
    files.warnings = Object.values(r.findings || {}).flat();
    return files;
  }
  if (D.kind === "학습지") {
    const r = hwpx.composeWorksheet(D.markdown || "", { school: D.학교 || "", teacher: D.교사 || "", subject: D.과목 || "", stem: safeName(title) });
    if (!r.ok) throw Object.assign(new Error("원고 형식을 확인해 주세요"), { lint: r.lint });
    return Object.assign([{ ...r.files.hwpx, label: "한글(.hwpx)" }], { extra: [{ ...r.files.docx, label: "워드(.docx)" }], warnings: [] });
  }
  if (D.kind === "수행평가") {
    const r = hwpx.composeAssessment(D.markdown || "", { stem: safeName(title).replace(/\s+/g, "_") });
    if (!r.ok) throw Object.assign(new Error("원고 형식을 확인해 주세요"), { lint: r.lint });
    return Object.assign(Object.entries(r.files).map(([label, f]) => ({ ...f, label })), { warnings: [] });
  }
  const r = hwpx.newDocument({ title: D.title || "", paragraphs: D.paragraphs || [], name });
  return Object.assign([{ name, bytes: r.bytes }], { warnings: [] });
}
