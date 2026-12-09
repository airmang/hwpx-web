// SPDX-License-Identifier: Apache-2.0
// hwpx-web/ui: a small, dependency-free UI kit so Canvas apps look finished, not generated.
// Design rules follow google-gemini/demolab gemini-frontend-design: utility layout with no hero,
// two families (Pretendard + Noto Serif KR for titles), three body sizes, no decorative chips, no nested cards.
// Look: a Korean school form, not an app. White paper, black rules, square corners, one red (seal) mark.
// Every helper returns a plain DOM element. Styles are injected once.

const FONTS = [
  "https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css",
  "https://fonts.googleapis.com/css2?family=Noto+Serif+KR:wght@500;700&display=swap",
];

const CSS = `
:root{
  --paper:#fff;--band:#f3f3f1;--ink:#111;--muted:#555;--rule:#111;--hair:#cfcfcf;--field:#8c8c8c;
  --seal:#c0262d;--seal-soft:#fbeeee;--warn:#7a4b00;--warn-soft:#fbf3e3;
  --text-heading:17px;--text-body:15px;--text-sm:13px;--ease:cubic-bezier(.22,1,.36,1);
  --serif:"Noto Serif KR","Nanum Myeongjo","AppleMyungjo","Batang",serif;
}
*{box-sizing:border-box;border-radius:0}
html,body{margin:0;background:var(--paper);color:var(--ink);font-family:"Pretendard Variable",Pretendard,-apple-system,"Apple SD Gothic Neo","Malgun Gothic",system-ui,sans-serif;
  font-size:var(--text-body);line-height:1.6;-webkit-font-smoothing:antialiased;word-break:keep-all;font-variant-numeric:tabular-nums}
.hw-shell{max-width:860px;margin:0 auto;padding:36px 24px 72px}
.hw-head{display:flex;align-items:flex-end;gap:16px;padding-bottom:14px;border-bottom:3px double var(--rule)}
.hw-title{font-family:var(--serif);font-size:clamp(26px,4vw,32px);font-weight:700;letter-spacing:-.02em;line-height:1.2;margin:0}
.hw-sub{color:var(--muted);margin:6px 0 0;max-width:60ch}
.hw-status{margin-left:auto;font-size:var(--text-sm);color:var(--muted);white-space:nowrap;padding-bottom:3px}
.hw-status.ready{color:var(--ink)}
.hw-status.ready::before{content:"";display:inline-block;width:7px;height:7px;background:var(--seal);margin-right:7px;vertical-align:1px}
.hw-steps{display:grid;grid-auto-flow:column;grid-auto-columns:1fr;margin:0 0 26px;padding:0;list-style:none;border-bottom:1px solid var(--rule)}
.hw-steps li{font-size:var(--text-sm);color:var(--muted);padding:12px 4px 10px;display:flex;gap:8px;align-items:center;justify-content:center;cursor:pointer;user-select:none;
  border-bottom:3px solid transparent;margin-bottom:-1px;transition:color .16s var(--ease),border-color .16s var(--ease)}
.hw-steps li+li{border-left:1px solid var(--hair)}
.hw-steps li:hover{color:var(--ink)}
.hw-steps li.on{color:var(--ink);font-weight:700;border-bottom-color:var(--seal)}
.hw-steps li.done{color:var(--ink)}
.hw-card{border:1px solid var(--rule);margin-bottom:22px;background:var(--paper)}
.hw-card>h2{font-size:var(--text-heading);font-weight:700;margin:0;padding:10px 18px;background:var(--band);border-bottom:1px solid var(--rule);letter-spacing:-.01em}
.hw-card>.hw-desc{padding:14px 20px 0;margin:0}
.hw-card>:not(h2):not(.hw-desc){margin-left:20px;margin-right:20px}
.hw-card>:last-child{margin-bottom:20px}
.hw-card>.hw-desc+*,.hw-card>h2+*:not(.hw-desc){margin-top:16px}
.hw-section h2{font-size:var(--text-heading);margin:0;font-weight:700}
.hw-desc{color:var(--muted);max-width:65ch}
.hw-section{margin:30px 0 18px}
.hw-section>.hw-desc{margin:2px 0 0}
.hw-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:14px 18px}
.hw-field{display:flex;flex-direction:column;gap:5px}
.hw-field.wide{grid-column:1/-1}
.hw-field label{font-weight:600}
.hw-field .hint{font-size:var(--text-sm);color:var(--muted)}
.hw-input,.hw-select,.hw-textarea{font:inherit;color:var(--ink);background:var(--paper);border:1px solid var(--field);padding:9px 11px;outline:none;width:100%;
  transition:border-color .14s var(--ease),box-shadow .14s var(--ease)}
.hw-textarea{min-height:120px;resize:vertical}
.hw-textarea.code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:var(--text-sm);line-height:1.7;min-height:320px;
  background:repeating-linear-gradient(var(--paper) 0 21.1px,#eee 21.1px 22.1px);background-attachment:local;background-position:0 9px}
.hw-input:focus,.hw-select:focus,.hw-textarea:focus{border-color:var(--ink);box-shadow:inset 0 0 0 1px var(--ink)}
.hw-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:18px}
.hw-row.end{justify-content:flex-end}
.hw-spacer{flex:1}
.hw-btn{font:inherit;font-weight:600;padding:9px 18px;border:1px solid var(--ink);background:var(--paper);color:var(--ink);cursor:pointer;display:inline-flex;align-items:center;gap:8px;
  transition:background-color .14s var(--ease),color .14s var(--ease)}
.hw-btn:hover{background:var(--band)}
.hw-btn:focus-visible,.hw-seg button:focus-visible,.hw-steps li:focus-visible{outline:2px solid var(--seal);outline-offset:2px}
.hw-btn.primary{background:var(--ink);color:#fff}
.hw-btn.primary:hover{background:#333}
.hw-btn.ghost{border-color:transparent;background:transparent;color:var(--muted);padding-left:4px;padding-right:4px;text-decoration:underline;text-underline-offset:3px}
.hw-btn.ghost:hover{color:var(--ink)}
.hw-btn[disabled]{opacity:.55;cursor:progress}
.hw-btn .spin{width:13px;height:13px;border:2px solid currentColor;border-right-color:transparent;border-radius:50%;animation:hwspin .7s linear infinite}
@keyframes hwspin{to{transform:rotate(360deg)}}
.hw-seg{display:inline-flex;flex-wrap:wrap;border:1px solid var(--ink)}
.hw-seg button{font:inherit;padding:9px 18px;border:0;border-right:1px solid var(--ink);background:var(--paper);color:var(--ink);cursor:pointer;transition:background-color .14s var(--ease)}
.hw-seg button:last-child{border-right:0}
.hw-seg button:hover{background:var(--band)}
.hw-seg button.on{background:var(--ink);color:#fff;font-weight:600}
.hw-drop{border:1px dashed var(--field);padding:24px;text-align:center;color:var(--muted);cursor:pointer;transition:background-color .14s var(--ease)}
.hw-drop:hover,.hw-drop.over{background:var(--band);color:var(--ink)}
.hw-drop strong{display:block;color:var(--ink)}
.hw-loader{position:fixed;inset:0;background:var(--paper);display:grid;place-items:center;z-index:50;transition:opacity .22s var(--ease)}
.hw-loader.hide{opacity:0;pointer-events:none}
.hw-loader .box{width:min(400px,86vw)}
.hw-loader .big{font-family:var(--serif);font-size:22px;font-weight:700}
.hw-loader .small{color:var(--muted);margin-top:4px;min-height:24px}
.hw-bar{height:3px;background:var(--hair);margin-top:18px}
.hw-bar i{display:block;height:100%;width:4%;background:var(--ink);transition:width .24s var(--ease)}
.hw-note{border:1px solid currentColor;padding:9px 13px;margin-top:16px}
.hw-note.info,.hw-note.ok{color:var(--ink);border-color:var(--hair);background:var(--band)}
.hw-note.warn{background:var(--warn-soft);color:var(--warn)}
.hw-note.bad{background:var(--seal-soft);color:var(--seal)}
.hw-list{margin-top:16px;padding:0;list-style:none;border-top:1px solid var(--ink)}
.hw-list li{font-size:var(--text-sm);padding:8px 2px;border-bottom:1px solid var(--hair);display:flex;gap:10px}
.hw-list li .tag{font-weight:700;flex:none;min-width:30px}
.hw-list li .tag.error{color:var(--seal)}
.hw-list li .tag.warn,.hw-list li .tag.warning{color:var(--warn)}
.hw-file{display:flex;align-items:center;gap:14px;padding:14px 0;border-bottom:1px solid var(--hair)}
.hw-file:first-of-type{border-top:1px solid var(--ink)}
.hw-file:last-of-type{border-bottom-color:var(--ink)}
.hw-file svg{width:26px;height:32px;flex:none;color:var(--ink)}
.hw-file .nm{font-weight:600;word-break:break-all}
.hw-file .mt{font-size:var(--text-sm);color:var(--muted)}
.hw-sheet{background:var(--paper);border:1px solid var(--hair);outline:1px solid var(--hair);outline-offset:5px;padding:56px 64px;margin:20px 6px 6px;
  max-height:640px;overflow:auto;white-space:pre-wrap;line-height:1.9;font-family:var(--serif)}
.hw-table{border-collapse:collapse;width:100%}
.hw-card>.hw-table{width:calc(100% - 40px)}
.hw-table th,.hw-table td{border:1px solid var(--ink);padding:6px 10px;font-size:var(--text-sm);text-align:center}
.hw-table th{background:var(--band);font-weight:600}
.hw-table.big td{font-size:var(--text-heading);font-weight:600;padding:8px}
.hw-toast{position:fixed;left:50%;bottom:24px;transform:translate(-50%,10px);background:var(--ink);color:#fff;padding:11px 18px;opacity:0;z-index:60;max-width:90vw;
  transition:opacity .2s var(--ease),transform .2s var(--ease)}
.hw-toast.on{opacity:1;transform:translate(-50%,0)}
.hw-toast.bad{background:var(--seal)}
.hw-foot{color:var(--muted);font-size:var(--text-sm);margin-top:40px;padding-top:12px;border-top:1px solid var(--ink)}
.hw-hidden{display:none!important}
@media (max-width:600px){.hw-shell{padding:22px 14px 56px}.hw-head{flex-wrap:wrap}.hw-status{margin-left:0;width:100%}
  .hw-card>:not(h2):not(.hw-desc){margin-left:14px;margin-right:14px}.hw-card>.hw-desc{padding:12px 14px 0}.hw-card>.hw-table{width:calc(100% - 28px)}.hw-sheet{padding:28px 20px}
  .hw-steps li{flex-direction:column;gap:0}.hw-seg{display:flex}.hw-seg button{flex:1 1 auto}}
@media (prefers-reduced-motion:reduce){*{transition:none!important;animation-duration:1ms!important}}
`;

