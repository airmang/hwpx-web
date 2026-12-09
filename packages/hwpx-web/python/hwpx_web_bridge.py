# SPDX-License-Identifier: Apache-2.0
"""hwpx-web bridge: the only Python the browser calls.

Runs unchanged in CPython (tests) and Pyodide (browser). Every public function takes and returns
JSON-friendly values; document bytes go through files under OUT (the JS side reads them back).
"""
from __future__ import annotations

import json
import os
import sys
import types
from pathlib import Path

SCHOOL = Path(os.environ.get("HWPX_WEB_SCHOOL", "/hwpx-web/school"))
OUT = Path(os.environ.get("HWPX_WEB_OUT", "/hwpx-web/out"))


def _setup() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for sub in ("form", "report", "exam", "worksheet", "assessment", "openwebui"):
        p = str(SCHOOL / sub)
        if p not in sys.path:
            sys.path.insert(0, p)
    # exam_kit imports pymupdf at module level for reading Hancom render PDFs. The browser never
    # renders, so a placeholder module keeps the import working; any real use raises clearly.
    if "pymupdf" not in sys.modules:
        try:
            import pymupdf  # noqa: F401
        except ImportError:
            stub = types.ModuleType("pymupdf")

            def _unavailable(*_a, **_k):
                raise RuntimeError("pymupdf is not available in the browser (Hancom render step)")

            stub.open = _unavailable
            stub.Rect = _unavailable
            sys.modules["pymupdf"] = stub


_setup()


def _out(name: str) -> str:
    return str(OUT / name)


def versions() -> dict:
    from importlib.metadata import version

    out = {"python": sys.version.split()[0]}
    for dist in ("python-hwpx", "python-hwpx-automation", "lxml"):
        try:
            out[dist] = version(dist)
        except Exception:  # noqa: BLE001
            out[dist] = None
    return out


# ---------------------------------------------------------------- generic documents


def new_document(title: str, paragraphs: list[str], name: str = "문서.hwpx") -> dict:
    from hwpx import HwpxDocument

    d = HwpxDocument.new()
    if title:
        d.add_heading(title, 1)
    for p in paragraphs:
        d.add_paragraph(str(p))
    path = _out(name)
    d.save(path)
    return {"ok": True, "file": path, "valid": HwpxDocument.open(path).validate().ok}


def read_text(path: str, limit: int = 20000) -> dict:
    from hwpx import HwpxDocument

    d = HwpxDocument.open(path)
    text = d.text.plain()
    return {"text": text[:limit], "chars": len(text), "valid": d.validate().ok}


def preview_pages(path: str, title: str = "문서") -> dict:
    """Engine layout preview of a real .hwpx file (python-hwpx-automation), one HTML document per page.

    Page and line breaks are the engine's estimate of Hancom's; the tier/badge say so honestly.
    """
    # Hancom-fidelity renderer (per-run fonts, seated inline tables) ships in python-hwpx-automation 8.3.x.
    from hwpx_automation.preview import render_layout_preview

    p = render_layout_preview(Path(path).read_bytes(), mode="pages", title=title)
    return {"pages": p.page_html_documents(title=title), "tier": p.fidelity_tier, "badge": p.badge}


def warm() -> None:
    """Import the preview renderer ahead of time (called while the app waits on Gemini)."""
    from hwpx_automation.preview import render_layout_preview  # noqa: F401


# ---------------------------------------------------------------- the teacher's own file (.hwpx or .hwp)


def open_file(path: str, name: str = "문서.hwpx", max_chars: int = 12000) -> dict:
    """Open a teacher's .hwpx or .hwp (HWP 5.0 is converted by python-hwpx) and return it as .hwpx
    plus a numbered outline ("[id] 자리: 글") that Gemini can use to say what to change."""
    from hwpx import HwpxDocument

    d = HwpxDocument.open(path)
    out = _out(name)
    d.save(out)
    o = d.text.outline(max_chars=max_chars)
    return {"file": out, "outline": o.to_text(), "complete": o.complete,
            "converted": not Path(path).read_bytes().startswith(b"PK")}


