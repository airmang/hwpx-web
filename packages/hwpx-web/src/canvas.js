// SPDX-License-Identifier: Apache-2.0
// hwpx-web/canvas: the whole Gemini Canvas app is one call, mountDoc(DOC).
// The teacher shapes the document by chatting with Gemini; Gemini only rewrites the DOC object.
// This screen shows the document as paper and offers the .hwpx download. No menus, no forms.
import { loadHwpx, download } from "./engine.js";
import { h, injectStyles, toast } from "./ui.js";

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
@media (max-width:820px){.dc-empty,.dc-wait{padding:36px 20px;margin:16px 8px}}
`;

const KIND_LABEL = { 양식: "학교 서식", 보고서: "계획서·보고서", 시험지: "시험지", 문서: "한글 문서" };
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

// ---------------------------------------------------------------- app

/**
 * Mount the chat-driven document view.
 * DOC shapes (Gemini writes one of these):
 *   { kind:"양식", kit:"가정통신문", form:"가정통신문_회신서", values:{...} }
 *   { kind:"보고서", plan:{ blocks:[...] } }
 *   { kind:"시험지", markdown:"---\n...\n---\n\n## 1. [5점] ..." }
 *   { kind:"문서", title:"...", paragraphs:["..."] }
 */
export async function mountDoc(DOC, { root = document.body } = {}) {
  injectStyles();
  const s = document.createElement("style");
  s.textContent = DOC_CSS;
  document.head.appendChild(s);

  const kind = DOC?.kind;
  const title = DOC ? docTitle(DOC) : "새 문서";
  document.title = title;
  const st = h("span", { class: "st" }, kind ? "문서 엔진 준비 중" : "");
  const actions = h("span", { style: { display: "flex", gap: "8px" } });
  const notes = h("div", { class: "dc-notes" });
  const tabs = h("div", { class: "dc-tabs" });
  const pages = h("div", { class: "dc-pages" });
  root.append(
    h("div", { class: "dc-bar" }, h("span", { class: "t" }, title), kind && h("span", { class: "k" }, KIND_LABEL[kind] || kind), h("span", { class: "sp" }), st, actions),
    notes, h("div", { class: "dc-wrap" }, tabs, pages));

  if (!kind) {
    pages.append(h("div", { class: "dc-empty" }, h("div", null, h("h1", null, "어떤 문서를 만들까요?"), h("p", { class: "m" }, "아래 채팅창에 말하면 이 자리에 실제 한글 문서가 그려져요."),
      h("ul", null, ["12월 19일 2학년 현장체험학습 가정통신문 써 줘. 회신서도 붙여 줘", "디지털 수업 나눔 운영 계획서 만들어 줘", "정보 2단원 5지선다 10문항 시험지 만들어 줘", "어제 학년 협의회 회의록 정리해 줘"].map((t) => h("li", null, `“${t}”`))))));
    return;
  }
  pages.append(h("div", { class: "dc-wait" }, "문서를 만드는 중이에요"));

  const note = (text, k = "warn") => notes.append(h("div", { class: `hw-note ${k}` }, text));
  try {
    const features = { 양식: ["form"], 보고서: ["report"], 시험지: ["exam"], 문서: [] }[kind] || [];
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
    for (const [i, f] of files.entries()) {
      actions.append(h("button", { class: `hw-btn ${i === 0 ? "primary" : ""}`, type: "button", onclick: () => download(f.bytes, f.name) }, f.label ? `${f.label} 내려받기` : "내려받기"));
    }
    for (const w of files.warnings || []) note(explain(w));
    note("미리보기는 엔진이 실제 파일을 그린 화면이에요. 쪽·줄 나눔은 추정이라 한/글과 조금 다를 수 있어요.", "info");
    st.textContent = `준비됨 · ${(hwpx.info.loadMs / 1000).toFixed(1)}초`;
    st.classList.add("ready");
  } catch (e) {
    console.error(e);
    st.textContent = "만들지 못했어요";
    pages.replaceChildren();
    const list = e.lint || [e.message || String(e)];
    list.forEach((m) => note(typeof m === "string" ? explain(m) : `${m.line ? `${m.line}행: ` : ""}${explain(m.message)}`, "bad"));
    note("채팅창에 위 내용을 그대로 붙여 고쳐 달라고 하면 돼요.", "info");
  }
}

function docTitle(D) {
  if (D.kind === "양식") return D.values?.제목 || D.form || "서식";
  if (D.kind === "보고서") return D.plan?.blocks?.find((b) => b.role === "표제")?.values?.아래 || "보고서";
  if (D.kind === "시험지") { const f = (k) => (D.markdown || "").match(new RegExp(`^${k}:\\s*(.+)$`, "m"))?.[1]; return `${f("학년") || ""}학년 ${f("과목") || ""} 시험지`.trim(); }
  return D.title || "문서";
}

export function normalizeExam(md) {
  return md.replace(/\r\n?/g, "\n").replace(/^\s*\n/, "")
    .replace(/^(#{2,3}\s+\d+\.\s*)\[\s*(\d+(?:\.\d+)?)\s*점\s*\]/gm, (_, head, p) => `${head}[${Number(p).toFixed(1)}점]`);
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
    // exam_kit reads points only as "[20.0점]" (one decimal); "[20점]" or "[20 점]" would count as no points.
    D = { ...D, markdown: normalizeExam(D.markdown || "") };
    const stem = safeName(title).replace(/\s+/g, "_");
    const r = hwpx.composeExam(D.markdown || "", { stem });
    if (!r.ok) throw Object.assign(new Error("원고 형식을 확인해 주세요"), { lint: r.lint });
    const files = Object.entries(r.files).map(([label, f]) => ({ ...f, label }));
    files.warnings = Object.values(r.findings || {}).flat();
    return files;
  }
  const r = hwpx.newDocument({ title: D.title || "", paragraphs: D.paragraphs || [], name });
  return Object.assign([{ name, bytes: r.bytes }], { warnings: [] });
}