let injected = false;
function inject() {
  if (injected) return;
  injected = true;
  for (const href of FONTS) {
    const l = document.createElement("link");
    l.rel = "stylesheet";
    l.href = href;
    document.head.appendChild(l);
  }
  const s = document.createElement("style");
  s.textContent = CSS;
  document.head.appendChild(s);
  if (!document.querySelector('meta[name="viewport"]')) {
    const m = document.createElement("meta");
    m.name = "viewport";
    m.content = "width=device-width,initial-scale=1";
    document.head.appendChild(m);
  }
}

/** Hyperscript: h("div", {class:"x", onclick}, child, "text", [more]) */
export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  if (props && (typeof props !== "object" || props instanceof Node || Array.isArray(props))) { kids.unshift(props); props = null; }
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else if (k === "style" && typeof v === "object") Object.assign(el.style, v);
    else if (k in el && k !== "list") el[k] = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  const add = (c) => {
    if (c == null || c === false) return;
    if (Array.isArray(c)) c.forEach(add);
    else el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
  };
  kids.forEach(add);
  return el;
}

/** App shell: title, optional step tabs, a loading screen. Utility layout: opens straight into the work. */
export function app({ title, subtitle = "", steps = null, root = document.body, footer = true } = {}) {
  inject();
  document.title = title;
  const status = h("span", { class: "hw-status", role: "status" }, "준비 중");
  const bar = h("i");
  const small = h("div", { class: "small" }, "처음 한 번은 10초 정도 걸려요");
  const big = h("div", { class: "big" }, `${title} 준비 중`);
  const loader = h("div", { class: "hw-loader" }, h("div", { class: "box" }, big, small, h("div", { class: "hw-bar" }, bar)));
  const main = h("main");
  const stepBar = steps ? h("ol", { class: "hw-steps" }) : null;
  const pages = [];
  const shell = h("div", { class: "hw-shell" },
    h("header", { class: "hw-head" }, h("div", null, h("h1", { class: "hw-title" }, title), subtitle && h("p", { class: "hw-sub" }, subtitle)), status),
    stepBar, main,
    footer && h("footer", { class: "hw-foot" }, "파일은 이 화면 안에서 만들어지고 어디에도 올라가지 않아요. hwpx-web, Apache-2.0"));
  root.append(shell, loader);

  const api = {
    main,
    current: 0,
    /** Pass as loadHwpx({ onProgress }) */
    progress(p) {
      small.textContent = p.label;
      bar.style.width = `${Math.max(6, Math.round((p.done / p.total) * 100))}%`;
    },
    ready(info) {
      bar.style.width = "100%";
      status.textContent = info?.loadMs ? `준비됨 · ${(info.loadMs / 1000).toFixed(1)}초` : "준비됨";
      status.classList.add("ready");
      setTimeout(() => loader.classList.add("hide"), 200);
    },
    fail(err) {
      big.textContent = "준비하지 못했어요";
      small.textContent = `${err?.message || err}. 새로 고침하면 다시 시도해요.`;
      small.style.color = "var(--bad)";
      bar.style.background = "var(--bad)";
    },
    page(i, ...content) {
      const el = h("section", { class: i === 0 ? "" : "hw-hidden" }, ...content);
      pages[i] = el;
      main.appendChild(el);
      return el;
    },
    go(i) {
      pages.forEach((p, j) => p && p.classList.toggle("hw-hidden", j !== i));
      if (stepBar) [...stepBar.children].forEach((li, j) => { li.classList.toggle("on", j === i); li.classList.toggle("done", j < i); li.setAttribute("aria-current", j === i ? "step" : "false"); });
      window.scrollTo({ top: 0 });
      api.current = i;
    },
  };
  if (steps) steps.forEach((s, i) => stepBar.appendChild(h("li", { class: i === 0 ? "on" : "", tabindex: 0, onclick: () => api.go(i), onkeydown: (e) => e.key === "Enter" && api.go(i) }, h("b", null, i + 1), s)));
  return api;
}

