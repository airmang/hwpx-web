# SPDX-License-Identifier: Apache-2.0
"""python-hwpx Playground bridge: the only Python the Playground's worker calls itself.

Runs unchanged in CPython (tests) and Pyodide (browser). User code runs in /work: a file the user opened
is staged there, and every .hwpx the code writes there is a result the page can preview and download.
Public functions take and return JSON-friendly values.
"""
from __future__ import annotations

import io
import os
import sys
import time
import traceback
from pathlib import Path

WORK = Path(os.environ.get("HWPX_PLAYGROUND_WORK", "/work"))
_FILENAME = "<playground>"
_input: str | None = None


def setup() -> dict:
    WORK.mkdir(parents=True, exist_ok=True)
    os.chdir(WORK)
    return versions()


def versions() -> dict:
    from importlib.metadata import version

    out = {"python": sys.version.split()[0]}
    for dist in ("python-hwpx", "python-hwpx-automation", "lxml"):
        try:
            out[dist] = version(dist)
        except Exception:  # noqa: BLE001
            out[dist] = None
    return out


# ---------------------------------------------------------------- files


def set_input(name: str | None) -> None:
    """The file the user opened (already written under WORK by the page), or None."""
    global _input
    _input = str(WORK / name) if name else None


def _snapshot() -> dict[str, tuple[int, int]]:
    out = {}
    for p in WORK.rglob("*"):
        if p.is_file():
            st = p.stat()
            out[str(p.relative_to(WORK))] = (st.st_mtime_ns, st.st_size)
    return out


def files() -> list[dict]:
    return [{"name": k, "size": v[1]} for k, v in sorted(_snapshot().items())]


# ---------------------------------------------------------------- run


def run(code: str) -> dict:
    """Run user code as a fresh __main__ in WORK. stdout/stderr go to the page as they are printed.

    Returns the error (traceback cut to the user's own frames) and the files the code wrote or changed."""
    os.chdir(WORK)
    before = _snapshot()
    ns = {"__name__": "__main__", "__file__": _FILENAME, "INPUT": _input, "WORK": str(WORK)}
    t0 = time.perf_counter()
    error = None
    try:
        exec(compile(code, _FILENAME, "exec"), ns)  # noqa: S102 - this is the Playground's purpose
    except SystemExit as e:
        if e.code not in (None, 0):
            error = {"type": "SystemExit", "message": str(e.code), "line": None, "traceback": f"SystemExit: {e.code}"}
    except BaseException as e:  # noqa: BLE001
        error = _error(e)
    finally:
        sys.stdout.flush()
        sys.stderr.flush()
    ms = round((time.perf_counter() - t0) * 1000)
    after = _snapshot()
    changed = sorted((k for k, v in after.items() if before.get(k) != v), key=lambda k: after[k][0])
    return {"ok": error is None, "error": error, "ms": ms, "changed": changed, "files": files()}


def _error(e: BaseException) -> dict:
    tb = e.__traceback__
    # Drop this module's frames so the trace starts at the user's code.
    while tb is not None and tb.tb_frame.f_code.co_filename != _FILENAME:
        tb = tb.tb_next
    text = "".join(traceback.format_exception(type(e), e, tb))
    line = None
    if isinstance(e, SyntaxError) and e.filename == _FILENAME:
        line = e.lineno
    else:
        for frame, lineno in traceback.walk_tb(tb):
            if frame.f_code.co_filename == _FILENAME:
                line = lineno
    return {"type": type(e).__name__, "message": str(e), "line": line, "traceback": text}


# ---------------------------------------------------------------- inspect


def _safe(fn, default=None):
    try:
        return fn()
    except Exception:  # noqa: BLE001
        return default


