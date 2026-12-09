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
.dc-page{background:var(--paper);max-width:794px;min-height:1123px;margin:0 auto 24px;padding:72px 76px;box-shadow:0 1px 2px rgba(0,0,0,.12),0 8px 24px rgba(0,0,0,.08);
  font-family:var(--serif);font-size:15px;line-height:1.85;word-break:keep-all;color:#111}
.dc-page h1{font-size:24px;text-align:center;margin:0 0 6px;letter-spacing:.02em}
.dc-page .c{text-align:center}.dc-page .r{text-align:right}.dc-page .m{color:#666}
.dc-page p{margin:0 0 .6em;white-space:pre-wrap}
.dc-page .box{border:1px solid #111;padding:10px 16px;margin:14px 0;white-space:pre-wrap}
.dc-page .rule2{border-top:3px double #111;margin:8px 0 22px}
.dc-page .cut{border-top:1px dashed #111;margin:36px 0 26px;text-align:center;line-height:0}
.dc-page .cut span{background:#fff;padding:0 10px;font-size:13px}
.dc-page .sig{text-align:right;font-weight:700;font-size:18px;letter-spacing:.3em;margin-top:28px}
.dc-page table{border-collapse:collapse;width:100%;margin:8px 0 14px;font-size:13.5px;line-height:1.5}
.dc-page th,.dc-page td{border:1px solid #111;padding:5px 8px;text-align:center}
.dc-page th{background:#f1f1ee;font-weight:700}
.dc-page .band{border-bottom:1px solid #111;font-weight:700;margin:22px 0 8px;padding-bottom:3px}
.dc-page .l1{font-weight:700;margin:6px 0 2px}.dc-page .l2{padding-left:18px}.dc-page .l3{padding-left:36px}.dc-page .ref{padding-left:36px;color:#555}
.dc-page .pre{white-space:pre-wrap}
.dc-exam-head{border:2px solid #111;display:grid;grid-template-columns:repeat(4,1fr);text-align:center;margin-bottom:18px;font-size:13.5px}
.dc-exam-head div{padding:6px;border-right:1px solid #111}.dc-exam-head div:last-child{border-right:0}
.dc-exam{columns:2;column-gap:36px;column-rule:1px solid #111;font-size:14px;line-height:1.75}
.dc-q{break-inside:avoid;margin:0 0 18px}
.dc-q .n{font-weight:700}
.dc-q .bogi{border:1px solid #111;padding:6px 10px;margin:6px 0;white-space:pre-wrap}
.dc-q .ch{padding-left:10px}
.dc-q .ok{text-decoration:underline;text-decoration-color:var(--seal);text-decoration-thickness:2px}
.dc-empty{display:grid;place-items:center;text-align:center;min-height:900px}
.dc-empty h1{font-size:26px;margin-bottom:10px}
.dc-empty ul{list-style:none;padding:0;margin:18px 0 0;font-family:var(--sans);font-size:14.5px;color:#333}
.dc-empty li{padding:6px 0;margin:0;border-bottom:1px solid #e3e3e0}
@media (max-width:820px){.dc-page{padding:36px 22px;min-height:0}.dc-exam{columns:1}}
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

// ---------------------------------------------------------------- renderers (paper preview)

function letter(v, form) {
  const reply = form.includes("회신");
  return [
    h("div", { class: "c m" }, [v.학교명, v.교육목표].filter(Boolean).join("  ·  ")),
    h("h1", null, "가 정 통 신 문"),
    h("div", { class: "rule2" }),
    h("div", { class: "r m", style: { fontSize: "13px" } }, [v.담당부서, v.전화, v.주소].filter((x) => x && !/^[○0\-\s]+$/.test(x)).join(" · ")),
    h("h1", { style: { fontSize: "20px", margin: "22px 0 18px" } }, v.제목),
    v.인사말 && h("p", null, v.인사말),
    v.본문 && h("p", null, v.본문),
    v.핵심안내 && h("div", { class: "box" }, v.핵심안내),
    h("p", { class: "c", style: { marginTop: "26px" } }, v.작성일),
    h("div", { class: "sig" }, v.학교장),
    reply && h("div", { class: "cut" }, h("span", null, "✂ 자르는 선")),
    reply && h("h1", { style: { fontSize: "20px" } }, v.회신제목 || "회 신 서"),
    reply && v.회신안내 && h("p", null, v.회신안내),
    reply && h("p", { class: "box" }, v.회신내용 || ""),
    reply && h("p", { class: "r", style: { marginTop: "20px" } }, "학년    반    번   학생 이름:             보호자:             (서명)"),
  ];
}

function minutes(v) {
  const rows = [["회 의 명", v.회의명], ["일    시", v.일시], ["장    소", v.장소], ["참 석 자", v.참석], ["불 참 자", v.불참], ["안    건", v.안건], ["협의 내용", v.협의내용], ["결정 사항", v.결정사항], ["후속 조치", v.후속조치]];
  return [
    h("h1", null, v.제목 || "회 의 록"),
    h("div", { class: "r m", style: { fontSize: "13px", margin: "6px 0 14px" } }, [v.부서, v.작성일].filter(Boolean).join(" · ")),
    h("table", null, rows.map(([k, val]) => h("tr", null, h("th", { style: { width: "110px" } }, k), h("td", { style: { textAlign: "left", whiteSpace: "pre-wrap", height: /협의|결정|후속/.test(k) ? "110px" : "", verticalAlign: "top" } }, val || "")))),
    h("p", { class: "r", style: { marginTop: "18px" } }, `작성자: ${v.작성자 || ""}     확인자: ${v.확인자 || ""}`),
  ];
}

function report(plan) {
  return (plan.blocks || []).map((b) => {
    const v = b.values || {};
    switch (b.role) {
      case "표제": return h("div", { class: "c", style: { marginBottom: "4px" } }, h("div", { class: "m" }, v.위), h("h1", null, v.아래));
      case "날짜": return h("div", { class: "c m", style: { marginBottom: "18px" } }, b.text);
      case "쪽나눔": return h("div", { class: "rule2" });
      case "띠": return h("div", { class: "band" }, `${v.번호 || ""}. ${v.제목 || ""}`);
      case "1단계": return h("div", { class: "l1" }, `□ ${b.text || ""}`);
      case "2단계": return h("div", { class: "l2" }, `○ ${b.text || ""}`);
      case "3단계": return h("div", { class: "l3" }, `- ${b.text || ""}`);
      case "참고": return h("div", { class: "ref" }, `※ ${b.text || ""}`);
      default:
        if (b.rows) return sheetTable(b.rows);
        return h("div", { class: "m", style: { fontSize: "13px" } }, `[${b.role}${b.text ? `: ${b.text}` : ""}]`);
    }
  });
}

function sheetTable(rows) {
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  return h("table", null, h("tr", null, cols.map((c) => h("th", null, c))), rows.map((r) => h("tr", null, cols.map((c) => h("td", null, r[c] ?? "")))));
}

function mdInline(text) {
  const out = [];
  String(text).split(/(__[^_]+__)/).forEach((part) => out.push(/^__.+__$/.test(part) ? h("u", null, part.slice(2, -2)) : part));
  return out;
}

function exam(md) {
  const fm = {};
  const body = md.replace(/^---\n([\s\S]*?)\n---\s*/, (_, f) => { f.split("\n").forEach((l) => { const i = l.indexOf(":"); if (i > 0) fm[l.slice(0, i).trim()] = l.slice(i + 1).trim(); }); return ""; });
  const qs = [];
  let cur = null, box = null;
  for (const line of body.split("\n")) {
    if (box) { if (line.trim() === ":::") { cur.parts.push(h("div", { class: "bogi" }, box.kind === "보기" ? h("div", { class: "c", style: { fontSize: "12.5px" } }, "〈보 기〉") : null, mdBlock(box.lines))); box = null; } else box.lines.push(line); continue; }
    let m;
    if ((m = line.match(/^#{2,3}\s+(.+)$/))) { cur = { head: m[1], parts: [] }; qs.push(cur); continue; }
    if (!cur) continue;
    if ((m = line.match(/^:::(\S+)/))) { box = { kind: m[1], lines: [] }; continue; }
    if ((m = line.match(/^(\*?)([①②③④⑤].*)$/))) { cur.parts.push(h("div", { class: "ch" }, h("span", { class: m[1] ? "ok" : "" }, mdInline(m[2])))); continue; }
    if (line.trim()) cur.parts.push(h("div", null, mdInline(line)));
  }
  const head = (s) => s.replace(/\[([\d.]+)점\]/, (_, p) => `[${+p}점]`);
  return [
    h("div", { class: "c" }, h("h1", { style: { fontSize: "20px" } }, `${fm.학년도 || "20○○"}학년도 ${fm.학기 || "○"}학기 ${fm.차 === "2" ? "2차" : "1차"} 지필평가`)),
    h("div", { class: "dc-exam-head" }, h("div", null, `${fm.학년 || "○"}학년`), h("div", null, fm.과목 || "과목"), h("div", null, fm.시행 || ""), h("div", null, fm.만점 ? `${fm.만점}점 만점` : "")),
    h("div", { class: "dc-exam" }, qs.map((q) => h("div", { class: "dc-q" }, h("div", { class: "n" }, head(q.head)), q.parts))),
    h("p", { class: "m r", style: { fontSize: "12.5px", marginTop: "14px" } }, "빨간 밑줄은 미리보기에서만 보이는 정답 표시예요. 문항지 파일에는 나오지 않아요."),
  ];
}

function mdBlock(lines) {
  const t = lines.filter((l) => l.trim());
  if (t.length && t.every((l) => l.trim().startsWith("|"))) {
    const cells = (l) => l.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
    const [hd, , ...rows] = t;
    const cols = cells(hd);
    return sheetTable(rows.map((r) => Object.fromEntries(cells(r).map((c, i) => [cols[i], c]))));
  }
  return h("div", { class: "pre" }, t.join("\n"));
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
  const page = h("div", { class: "dc-page" });
  root.append(
    h("div", { class: "dc-bar" }, h("span", { class: "t" }, title), kind && h("span", { class: "k" }, KIND_LABEL[kind] || kind), h("span", { class: "sp" }), st, actions),
    notes, h("div", { class: "dc-wrap" }, page));

  if (!kind) {
    page.classList.add("dc-empty");
    page.append(h("div", null, h("h1", null, "어떤 문서를 만들까요?"), h("p", { class: "m" }, "아래 채팅창에 말하면 이 종이에 문서가 채워져요."),
      h("ul", null, ["12월 19일 2학년 현장체험학습 가정통신문 써 줘. 회신서도 붙여 줘", "디지털 수업 나눔 운영 계획서 만들어 줘", "정보 2단원 5지선다 10문항 시험지 만들어 줘", "어제 학년 협의회 회의록 정리해 줘"].map((t) => h("li", null, `“${t}”`)))));
    return;
  }

  const put = page.append.bind(page);
  page.append = (...xs) => put(...xs.filter((x) => x != null && x !== false && x !== ""));
  try {
    if (kind === "양식" && DOC.kit === "가정통신문") page.append(...letter(DOC.values || {}, DOC.form || ""));
    else if (kind === "양식" && DOC.kit === "회의록") page.append(...minutes(DOC.values || {}));
    else if (kind === "보고서") page.append(...report(DOC.plan || {}));
    else if (kind === "시험지") page.append(...exam(DOC.markdown || ""));
    else if (kind === "문서") page.append(h("h1", null, DOC.title || ""), ...(DOC.paragraphs || []).map((p) => h("p", null, p)));
  } catch (e) { console.error(e); }

  const note = (text, k = "warn") => notes.append(h("div", { class: `hw-note ${k}` }, text));
  try {
    const features = { 양식: ["form"], 보고서: ["report"], 시험지: ["exam"], 문서: [] }[kind] || [];
    const hwpx = await loadHwpx({ features, onProgress: (p) => { st.textContent = p.label; } });
    await tick();
    const files = build(hwpx, DOC, title);
    if (kind === "양식" && !["가정통신문", "회의록"].includes(DOC.kit)) page.append(h("div", { class: "pre" }, hwpx.readText(files[0].bytes, 8000).text));
    for (const [i, f] of files.entries()) {
      const b = h("button", { class: `hw-btn ${i === 0 ? "primary" : ""}`, type: "button", onclick: () => download(f.bytes, f.name) }, f.label ? `${f.label} 내려받기` : "내려받기");
      actions.append(b);
    }
    for (const w of files.warnings || []) note(explain(w));
    st.textContent = `준비됨 · ${(hwpx.info.loadMs / 1000).toFixed(1)}초`;
    st.classList.add("ready");
  } catch (e) {
    console.error(e);
    st.textContent = "만들지 못했어요";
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
  const r = hwpx.newDocument({ title: D.title || "", paragraphs: D.paragraphs || [], name });
  return Object.assign([{ name, bytes: r.bytes }], { warnings: [] });
}