export const card = ({ title, desc } = {}, ...kids) => h("div", { class: "hw-card" }, title && h("h2", null, title), desc ? h("p", { class: "hw-desc" }, desc) : title && h("div", { style: { height: "14px" } }), ...kids);
/** Unboxed section: a heading on the page background (use around a sheet so boxes don't nest). */
export const section = ({ title, desc } = {}, ...kids) => h("div", { class: "hw-section" }, title && h("h2", null, title), desc && h("p", { class: "hw-desc", style: { marginBottom: 0 } }, desc), ...kids);
export const grid = (...kids) => h("div", { class: "hw-grid" }, ...kids);
export const row = (...kids) => h("div", { class: "hw-row" }, ...kids);
export const rowEnd = (...kids) => h("div", { class: "hw-row end" }, ...kids);
export const spacer = () => h("div", { class: "hw-spacer" });

let fieldSeq = 0;
/** Labelled input. kind: "text" | "textarea" | "code" | "select". Returns the wrapper; .input is the control. */
export function field({ label, value = "", placeholder = "", hint = "", kind = "text", options = [], wide = false, oninput } = {}) {
  let input;
  if (kind === "select") input = h("select", { class: "hw-select", onchange: oninput }, options.map((o) => h("option", { value: o.value ?? o, selected: (o.value ?? o) === value }, o.label ?? o)));
  else if (kind === "textarea" || kind === "code") input = h("textarea", { class: `hw-textarea${kind === "code" ? " code" : ""}`, placeholder, oninput, spellcheck: kind !== "code" }, value);
  else input = h("input", { class: "hw-input", value, placeholder, oninput });
  input.id = `hw-f${++fieldSeq}`;
  const w = h("div", { class: `hw-field${wide || kind !== "text" && kind !== "select" ? " wide" : ""}` }, label && h("label", { htmlFor: input.id }, label), input, hint && h("span", { class: "hint" }, hint));
  w.input = input;
  return w;
}