def inspect(name: str) -> dict:
    """Structure and validation report for a document under WORK."""
    from hwpx import HwpxDocument

    path = WORK / name
    t0 = time.perf_counter()
    try:
        doc = HwpxDocument.open(str(path))
    except Exception as e:  # noqa: BLE001
        return {"ok": False, "name": name, "error": f"{type(e).__name__}: {e}"}
    try:
        report = doc.validate()
        issues = [
            {"part": i.part_name, "message": i.message, "line": i.line, "column": i.column,
             "severity": str(getattr(i.severity, "value", i.severity))}
            for i in report.issues
        ]
        conv = _safe(lambda: doc.conversion_report)
        parts = _safe(lambda: sorted(doc.package.files()), []) or []
        text = _safe(lambda: doc.text.plain(), "") or ""
        out = {
            "ok": True,
            "name": name,
            "size": path.stat().st_size,
            "valid": report.ok,
            "validatedParts": list(report.validated_parts),
            "issues": issues,
            "counts": {
                "구역": _safe(lambda: len(doc.sections)),
                "문단": _safe(lambda: len(doc.paragraphs)),
                "표": _safe(lambda: len(doc.tables.with_nested)),
                "그림": _safe(lambda: len(doc.media.pictures)),
                "수식": _safe(lambda: len(doc.shapes.equations)),
                "누름틀·양식": _safe(lambda: len(doc.fields.all)),
                "메모": _safe(lambda: len(doc.notes.memos)),
                "각주": _safe(lambda: len(doc.notes.footnotes)),
                "글자 수": len(text),
            },
            "tables": _tables(doc),
            "fonts": _fonts(doc),
            "pages": _pages(doc),
            "parts": [{"name": p, "size": _safe(lambda p=p: len(doc.package.get_part(p)))} for p in parts],
            "converted": bool(conv) if conv is not None else False,
            "text": text[:4000],
        }
    finally:
        _safe(doc.close)
    out["ms"] = round((time.perf_counter() - t0) * 1000)
    return out


def _tables(doc) -> list[dict]:
    m = _safe(lambda: doc.tables.map(), {}) or {}
    out = []
    for t in (m.get("tables") or [])[:50]:
        cells = t.get("cells") or []
        out.append({
            "rows": t.get("row_count") or t.get("rows") or (1 + max((c["row"] for c in cells), default=-1)),
            "cols": t.get("column_count") or t.get("cols") or (1 + max((c["col"] for c in cells), default=-1)),
            "nested": t.get("parent") is not None,
            "first": next((c["text"] for c in cells if c.get("text")), "")[:40],
        })
    return out


def _header_xml(doc):
    from lxml import etree

    paths = _safe(lambda: list(doc.package.header_paths()), []) or ["Contents/header.xml"]
    return _safe(lambda: etree.fromstring(doc.package.get_part(paths[0])))


_HH = "{http://www.hancom.co.kr/hwpml/2011/head}"


def _fonts(doc) -> list[dict]:
    header = _header_xml(doc)
    if header is None:
        return []
    out = []
    for ff in header.iter(f"{_HH}fontface"):
        for f in ff.findall(f"{_HH}font"):
            ti = f.find(f"{_HH}typeInfo")
            out.append({"lang": ff.get("lang"), "face": f.get("face"),
                        "family": ti.get("familyType") if ti is not None else None})
    return out


def _pages(doc) -> list[dict]:
    out = []
    for i, sec in enumerate(_safe(lambda: list(doc.sections), []) or []):
        pr = _safe(lambda sec=sec: sec.properties.page_size)
        mg = _safe(lambda sec=sec: sec.properties.page_margins)
        out.append({
            "section": i,
            "widthMm": _safe(lambda pr=pr: round(pr.width / 283.465, 1)),
            "heightMm": _safe(lambda pr=pr: round(pr.height / 283.465, 1)),
            "landscape": _safe(lambda pr=pr: str(pr.orientation)),
            "margins": _safe(lambda mg=mg: {k: round(getattr(mg, k) / 283.465, 1)
                                            for k in ("left", "right", "top", "bottom")}),
        })
    return out


# ---------------------------------------------------------------- preview
#
# The preview is python-hwpx-automation's layout renderer: lines, tables and pages stand where the engine
# lays them out. That renderer draws every run in one sans font; the patch below gives each run the faces
# its charPr names in the file (hangul, then latin), so a PC with those fonts (a school PC with 한/글 has
# 함초롬바탕·함초롬돋움) shows the real faces. Elsewhere a fallback of the same kind (serif/sans) is used.

_SERIF = ("'함초롬바탕', 'HCR Batang', '한컴바탕', 'Noto Serif KR', 'Nanum Myeongjo', 'AppleMyungjo', "
          "'Batang', serif")