def edit_file(path: str, changes: dict | None = None, replace: list | None = None,
              name: str = "고친 문서.hwpx") -> dict:
    """Apply Gemini's edits to the teacher's file: changes = {outline id: new text} (whole paragraph),
    replace = [{"찾기": ..., "바꿀글": ...}] (every occurrence, also in tables, headers, footers)."""
    from hwpx import HwpxDocument

    d = HwpxDocument.open(path)
    report: dict = {"unknown_ids": [], "overflow": [], "not_found": [], "replaced": 0}
    # Words that were in the original but are gone after the whole-paragraph rewrites were already
    # changed there; only words the file never had are "not found".
    original = d.text.plain() if replace else ""
    if changes:
        r = d.text.apply_changes({str(k): str(v) for k, v in changes.items()})
        rd = r.to_dict()
        report["unknown_ids"] = list(rd.get("unknownIds") or [])
        report["overflow"] = [str(x.get("id", x)) if isinstance(x, dict) else str(x) for x in (rd.get("overflow") or [])]
    for item in replace or []:
        find = str(item.get("찾기") or item.get("find") or "")
        new = str(item.get("바꿀글") if item.get("바꿀글") is not None else item.get("replace", ""))
        if not find:
            continue
        n = d.text.replace(find, new, everywhere=True)
        report["replaced"] += n
        if n == 0 and find not in original:
            report["not_found"].append(find)
    out = _out(name)
    d.save(out)
    return {"file": out, **report}


# ---------------------------------------------------------------- forms (hwpx-school form_kit)


def form_kits() -> dict:
    """Kits that ship a sample form (usable without the school's own form)."""
    import form_kit

    out = {}
    for kit_dir in sorted((SCHOOL / "form" / "kits").iterdir()):
        kj = kit_dir / "kit.json"
        if not kj.exists():
            continue
        kit = form_kit.load_kit(kit_dir)
        forms = {}
        for name, spec in (kit.get("서식") or {}).items():
            if spec.get("파일") and (kit_dir / spec["파일"]).exists():
                defaults = spec.get("기본값") or {}
                fields = list(defaults) + [k for k in (spec.get("칸") or {}) if k not in defaults]
                forms[name] = {"fields": fields, "defaults": defaults}
        if forms:
            out[kit_dir.name] = {"name": kit.get("이름", kit_dir.name), "about": kit.get("설명", ""), "forms": forms}
    return out


def fill_form(kit: str, form: str, values: dict, name: str = "양식.hwpx") -> dict:
    import form_kit
    from hwpx import HwpxDocument

    path = _out(name)
    r = form_kit.fill({"서식": form, "값": values}, SCHOOL / "form" / "kits" / kit, path)
    ok = bool(r.get("ok")) and os.path.exists(path)
    return {"ok": ok, "file": path if ok else None, "filled": r.get("채움", []), "blank": r.get("빈칸", []),
            "notes": {k: v for k, v in r.items() if k not in ("ok", "채움", "빈칸")},
            "valid": HwpxDocument.open(path).validate().ok if ok else False}


# ---------------------------------------------------------------- reports (hwpx-school report_kit)


def report_roles() -> dict:
    import report_kit

    return report_kit.roles(SCHOOL / "report" / "kits" / "standard")


def make_report(plan: dict, name: str = "보고서.hwpx") -> dict:
    import report_kit
    from hwpx import HwpxDocument

    kit = SCHOOL / "report" / "kits" / "standard"
    path = _out(name)
    r = report_kit.make(plan, kit, path, base_dir=kit)
    ok = bool(r.get("ok")) and os.path.exists(path)
    return {"ok": ok, "file": path if ok else None, "warnings": r.get("warnings", []), "errors": r.get("errors", []),
            "valid": HwpxDocument.open(path).validate().ok if ok else False}