/** Button. variant: "primary" | "ai" | "ghost" | "". Use .busy(true/false) while working. */
export function button(label, onclick, variant = "") {
  const b = h("button", { class: `hw-btn ${variant}`, type: "button" }, label);
  b.addEventListener("click", async (e) => {
    if (b.disabled) return;
    try { b.busy(true); await onclick?.(e); }
    catch (err) { console.error(err); toast(err?.message || String(err), "bad"); }
    finally { b.busy(false); }
  });
  b.busy = (on) => {
    b.disabled = on;
    b.replaceChildren(...(on ? [h("span", { class: "spin" }), label] : [label]));
  };
  return b;
}

/** Single choice as a connected segmented control. onchange(value). */
export function chips(options, value, onchange) {
  const wrap = h("div", { class: "hw-seg", role: "radiogroup" });
  const draw = () => wrap.replaceChildren(...options.map((o) => {
    const v = o.value ?? o;
    return h("button", { type: "button", role: "radio", "aria-checked": String(v === value), class: v === value ? "on" : "", onclick: () => { value = v; draw(); onchange?.(v); } }, o.label ?? o);
  }));
  draw();
  wrap.set = (v) => { value = v; draw(); };
  return wrap;
}
export const segmented = chips;

/** File drop area. onfile({name, bytes}). */
export function dropzone({ accept = ".hwpx", title = "파일을 끌어다 놓거나 눌러서 고르세요", sub = "한글 문서(.hwpx)", onfile } = {}) {
  const input = h("input", { type: "file", accept, class: "hw-hidden" });
  const t = h("strong", null, title);
  const z = h("div", { class: "hw-drop" }, t, h("span", null, sub), input);
  const take = async (f) => { if (!f) return; t.textContent = f.name; await onfile?.({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }); };
  z.addEventListener("click", () => input.click());
  input.addEventListener("change", () => take(input.files[0]));
  z.addEventListener("dragover", (e) => { e.preventDefault(); z.classList.add("over"); });
  z.addEventListener("dragleave", () => z.classList.remove("over"));
  z.addEventListener("drop", (e) => { e.preventDefault(); z.classList.remove("over"); take(e.dataTransfer.files[0]); });
  return z;
}