_SANS = ("'함초롬돋움', 'HCR Dotum', '맑은 고딕', 'Malgun Gothic', 'Apple SD Gothic Neo', 'Noto Sans KR', "
         "'Nanum Gothic', sans-serif")
_SERIF_HINTS = ("바탕", "명조", "Batang", "Myeongjo", "궁서", "Gungsuh", "신명", "Times", "Serif", "serif")
_SERIF_FAMILIES = ("FCAT_MYUNGJO", "FCAT_OLDSTYLE", "FCAT_GUNGSEO")
_FONT_LINK = ('<link rel="stylesheet" href="https://fonts.googleapis.com/css2?'
              'family=Noto+Sans+KR:wght@400;700&family=Noto+Serif+KR:wght@400;700&display=swap" />')

_patched = False


def _quote(face: str) -> str:
    return "'" + "".join(c for c in face if c not in "\\'\"<>;{}&") + "'"


def _patch_preview_fonts() -> None:
    global _patched
    if _patched:
        return
    from hwpx_automation.preview import layout_preview as lp

    if hasattr(lp, "_font_family"):  # automation >= 8.3 sets each run's faces itself
        _patched = True
        return
    orig_collect, orig_css = lp._collect_style_maps, lp._character_css

    def collect(header):
        styles = orig_collect(header)
        if header is None:
            return styles
        faces: dict[str, dict[str, tuple[str, bool]]] = {}
        for ff in header.findall(f".//{lp._HH}fontface"):
            lang = (ff.get("lang") or "").upper()
            table = faces.setdefault(lang, {})
            for f in ff.findall(f"{lp._HH}font"):
                ti = f.find(f"{lp._HH}typeInfo")
                family = ti.get("familyType") if ti is not None else None
                face = f.get("face") or ""
                serif = family in _SERIF_FAMILIES or any(h in face for h in _SERIF_HINTS)
                table[f.get("id")] = (face, serif)
        for node in header.findall(f".//{lp._HH}charPr"):
            ref = node.find(f"{lp._HH}fontRef")
            char = styles["char"].get(node.get("id", ""))
            if char is None or ref is None:
                continue
            hangul = faces.get("HANGUL", {}).get(ref.get("hangul"))
            latin = faces.get("LATIN", {}).get(ref.get("latin"))
            if hangul or latin:
                names = []
                for item in (hangul, latin):
                    if item and item[0] and _quote(item[0]) not in names:
                        names.append(_quote(item[0]))
                serif = (hangul or latin)[1]
                char["font_family"] = ", ".join(names + [_SERIF if serif else _SANS])
        return styles

    def css(char, *, extended):
        out = orig_css(char, extended=extended)
        family = char.get("font_family")
        if not family:
            return out
        return f"{out}; font-family: {family}" if out else f"font-family: {family}"

    lp._collect_style_maps, lp._character_css = collect, css
    _patched = True


def preview(name: str) -> dict:
    """Engine layout preview of a .hwpx under WORK: one standalone HTML document per page."""
    _patch_preview_fonts()
    from hwpx_automation.preview import render_layout_preview

    t0 = time.perf_counter()
    try:
        p = render_layout_preview((WORK / name).read_bytes(), mode="pages", title=name)
    except Exception as e:  # noqa: BLE001
        return {"ok": False, "name": name, "error": f"{type(e).__name__}: {e}"}
    docs = [h.replace("</head>", f"  {_FONT_LINK}\n</head>", 1) for h in p.page_html_documents(title=name)]
    return {
        "ok": True,
        "name": name,
        "pages": docs,
        "sizes": [{"w": pg.width_mm, "h": pg.height_mm} for pg in p.pages],
        "tier": p.fidelity_tier,
        "badge": p.badge,
        "limitations": [lim.as_dict() for lim in p.limitations],
        "warnings": list(p.warnings),
        "ms": round((time.perf_counter() - t0) * 1000),
    }


# Captured-output helper for tests in CPython (the browser streams stdout itself).
def run_captured(code: str) -> dict:
    buf = io.StringIO()
    old = sys.stdout, sys.stderr
    sys.stdout = sys.stderr = buf
    try:
        r = run(code)
    finally:
        sys.stdout, sys.stderr = old
    r["output"] = buf.getvalue()
    return r