# ---------------------------------------------------------------- exams (hwpx-school exam_kit)


def exam_sample() -> str:
    return (SCHOOL / "exam" / "samples" / "합성서식_6문항.md").read_text(encoding="utf-8")


def lint_exam(md: str) -> list[dict]:
    from exam_kit.lint import lint

    return [{"level": v.level, "code": v.code, "line": v.line_no, "message": v.msg} for v in lint(md, draft=False)]


def compose_exam(md: str, stem: str = "시험지") -> dict:
    from hwpx import HwpxDocument
    from exam_kit.compose import compose
    from exam_kit.kit import load_kit
    from exam_kit.lint import errors, lint
    from exam_kit.prepare import finalize_form, prepare_document
    from exam_kit.scan import scan_markdown
    from exam_kit.slots import auto_total_pages, fill_slots
    from exam_kit.verify import extract_answers, question_heads, verify_document

    kit_dir = SCHOOL / "exam" / "kits" / "synthetic"
    form = kit_dir / "synthetic_form.hwpx"
    problems = [{"code": v.code, "line": v.line_no, "message": v.msg} for v in errors(lint(md))]
    if problems:
        return {"ok": False, "lint": problems}
    kit = load_kit(kit_dir)
    s = scan_markdown(md, kit.front_matter)
    total = float(getattr(s.front, "만점", 0) or 0) or sum(float(q.points or 0) for q in s.questions)
    expected = {str(q.number): c.mark for q in s.questions for c in q.choices if c.correct}
    out = {"ok": True, "questions": len(s.questions), "expected": expected, "files": {}, "findings": {}}
    for label, answer_key in (("문항지", False), ("정답표시본", True)):
        doc, prep = prepare_document(form, kit)
        fill_slots(doc, kit, s.front, question_count=len(s.questions), total_points=total)
        auto_total_pages(doc, kit)  # 쪽 번호의 전체 쪽수를 한/글 자동 번호로
        prep = prep.refresh(doc)
        compose(doc, s, kit, answer_key=answer_key, image_root=OUT)
        finalize_form(doc, kit, prep)
        path = _out(f"{stem}_{label}.hwpx")
        doc.save(path)
        back = HwpxDocument.open(path)
        out["files"][label] = path
        out["findings"][label] = [str(f) for f in verify_document(back, kit, expect_answers=expected if answer_key else None, answer_key=answer_key, draft=False)]
        if answer_key:
            out["answers"] = extract_answers(back)
        out["heads"] = len(question_heads(back))
    return out


# ---------------------------------------------------------------- worksheets (hwpx-school worksheet)


def _md_problems(e: Exception) -> list[str]:
    """The engines report hand-written markdown problems as one ValueError: a list of lines."""
    lines = [ln.strip() for ln in str(e).splitlines() if ln.strip()]
    if lines and lines[0].startswith("조판할 수 없다"):
        lines = lines[1:]
    return [ln[2:] if ln.startswith("- ") else ln for ln in lines] or [str(e)]


def _worksheet_kit(school: str, teacher: str, subject: str) -> Path:
    """A school kit made the way the worksheet docs say: copy the seed kit and fill its band slots."""
    import shutil

    src = SCHOOL / "worksheet" / "kits" / "standard"
    kit = OUT / "_kits" / "worksheet"
    shutil.rmtree(kit, ignore_errors=True)
    shutil.copytree(src, kit)
    data = json.loads((kit / "kit.json").read_text(encoding="utf-8"))
    data["slots"] = {**data.get("slots", {}), "school": school, "teacher": teacher, "subject": subject}
    (kit / "kit.json").write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return kit