export const note = (text, kind = "info") => h("div", { class: `hw-note ${kind}` }, text);

/** Issues list: [{level, message, line?}] */
export function issues(list) {
  if (!list?.length) return h("div");
  return h("ul", { class: "hw-list" }, list.map((v) => h("li", null, h("span", { class: `tag ${v.level}` }, v.level === "error" ? "오류" : "확인"), h("span", null, v.line ? `${v.line}행 · ` : "", v.message))));
}

/** A paper-like text preview. */
export const paper = (text) => h("div", { class: "hw-sheet" }, text);

/** Simple bordered table: rows = [{col: value}] */
export function table(rows, { cols = [...new Set(rows.flatMap((r) => Object.keys(r)))], big = false } = {}) {
  return h("table", { class: `hw-table${big ? " big" : ""}` }, h("tr", null, cols.map((c) => h("th", null, c))), rows.map((r) => h("tr", null, cols.map((c) => h("td", null, r[c] ?? "")))));
}

const kb = (n) => (n > 1024 * 1024 ? `${(n / 1048576).toFixed(1)}MB` : `${Math.max(1, Math.round(n / 1024))}KB`);

const DOC_ICON = '<svg viewBox="0 0 30 36" fill="none" aria-hidden="true"><path d="M2 3a2 2 0 0 1 2-2h15l9 9v23a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V3Z" fill="currentColor" opacity=".12"/><path d="M19 1v7a2 2 0 0 0 2 2h7M2 3a2 2 0 0 1 2-2h15l9 9v23a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V3Z" stroke="currentColor" stroke-width="1.5"/><path d="M8 18h14M8 23h14M8 28h9" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';

/** Downloadable file row (divider rows, no nested boxes). */
export function fileCard({ name, bytes, meta = "" }, download, primary = true) {
  const ic = h("span"); ic.innerHTML = DOC_ICON;
  return h("div", { class: "hw-file" }, ic.firstChild,
    h("div", { style: { minWidth: 0 } }, h("div", { class: "nm" }, name), h("div", { class: "mt" }, [kb(bytes.length), meta].filter(Boolean).join(" · "))),
    spacer(), button("내려받기", () => download(bytes, name), primary ? "primary" : ""));
}

let toastEl, toastTimer;
export function toast(text, kind = "") {
  inject();
  if (!toastEl) { toastEl = h("div", { class: "hw-toast" }); document.body.appendChild(toastEl); }
  toastEl.textContent = text;
  toastEl.className = `hw-toast on ${kind}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove("on"), kind === "bad" ? 5000 : 2600);
}

export const ui = { h, app, card, section, grid, row, rowEnd, spacer, field, button, chips, segmented, dropzone, note, issues, paper, table, fileCard, toast };
