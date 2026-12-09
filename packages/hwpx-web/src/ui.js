// SPDX-License-Identifier: Apache-2.0
// hwpx-web/ui: a small, dependency-free UI kit so Canvas apps look finished, not generated.
// Design rules follow google-gemini/demolab gemini-frontend-design: utility layout with no hero,
// one font family, three body sizes, one accent, no decorative chips, no nested cards.
// Every helper returns a plain DOM element. Styles are injected once.

const FONT = "https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css";

const CSS = `
:root{
  --bg:#eef1ef;--surface:#fff;--sheet:#fdfdfc;--ink:#15201b;--muted:#54605a;--line:#dde3df;--line-strong:#c4cdc8;
  --accent:#1c5a44;--accent-hover:#164a38;--accent-soft:#e2eee8;--accent-ink:#fff;
  --warn:#8a5200;--warn-soft:#fbf0dc;--bad:#a8261c;--bad-soft:#fbe9e7;
  --text-heading:18px;--text-body:15px;--text-sm:13px;
  --r:12px;--r-s:8px;--ease:cubic-bezier(.22,1,.36,1);
}
*{box-sizing:border-box}
html,body{margin:0;background:var(--bg);color:var(--ink);font-family:"Pretendard Variable",Pretendard,-apple-system,"Apple SD Gothic Neo","Malgun Gothic",system-ui,sans-serif;
  font-size:var(--text-body);line-height:1.6;-webkit-font-smoothing:antialiased;word-break:keep-all;font-variant-numeric:tabular-nums}
.hw-shell{max-width:860px;margin:0 auto;padding:36px 22px 72px}
.hw-head{display:flex;align-items:flex-end;gap:16px;padding-bottom:20px;border-bottom:2px solid var(--ink);margin-bottom:0}
.hw-title{font-size:clamp(26px,4.2vw,34px);font-weight:800;letter-spacing:-.035em;line-height:1.15;margin:0}
.hw-sub{color:var(--muted);font-size:var(--text-body);margin:6px 0 0;max-width:60ch}
.hw-status{margin-left:auto;font-size:var(--text-sm);color:var(--muted);white-space:nowrap;padding-bottom:4px}
.hw-status.ready{color:var(--accent);font-weight:600}
.hw-steps{display:flex;margin:0 0 28px;padding:0;list-style:none;border-bottom:1px solid var(--line)}
.hw-steps li{flex:1;font-size:var(--text-sm);color:var(--muted);padding:14px 4px 12px;display:flex;gap:8px;align-items:center;justify-content:center;cursor:pointer;user-select:none;
  border-bottom:3px solid transparent;margin-bottom:-1px;transition:color .18s var(--ease),border-color .18s var(--ease)}
.hw-steps li b{font-weight:700}
.hw-steps li:hover{color:var(--ink)}
.hw-steps li.on{color:var(--ink);font-weight:700;border-bottom-color:var(--accent)}
.hw-steps li.done{color:var(--accent)}
.hw-card{background:var(--surface);border:1px solid var(--line);border-radius:var(--r);padding:26px 28px;margin-bottom:18px}
.hw-card h2,.hw-section h2{font-size:var(--text-heading);margin:0;font-weight:700;letter-spacing:-.02em;line-height:1.4}
.hw-desc{color:var(--muted);margin:4px 0 18px;max-width:65ch}
.hw-section{margin:30px 0 18px}
.hw-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:16px 18px}
.hw-field{display:flex;flex-direction:column;gap:6px}
.hw-field.wide{grid-column:1/-1}
.hw-field label{font-weight:600}
.hw-field .hint{font-size:var(--text-sm);color:var(--muted)}
.hw-input,.hw-select,.hw-textarea{font:inherit;color:var(--ink);background:var(--surface);border:1px solid var(--line-strong);border-radius:var(--r-s);padding:10px 12px;outline:none;width:100%;
  transition:border-color .16s var(--ease),box-shadow .16s var(--ease)}
.hw-textarea{min-height:120px;resize:vertical}
.hw-textarea.code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:var(--text-sm);line-height:1.7;min-height:320px;background:var(--sheet)}
.hw-input:focus,.hw-select:focus,.hw-textarea:focus{border-color:var(--accent);box-shadow:0 0 0 3px var(--accent-soft)}
.hw-row{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-top:20px}
.hw-row.end{justify-content:flex-end}
.hw-spacer{flex:1}
.hw-btn{font:inherit;font-weight:600;border-radius:var(--r-s);padding:10px 18px;border:1px solid var(--line-strong);background:var(--surface);color:var(--ink);cursor:pointer;display:inline-flex;align-items:center;gap:8px;
  transition:background-color .16s var(--ease),border-color .16s var(--ease),transform .14s var(--ease)}
.hw-btn:hover{background:var(--bg)}
.hw-btn:active{transform:translateY(1px)}
.hw-btn:focus-visible,.hw-seg button:focus-visible,.hw-steps li:focus-visible{outline:3px solid var(--accent-soft);outline-offset:1px}
.hw-btn.primary{background:var(--accent);color:var(--accent-ink);border-color:var(--accent)}
.hw-btn.primary:hover{background:var(--accent-hover)}
.hw-btn.ghost{border-color:transparent;background:transparent;color:var(--muted);padding-left:6px;padding-right:6px}
.hw-btn.ghost:hover{color:var(--ink)}
.hw-btn[disabled]{opacity:.55;cursor:progress}
.hw-btn svg{width:16px;height:16px;flex:none}
.hw-btn .spin{width:14px;height:14px;border:2px solid currentColor;border-right-color:transparent;border-radius:50%;animation:hwspin .7s linear infinite}
@keyframes hwspin{to{transform:rotate(360deg)}}
.hw-seg{display:inline-flex;flex-wrap:wrap;border:1px solid var(--line-strong);border-radius:var(--r-s);overflow:hidden;background:var(--surface)}
.hw-seg button{font:inherit;padding:10px 18px;border:0;border-right:1px solid var(--line);background:transparent;color:var(--muted);cursor:pointer;
  transition:background-color .16s var(--ease),color .16s var(--ease)}
.hw-seg button:last-child{border-right:0}
.hw-seg button:hover{color:var(--ink)}
.hw-seg button.on{background:var(--accent);color:var(--accent-ink);font-weight:600}
.hw-drop{border:1.5px dashed var(--line-strong);border-radius:var(--r);padding:26px;text-align:center;color:var(--muted);cursor:pointer;
  transition:border-color .16s var(--ease),background-color .16s var(--ease)}
.hw-drop:hover,.hw-drop.over{border-color:var(--accent);background:var(--accent-soft)}
.hw-drop strong{display:block;color:var(--ink)}
.hw-loader{position:fixed;inset:0;background:var(--bg);display:grid;place-items:center;z-index:50;transition:opacity .24s var(--ease)}
.hw-loader.hide{opacity:0;pointer-events:none}
.hw-loader .box{width:min(400px,86vw)}
.hw-loader .big{font-size:var(--text-heading);font-weight:700;letter-spacing:-.02em}
.hw-loader .small{color:var(--muted);margin-top:4px;min-height:24px}
.hw-bar{height:4px;background:var(--line);overflow:hidden;margin-top:18px;border-radius:2px}
.hw-bar i{display:block;height:100%;width:4%;background:var(--accent);transition:width .24s var(--ease)}
.hw-note{border-left:3px solid currentColor;border-radius:0 var(--r-s) var(--r-s) 0;padding:10px 14px;margin:16px 0 0}
.hw-note.info{background:var(--accent-soft);color:var(--accent)}
.hw-note.ok{background:var(--accent-soft);color:var(--accent)}
.hw-note.warn{background:var(--warn-soft);color:var(--warn)}
.hw-note.bad{background:var(--bad-soft);color:var(--bad)}
.hw-list{margin:16px 0 0;padding:0;list-style:none;border-top:1px solid var(--line)}
.hw-list li{font-size:var(--text-sm);padding:9px 2px;border-bottom:1px solid var(--line);display:flex;gap:10px}
.hw-list li .tag{font-weight:700;flex:none;min-width:30px}
.hw-list li .tag.error{color:var(--bad)}
.hw-list li .tag.warn,.hw-list li .tag.warning{color:var(--warn)}
.hw-file{display:flex;align-items:center;gap:16px;padding:16px 0;border-top:1px solid var(--line)}
.hw-file:last-of-type{border-bottom:1px solid var(--line)}
.hw-file svg{width:30px;height:36px;flex:none;color:var(--accent)}
.hw-file .nm{font-weight:600;word-break:break-all}
.hw-file .mt{font-size:var(--text-sm);color:var(--muted)}
.hw-sheet{background:var(--sheet);border:1px solid var(--line);box-shadow:0 1px 0 var(--line),0 18px 40px -24px rgba(21,32,27,.35);padding:56px 64px;margin-top:14px;
  max-height:640px;overflow:auto;white-space:pre-wrap;line-height:1.85}
.hw-table{border-collapse:collapse;width:100%;margin:8px 0 12px}
.hw-table th,.hw-table td{border:1px solid var(--line-strong);padding:6px 10px;font-size:var(--text-sm);text-align:center}
.hw-table th{background:var(--bg);font-weight:600}
.hw-table.big td{font-size:var(--text-heading);font-weight:600;padding:8px}
.hw-toast{position:fixed;left:50%;bottom:24px;transform:translate(-50%,12px);background:var(--ink);color:#fff;padding:12px 18px;border-radius:var(--r-s);opacity:0;z-index:60;max-width:90vw;
  transition:opacity .2s var(--ease),transform .2s var(--ease)}
.hw-toast.on{opacity:1;transform:translate(-50%,0)}
.hw-toast.bad{background:var(--bad)}
.hw-foot{color:var(--muted);font-size:var(--text-sm);margin-top:40px;padding-top:16px;border-top:1px solid var(--line)}
.hw-hidden{display:none!important}
@media (max-width:600px){.hw-shell{padding:24px 16px 56px}.hw-head{flex-wrap:wrap}.hw-status{margin-left:0;width:100%}
  .hw-card{padding:20px 18px}.hw-sheet{padding:28px 22px}.hw-steps li{flex-direction:column;gap:0}.hw-seg{display:flex}.hw-seg button{flex:1 1 auto}}
@media (prefers-reduced-motion:reduce){*{transition:none!important;animation-duration:1ms!important}}
`;

let injected = false;
function inject() {
  if (injected) return;
  injected = true;
  const l = document.createElement("link");
  l.rel = "stylesheet";
  l.href = FONT;
  document.head.appendChild(l);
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