def compose_worksheet(md: str, school: str = "", teacher: str = "", subject: str = "", stem: str = "학습지") -> dict:
    """Markdown (worksheet block grammar) -> worksheet .hwpx and .docx from the same plan."""
    from worksheet.compose import compose

    kit = _worksheet_kit(school, teacher, subject)
    src = OUT / f"{stem}.md"
    src.write_text(md, encoding="utf-8")
    files = {}
    try:
        for ext in ("hwpx", "docx"):
            path = OUT / f"{stem}.{ext}"
            r = compose(src, kit, path)
            files[ext] = str(path)
            if ext == "hwpx":
                report = {"pages": r.pages_estimate, "tables": r.tables, "valid": r.validate_ok}
    except ValueError as e:
        return {"ok": False, "lint": _md_problems(e)}
    finally:
        src.unlink(missing_ok=True)
    return {"ok": True, "files": files, **report}


# ---------------------------------------------------------------- performance assessments (hwpx-school assessment)


def compose_assessment(md: str, stem: str = "수행평가") -> dict:
    """Markdown (assessment grammar) -> 학생용 and 정답용 (answers as memos) .hwpx, checked before writing."""
    from assessment.compose import compose

    src = OUT / f"{stem}.md"
    src.write_text(md, encoding="utf-8")
    try:
        r = compose(src, SCHOOL / "assessment" / "kits" / "standard", OUT / f"{stem}.hwpx")
    except ValueError as e:
        return {"ok": False, "lint": _md_problems(e)}
    finally:
        src.unlink(missing_ok=True)
    return {"ok": True, "files": {"학생용": str(r.student), "정답용": str(r.answers)}, "items": r.items}


# ---------------------------------------------------------------- document catalog (hwpx-school openwebui/guides)
# The kinds, their writing guides and the markdown -> engine converters all live in hwpx-school; the
# browser only runs them. A new kind or a changed spec there shows up here without touching this repo.


def doc_kinds(engines: list | None = None) -> list[dict]:
    """[{종류, 엔진, 설명}] that the given engines can build."""
    import guides

    return guides.kinds(engines)


def doc_guide(kind: str) -> dict:
    """hwpx-school's writing guide for one kind: {ok, doc_type, guide} (or ok False with the kind list)."""
    import guides

    return guides.guide(kind, host="canvas")


def doc_spec(kind: str) -> dict:
    import guides

    key = guides.guide(kind, host="canvas").get("doc_type") or kind
    spec = guides.doc_spec(key)
    if not spec:
        raise ValueError(f"unknown document kind: {kind}")
    engine, kit, form = spec
    return {"kind": key, "engine": engine, "kit": kit, "form": form}


def _school_info(profile: dict | None) -> dict:
    """Teacher-given school facts, plus what form kits derive (학교장 from 학교명 and so on)."""
    return {k: str(v).strip() for k, v in (profile or {}).items() if v not in (None, "") and str(v).strip()}


def make_doc(kind: str, markdown: str, stem: str = "", profile: dict | None = None) -> dict:
    try:
        return _make_doc(kind, markdown, stem, profile)
    except ValueError as e:  # the engines report manuscript problems as ValueError
        return {"ok": False, "kind": kind, "problems": _md_problems(e)}


def _make_doc(kind: str, markdown: str, stem: str = "", profile: dict | None = None) -> dict:
    """Manuscript written per doc_guide(kind) -> files [{label, name, file}], notes, blanks.

    Same steps as hwpx-school's openwebui worker (dates fixed, front matter normalised, blocks
    closed, markdown converted), but in-process: the engines run here, not through the MCP server.
    """
    import re

    import dates
    import worker  # noqa: F401  (normalize_front_matter, close_blocks; it imports the MCP server lazily)
    from hwpx import HwpxDocument

    spec = doc_spec(kind)
    key, engine, kit, form = spec["kind"], spec["engine"], spec["kit"], spec["form"]
    stem = re.sub(r'[\\/:*?"<>|]+', " ", stem or key).strip() or key
    md = markdown or ""
    if len(md.strip()) < 10:
        return {"ok": False, "kind": key, "problems": ["원고가 비어 있습니다."]}
    info = _school_info(profile)
    notes: list[str] = []
    direction = "past" if key in ("결과보고서", "회의록") or key.startswith("학교폭력") else "future"
    if engine != "exam":  # 시험지 머리말은 exam_kit 이 따로 검사한다(학년도·시행 꼴)
        md, date_notes = dates.fix_weekdays(md, direction)
        notes += date_notes
    files: list[dict] = []
    blanks: list[str] = []

    def one(label: str, path: str | None) -> None:
        if path and os.path.exists(path):
            files.append({"label": label, "name": os.path.basename(path), "file": path})

    if engine == "form":
        import md2form

        fill, warns, missing = md2form.convert(kit, form, md, profile=info)
        notes += warns
        r = _fill_form_data(kit, fill, stem)
        if not r["ok"]:
            return {"ok": False, "kind": key, "problems": [str(r.get("notes") or "서식을 채우지 못했습니다.")]}
        one(key, r["file"])
        blanks = list(r.get("blank") or [])
    elif engine == "report":
        import md2report

        plan, warns = md2report.convert(md)
        notes += warns
        r = make_report(plan, name=f"{stem}.hwpx")
        if not r["ok"]:
            return {"ok": False, "kind": key, "problems": [str(e) for e in r.get("errors") or []] or ["보고서를 만들지 못했습니다."]}
        notes += [str(w) for w in r.get("warnings") or []]
        one(key, r["file"])
    elif engine == "exam":
        r = compose_exam(md, stem=stem)
        if not r["ok"]:
            return {"ok": False, "kind": key, "problems": [f"{p['line']}행: {p['message']}" for p in r["lint"]]}
        for label, path in r["files"].items():
            one(label, path)
        notes += [f for fs in r["findings"].values() for f in fs]
    elif engine in ("worksheet", "assessment"):
        text, fm_notes = worker.normalize_front_matter(md, engine, stem)
        text, close_notes = worker.close_blocks(text, engine)
        notes += fm_notes + close_notes
        if engine == "worksheet":
            r = compose_worksheet(text, school=info.get("학교명", ""), teacher=info.get("교사", info.get("작성자", "")),
                                  subject=info.get("과목", ""), stem=stem)
        else:
            r = compose_assessment(text, stem=stem)
        if not r["ok"]:
            return {"ok": False, "kind": key, "problems": r["lint"]}
        for label, path in r["files"].items():
            one({"hwpx": key, "docx": "워드(.docx)"}.get(label, label), path)
    else:
        return {"ok": False, "kind": key, "problems": [f"이 자리에서는 '{key}'를 만들 수 없습니다."]}
    for f in files:
        f["valid"] = HwpxDocument.open(f["file"]).validate().ok if f["file"].endswith(".hwpx") else None
    return {"ok": bool(files), "kind": key, "engine": engine, "files": files, "notes": notes, "blanks": blanks}


def _fill_form_data(kit: str, fill: dict, stem: str) -> dict:
    import form_kit

    path = _out(f"{stem}.hwpx")
    r = form_kit.fill(fill, SCHOOL / "form" / "kits" / kit, path)
    ok = bool(r.get("ok")) and os.path.exists(path)
    return {"ok": ok, "file": path if ok else None, "blank": r.get("빈칸", []),
            "notes": {k: v for k, v in r.items() if k not in ("ok", "채움", "빈칸")}}


def call(fn: str, args_json: str) -> str:
    """Single entry point for JS: call(fn, json) -> json."""
    try:
        args = json.loads(args_json) if args_json else {}
        result = globals()[fn](**args)
        return json.dumps({"ok": True, "result": result}, ensure_ascii=False, default=str)
    except Exception as e:  # noqa: BLE001
        import traceback

        return json.dumps({"ok": False, "error": f"{type(e).__name__}: {e}",
                           "trace": traceback.format_exc()[-2000:]}, ensure_ascii=False)
