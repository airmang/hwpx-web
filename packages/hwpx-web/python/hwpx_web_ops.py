# SPDX-License-Identifier: Apache-2.0
"""hwpx-web SDK runtime: the ops-only Python side of ``hwpx-web.ops/v1``.

Pure Python. Runs unchanged in CPython (pytest) and in Pyodide (browser Worker). The JS host calls
exactly one entry point, :func:`dispatch`, with a message type and JSON-friendly payload; there is
no message that evaluates code. Document bytes stay in this process, keyed by handle.

Two op kinds, never mixed in one batch (their save contracts differ):

* **edit** ops are python-hwpx's edit-plan vocabulary (``hwpx.edit-plan/v1``), run through
  ``hwpx.plan.apply_edit_plan``: byte-preserving, all-or-nothing, with a plan report.
* **write** ops go through the object model (``HwpxDocument``) and save once at the end.

Every failure is an :class:`OpsError` with ``code``, ``message``, ``context``, ``suggestion``.
Nothing is committed to the handle unless every op succeeds and (by default) the result validates.
"""
from __future__ import annotations

import base64
import io
import os
import re
import shutil
import sys
import tempfile
import zipfile
from typing import Any, Callable, Mapping

SCHEMA_VERSION = "hwpx-web.ops/v1"
PROTOCOL = 1

#: Edit ops: the engine's edit-plan vocabulary, frozen for ops/v1. Keys are allowed args; the
#: boolean says whether the arg is required. Kept in step with ``hwpx.plan.PLAN_OPS`` by a test.
EDIT_OPS: dict[str, dict[str, bool]] = {
    "paragraph_patch": {"patches": True},
    "fill_cells": {"cells": True, "fit_max_lines": False, "min_font_pt": False},
    "apply_table_ops": {"ops": True},
    "apply_body_ops": {"ops": True},
    "recolor_runs_by_color": {"from_hexes": True, "to_color": True},
    "strip_runs_by_color": {"hex_colors": True},
    "strip_trailing_table_captions": {},
}

#: Write ops: object-model wrappers for building or rewording a document.
WRITE_OPS: dict[str, dict[str, bool]] = {
    "set_text": {"changes": True},
    "find_replace": {"find": True, "replace": True, "regex": False, "expect": False},
    "add_heading": {"text": True, "level": False},
    "add_paragraph": {"text": True},
    "add_table": {"rows": True, "cols": True, "cells": False, "header_rows": False},
    "add_picture": {"data_base64": True, "format": True, "width_mm": False, "height_mm": False, "align": False},
    "add_page_break": {},
}

QUERIES = ("info", "text", "outline", "tables", "validate")
EXPORT_FORMATS = ("hwpx", "txt", "md")
_PICTURE_FORMATS = ("png", "jpg", "jpeg", "gif", "bmp")
_MAX_ROWS = 200
_MAX_COLS = 30


class OpsError(Exception):
    def __init__(self, code: str, message: str, *, context: Mapping[str, Any] | None = None,
                 suggestion: str | None = None) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.context = dict(context or {})
        self.suggestion = suggestion

    def to_dict(self) -> dict[str, Any]:
        out: dict[str, Any] = {"code": self.code, "message": self.message}
        if self.context:
            out["context"] = self.context
        if self.suggestion:
            out["suggestion"] = self.suggestion
        return out


def _from_engine_error(exc: Exception) -> OpsError:
    """Carry python-hwpx's structured ``HwpxError`` fields across unchanged."""
    to_dict = getattr(exc, "to_dict", None)
    info = to_dict() if callable(to_dict) else {}
    code = info.get("code") or getattr(exc, "code", None) or "engine/error"
    return OpsError(
        f"engine/{code}" if not str(code).startswith("engine/") else str(code),
        str(getattr(exc, "message", None) or exc),
        context={"type": type(exc).__name__, **({"engine": info} if info else {})},
        suggestion=info.get("suggestion") or getattr(exc, "suggestion", None),
    )


# ------------------------------------------------------------------------------------------ store


class _Doc:
    __slots__ = ("data", "name", "revision")

    def __init__(self, data: bytes, name: str) -> None:
        self.data = data
        self.name = name
        self.revision = 0


_DOCS: dict[str, _Doc] = {}
_SEQ = [0]


def _new_handle(data: bytes, name: str) -> str:
    _SEQ[0] += 1
    handle = f"d{_SEQ[0]}"
    _DOCS[handle] = _Doc(data, name)
    return handle


def _doc(handle: Any) -> _Doc:
    doc = _DOCS.get(str(handle))
    if doc is None:
        raise OpsError("doc/unknown-handle", f"No open document with handle {handle!r}.",
                       context={"handle": handle}, suggestion="Open or create a document first; closed handles cannot be reused.")
    return doc


def _as_bytes(data: Any) -> bytes:
    if isinstance(data, (bytes, bytearray, memoryview)):
        return bytes(data)
    to_bytes = getattr(data, "to_bytes", None)  # Pyodide JsProxy of a Uint8Array
    if callable(to_bytes):
        return bytes(to_bytes())
    raise OpsError("protocol/bad-bytes", "Expected document bytes (Uint8Array).", context={"got": type(data).__name__})


# ----------------------------------------------------------------------------------- versions


def versions() -> dict[str, Any]:
    from importlib.metadata import version

    out: dict[str, Any] = {"python": sys.version.split()[0], "schemaVersion": SCHEMA_VERSION, "protocol": PROTOCOL}
    for dist in ("python-hwpx", "python-hwpx-automation", "lxml"):
        try:
            out[dist] = version(dist)
        except Exception:  # noqa: BLE001
            out[dist] = None
    return out


def capabilities() -> dict[str, Any]:
    has_md = _has_automation()
    return {
        "editOps": sorted(EDIT_OPS),
        "writeOps": sorted(WRITE_OPS),
        "queries": list(QUERIES),
        "exportFormats": [f for f in EXPORT_FORMATS if f != "md" or has_md],
        "markdown": has_md,
        "exec": False,
    }


def _has_automation() -> bool:
    try:
        import hwpx_automation  # noqa: F401
    except Exception:  # noqa: BLE001
        return False
    return True


# --------------------------------------------------------------------------- open / create


def open_document(data: Any, name: str = "문서.hwpx") -> dict[str, Any]:
    from hwpx import HwpxDocument

    raw = _as_bytes(data)
    converted = False
    if raw[:4] == b"\xd0\xcf\x11\xe0":  # OLE2: a legacy .hwp file
        try:
            raw = HwpxDocument.open(raw).to_bytes()
        except Exception as exc:  # noqa: BLE001
            raise OpsError("doc/open-failed", f"Could not convert the .hwp file: {exc}",
                           context={"name": name, "format": "hwp"},
                           suggestion="Save the file as .hwpx in Hancom and try again.") from exc
        converted = True
    elif raw[:2] != b"PK":
        raise OpsError("doc/open-failed", "This is not an .hwpx (zip) or .hwp file.", context={"name": name})
    try:
        HwpxDocument.open(raw)
    except Exception as exc:  # noqa: BLE001
        err = _from_engine_error(exc)
        raise OpsError("doc/open-failed", err.message, context={"name": name, **err.context},
                       suggestion=err.suggestion) from exc
    handle = _new_handle(raw, name)
    return {"handle": handle, "revision": 0, "converted": converted, "name": name}


def create_document(name: str = "문서.hwpx", markdown: str | None = None, style: str | None = None) -> dict[str, Any]:
    from hwpx import HwpxDocument

    if markdown is not None:
        if not _has_automation():
            raise OpsError("capability/missing", "Creating from Markdown needs python-hwpx-automation.",
                           suggestion='Create the engine with { features: ["markdown"] }.')
        from hwpx_automation.markdown._import import from_markdown

        try:
            doc = from_markdown(str(markdown), style=style)
        except Exception as exc:  # noqa: BLE001
            raise _from_engine_error(exc) from exc
    else:
        doc = HwpxDocument.new()
    handle = _new_handle(doc.to_bytes(), name)
    return {"handle": handle, "revision": 0, "converted": False, "name": name}


def close_document(handle: str) -> dict[str, Any]:
    _doc(handle)
    del _DOCS[str(handle)]
    return {"closed": handle}


# -------------------------------------------------------------------------------- validation


def _err(msg: str, path: str, **ctx: Any) -> OpsError:
    return OpsError("ops/schema", msg, context={"path": path, **ctx},
                    suggestion=f"See the {SCHEMA_VERSION} JSON Schema (opsSchema()).")


def validate_batch(batch: Any) -> dict[str, Any]:
    """Static check of an ops/v1 batch (no document touched). Returns ``{kind, ops, verify, dryRun}``."""
    if not isinstance(batch, Mapping):
        raise _err("A batch must be an object.", "$")
    allowed = {"schemaVersion", "ops", "partial", "verify", "dryRun"}
    extra = sorted(set(batch) - allowed)
    if extra:
        raise _err(f"Unknown batch field(s): {', '.join(extra)}", "$", unknown=extra)
    if batch.get("schemaVersion") != SCHEMA_VERSION:
        raise _err(f'schemaVersion must be "{SCHEMA_VERSION}".', "$.schemaVersion", got=batch.get("schemaVersion"))
    if batch.get("partial", False) is not False:
        raise OpsError("ops/partial-unsupported", "ops/v1 is all or nothing; partial must be false.",
                       context={"path": "$.partial"})
    verify = batch.get("verify", {"validate": True})
    if not isinstance(verify, Mapping) or set(verify) - {"validate"} or not isinstance(verify.get("validate", True), bool):
        raise _err('verify must be {"validate": boolean}.', "$.verify")
    dry = batch.get("dryRun", False)
    if not isinstance(dry, bool):
        raise _err("dryRun must be a boolean.", "$.dryRun")
    ops = batch.get("ops")
    if not isinstance(ops, list) or not ops:
        raise _err("ops must be a non-empty array.", "$.ops")
    kinds: set[str] = set()
    norm: list[dict[str, Any]] = []
    for i, item in enumerate(ops):
        path = f"$.ops[{i}]"
        if not isinstance(item, Mapping) or set(item) - {"op", "args"}:
            raise _err("Each op must be {op, args}.", path)
        name = item.get("op")
        args = item.get("args", {})
        if not isinstance(args, Mapping):
            raise _err("args must be an object.", f"{path}.args")
        if name in EDIT_OPS:
            spec, kind = EDIT_OPS[name], "edit"
        elif name in WRITE_OPS:
            spec, kind = WRITE_OPS[name], "write"
        else:
            raise OpsError("ops/unknown-op", f"Unknown op {name!r}.", context={"path": f"{path}.op", "op": name},
                           suggestion=f"Edit ops: {', '.join(sorted(EDIT_OPS))}. Write ops: {', '.join(sorted(WRITE_OPS))}.")
        unknown = sorted(set(args) - set(spec))
        if unknown:
            raise _err(f"op {name!r} does not take: {', '.join(unknown)}", f"{path}.args", allowed=sorted(spec))
        missing = sorted(k for k, req in spec.items() if req and k not in args)
        if missing:
            raise _err(f"op {name!r} is missing: {', '.join(missing)}", f"{path}.args", missing=missing)
        _check_args(name, dict(args), f"{path}.args")
        kinds.add(kind)
        norm.append({"op": name, "args": dict(args)})
    if len(kinds) > 1:
        raise OpsError("ops/mixed-kinds", "A batch cannot mix edit ops and write ops.",
                       context={"editOps": sorted(EDIT_OPS), "writeOps": sorted(WRITE_OPS)},
                       suggestion="Send two batches: edits to an opened file first, then writes (or the other way).")
    return {"kind": kinds.pop(), "ops": norm, "validate": verify.get("validate", True), "dryRun": dry}


def _is_int(v: Any, lo: int = 0, hi: int | None = None) -> bool:
    return isinstance(v, int) and not isinstance(v, bool) and v >= lo and (hi is None or v <= hi)


def _check_args(name: str, a: dict[str, Any], path: str) -> None:
    def need(cond: bool, msg: str, key: str) -> None:
        if not cond:
            raise _err(msg, f"{path}.{key}")

    for key in ("patches", "cells", "ops", "from_hexes", "hex_colors"):
        if key in a and name in EDIT_OPS:
            need(isinstance(a[key], list) and len(a[key]) > 0, f"{key} must be a non-empty array.", key)
    if name == "set_text":
        need(isinstance(a["changes"], Mapping) and len(a["changes"]) > 0
             and all(isinstance(k, str) and isinstance(v, str) for k, v in a["changes"].items()),
             "changes must map outline ids to strings.", "changes")
    elif name == "find_replace":
        need(isinstance(a["find"], str) and a["find"] != "", "find must be a non-empty string.", "find")
        need(isinstance(a["replace"], str), "replace must be a string.", "replace")
        need(isinstance(a.get("regex", False), bool), "regex must be a boolean.", "regex")
        need("expect" not in a or _is_int(a["expect"], 1), "expect must be an integer >= 1.", "expect")
    elif name in ("add_heading", "add_paragraph"):
        need(isinstance(a["text"], str), "text must be a string.", "text")
        if name == "add_heading":
            need(_is_int(a.get("level", 1), 1, 6), "level must be 1..6.", "level")
    elif name == "add_table":
        need(_is_int(a["rows"], 1, _MAX_ROWS), f"rows must be 1..{_MAX_ROWS}.", "rows")
        need(_is_int(a["cols"], 1, _MAX_COLS), f"cols must be 1..{_MAX_COLS}.", "cols")
        cells = a.get("cells")
        if cells is not None:
            need(isinstance(cells, list) and len(cells) <= a["rows"]
                 and all(isinstance(r, list) and len(r) <= a["cols"] and all(isinstance(c, str) for c in r) for r in cells),
                 "cells must be rows of strings that fit rows x cols.", "cells")
        need("header_rows" not in a or _is_int(a["header_rows"], 0, a["rows"]), "header_rows must be 0..rows.", "header_rows")
    elif name == "add_picture":
        need(isinstance(a["data_base64"], str) and a["data_base64"] != "", "data_base64 must be base64 text.", "data_base64")
        need(str(a["format"]).lower() in _PICTURE_FORMATS, f"format must be one of {', '.join(_PICTURE_FORMATS)}.", "format")
        for k in ("width_mm", "height_mm"):
            need(k not in a or (isinstance(a[k], (int, float)) and not isinstance(a[k], bool) and 1 <= a[k] <= 500),
                 f"{k} must be 1..500.", k)
        need(a.get("align", "center") in ("left", "center", "right"), "align must be left, center or right.", "align")


# ------------------------------------------------------------------------------------- apply


def apply(handle: str, batch: Any) -> dict[str, Any]:
    doc = _doc(handle)
    plan = validate_batch(batch)
    runner = _apply_edit if plan["kind"] == "edit" else _apply_write
    new, report = runner(doc.data, plan["ops"])
    validation = _validation_summary(new) if plan["validate"] else None
    if validation is not None and not validation["ok"]:
        raise OpsError("ops/validate-failed", "The result did not pass validate(); nothing was changed.",
                       context={"validation": validation},
                       suggestion="Check the ops against query('tables'/'outline') and try again.")
    changed = new != doc.data
    if not plan["dryRun"]:
        doc.data = new
        if changed:
            doc.revision += 1
    return {
        "handle": handle,
        "kind": plan["kind"],
        "dryRun": plan["dryRun"],
        "changed": changed,
        "revision": doc.revision,
        "report": report,
        "validation": validation,
    }


def _apply_edit(data: bytes, ops: list[dict[str, Any]]) -> tuple[bytes, dict[str, Any]]:
    from hwpx.plan import PlanValidationError, apply_edit_plan

    tmp = tempfile.mkdtemp(prefix="hwpx-web-")
    try:
        src = os.path.join(tmp, "source.hwpx")
        out = os.path.join(tmp, "output.hwpx")
        with open(src, "wb") as fh:
            fh.write(data)
        plan = {
            "schemaVersion": "hwpx.edit-plan/v1",
            "source": src,
            "output": out,
            "steps": [{"id": f"op{i}", "op": o["op"], "args": o["args"]} for i, o in enumerate(ops)],
        }
        try:
            report = apply_edit_plan(plan).to_dict()
        except PlanValidationError as exc:
            err = _from_engine_error(exc)
            raise OpsError("ops/schema", err.message, context=err.context, suggestion=err.suggestion) from exc
        except Exception as exc:  # noqa: BLE001
            raise _from_engine_error(exc) from exc
        report = _scrub_paths(report, tmp)
        if not report.get("ok"):
            failed = report.get("failedStepId")
            index = int(failed[2:]) if isinstance(failed, str) and failed.startswith("op") else None
            raise OpsError("ops/refused", "The engine refused an op; nothing was changed.",
                           context={"opIndex": index, "op": ops[index]["op"] if index is not None else None, "report": report},
                           suggestion="See context.report.steps[*].detail.skipped for the reason.")
        with open(out, "rb") as fh:
            return fh.read(), report
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def _scrub_paths(value: Any, tmp: str) -> Any:
    """Plan reports carry temp file paths; they mean nothing to the caller."""
    if isinstance(value, str):
        return value.replace(tmp + os.sep, "").replace(tmp, "")
    if isinstance(value, list):
        return [_scrub_paths(v, tmp) for v in value]
    if isinstance(value, dict):
        return {k: _scrub_paths(v, tmp) for k, v in value.items()}
    return value


def _apply_write(data: bytes, ops: list[dict[str, Any]]) -> tuple[bytes, dict[str, Any]]:
    from hwpx import HwpxDocument

    try:
        d = HwpxDocument.open(data)
    except Exception as exc:  # noqa: BLE001
        raise _from_engine_error(exc) from exc
    steps = []
    for i, o in enumerate(ops):
        try:
            detail = _WRITERS[o["op"]](d, o["args"])
        except OpsError as exc:
            exc.context.setdefault("opIndex", i)
            exc.context.setdefault("op", o["op"])
            raise
        except Exception as exc:  # noqa: BLE001
            err = _from_engine_error(exc)
            err.context.update({"opIndex": i, "op": o["op"]})
            raise err from exc
        steps.append({"op": o["op"], **detail})
    try:
        new = d.to_bytes()
    except Exception as exc:  # noqa: BLE001
        raise _from_engine_error(exc) from exc
    return new, {"ok": True, "steps": steps}


def _w_set_text(d: Any, a: dict[str, Any]) -> dict[str, Any]:
    r = d.text.apply_changes(dict(a["changes"]))
    unknown = list(getattr(r, "unknown_ids", ()) or ())
    if unknown:
        raise OpsError("ops/refused", f"Unknown outline id(s): {', '.join(unknown)}", context={"unknownIds": unknown},
                       suggestion="Use ids from query('outline') of the current revision.")
    overflow = getattr(r, "overflow", ()) or ()
    return {"changed": len(a["changes"]), "overflow": [str(x) for x in overflow]}


def _w_find_replace(d: Any, a: dict[str, Any]) -> dict[str, Any]:
    n = d.text.replace(a["find"], a["replace"], regex=bool(a.get("regex", False)), everywhere=True)
    expect = a.get("expect")
    if n == 0 or (expect is not None and n != expect):
        raise OpsError("ops/refused", f"find_replace matched {n} time(s)" + (f", expected {expect}" if expect else "") + ".",
                       context={"find": a["find"], "matched": n, "expected": expect},
                       suggestion="Check the exact text with query('text').")
    return {"replaced": n}


def _w_add_heading(d: Any, a: dict[str, Any]) -> dict[str, Any]:
    d.add_heading(a["text"], int(a.get("level", 1)))
    return {}


def _w_add_paragraph(d: Any, a: dict[str, Any]) -> dict[str, Any]:
    for line in str(a["text"]).split("\n"):
        d.add_paragraph(line)
    return {}


def _w_add_table(d: Any, a: dict[str, Any]) -> dict[str, Any]:
    rows, cols = int(a["rows"]), int(a["cols"])
    kw: dict[str, Any] = {}
    if a.get("header_rows"):
        kw["header_rows"] = int(a["header_rows"])
    table = d.add_table(rows, cols, **kw)
    for r, row in enumerate(a.get("cells") or []):
        for c, text in enumerate(row):
            if text:
                table.cell(r, c).text = text
    return {"rows": rows, "cols": cols}


def _w_add_picture(d: Any, a: dict[str, Any]) -> dict[str, Any]:
    try:
        raw = base64.b64decode(a["data_base64"], validate=True)
    except Exception as exc:  # noqa: BLE001
        raise OpsError("ops/schema", "data_base64 is not valid base64.", context={"path": "args.data_base64"}) from exc
    fmt = str(a["format"]).lower()
    kw: dict[str, Any] = {"alignment": a.get("align", "center")}
    if "width_mm" in a:
        kw["width_mm"] = float(a["width_mm"])
    if "height_mm" in a:
        kw["height_mm"] = float(a["height_mm"])
    d.add_picture(raw, "jpg" if fmt == "jpeg" else fmt, **kw)
    return {"bytes": len(raw)}


def _w_add_page_break(d: Any, a: dict[str, Any]) -> dict[str, Any]:
    p = d.add_paragraph("")
    el = getattr(p, "element", None)
    if el is None:
        raise OpsError("capability/missing", "This engine version cannot set a page break.")
    el.set("pageBreak", "1")
    return {}


_WRITERS: dict[str, Callable[[Any, dict[str, Any]], dict[str, Any]]] = {
    "set_text": _w_set_text,
    "find_replace": _w_find_replace,
    "add_heading": _w_add_heading,
    "add_paragraph": _w_add_paragraph,
    "add_table": _w_add_table,
    "add_picture": _w_add_picture,
    "add_page_break": _w_add_page_break,
}


# ------------------------------------------------------------------------------------- query


def _validation_summary(data: bytes) -> dict[str, Any]:
    from hwpx import HwpxDocument

    try:
        r = HwpxDocument.open(data).validate()
    except Exception as exc:  # noqa: BLE001
        err = _from_engine_error(exc)
        return {"ok": False, "errors": [err.message], "warnings": []}
    return {
        "ok": bool(r.ok),
        "errors": [str(e) for e in list(getattr(r, "errors", []) or [])[:50]],
        "warnings": [str(w) for w in list(getattr(r, "warnings", []) or [])[:50]],
    }


_HP = "{http://www.hancom.co.kr/hwpml/2011/paragraph}"
_SECTION_RE = re.compile(r"^Contents/section(\d+)\.xml$")


def _section_parts(data: bytes) -> list[tuple[str, bytes]]:
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        names = sorted((n for n in z.namelist() if _SECTION_RE.match(n)), key=lambda n: int(_SECTION_RE.match(n).group(1)))
        return [(n, z.read(n)) for n in names]


def _cell_text(tc: Any) -> str:
    """Text of a cell's own paragraphs (nested tables are listed separately)."""
    paras = []
    for sub in tc.findall(f"{_HP}subList"):
        for p in sub.findall(f"{_HP}p"):
            parts = []
            for t in p.iter(f"{_HP}t"):
                if any(anc.tag == f"{_HP}tbl" for anc in _ancestors_until(t, p)):
                    continue
                parts.append("".join(t.itertext()))
            paras.append("".join(parts))
    return "\n".join(paras)


def _ancestors_until(el: Any, stop: Any) -> list[Any]:
    out = []
    cur = el.getparent()
    while cur is not None and cur is not stop:
        out.append(cur)
        cur = cur.getparent()
    return out


def _tables(data: bytes, max_cells: int = 2000) -> list[dict[str, Any]]:
    """Tables addressed exactly as fill_cells/apply_table_ops count them: per section part, every
    ``<hp:tbl>`` in document order of its open tag (nested tables included)."""
    from lxml import etree

    out: list[dict[str, Any]] = []
    budget = max_cells
    for part, xml in _section_parts(data):
        root = etree.fromstring(xml, parser=etree.XMLParser(resolve_entities=False, no_network=True, huge_tree=False))
        for index, tbl in enumerate(root.iter(f"{_HP}tbl")):
            rows = int(tbl.get("rowCnt", "0") or 0)
            cols = int(tbl.get("colCnt", "0") or 0)
            nested = any(anc.tag == f"{_HP}tbl" for anc in _ancestors_until(tbl, root))
            cells = []
            for tr in tbl.findall(f"{_HP}tr"):
                for tc in tr.findall(f"{_HP}tc"):
                    addr = tc.find(f"{_HP}cellAddr")
                    span = tc.find(f"{_HP}cellSpan")
                    if budget <= 0:
                        break
                    budget -= 1
                    cells.append({
                        "row": int(addr.get("rowAddr", 0)) if addr is not None else None,
                        "col": int(addr.get("colAddr", 0)) if addr is not None else None,
                        "rowSpan": int(span.get("rowSpan", 1)) if span is not None else 1,
                        "colSpan": int(span.get("colSpan", 1)) if span is not None else 1,
                        "text": _cell_text(tc),
                    })
            out.append({"section_path": part, "table_index": index, "rows": rows, "cols": cols,
                        "nested": nested, "cells": cells})
    return out


def query(handle: str, queries: Any) -> dict[str, Any]:
    from hwpx import HwpxDocument

    doc = _doc(handle)
    if isinstance(queries, (str, Mapping)):
        queries = [queries]
    if not isinstance(queries, list) or not queries:
        raise OpsError("query/schema", "queries must be a name, {name, ...options}, or a non-empty array of those.",
                       suggestion=f"Names: {', '.join(QUERIES)}")
    d = None
    out: dict[str, Any] = {}
    for q in queries:
        name, opts = (q, {}) if isinstance(q, str) else (q.get("name"), {k: v for k, v in q.items() if k != "name"})
        if name not in QUERIES:
            raise OpsError("query/unknown", f"Unknown query {name!r}.", suggestion=f"Names: {', '.join(QUERIES)}")
        if name in ("info", "text", "outline") and d is None:
            try:
                d = HwpxDocument.open(doc.data)
            except Exception as exc:  # noqa: BLE001
                raise _from_engine_error(exc) from exc
        if name == "info":
            sections = _section_parts(doc.data)
            out["info"] = {
                "handle": handle, "name": doc.name, "revision": doc.revision, "bytes": len(doc.data),
                "sections": len(sections), "paragraphs": len(list(d.paragraphs)),
                "tables": len(_tables(doc.data, max_cells=0)),
            }
        elif name == "text":
            limit = int(opts.get("maxChars", 20000))
            text = d.text.plain()
            out["text"] = {"text": text[:limit], "truncated": len(text) > limit, "chars": len(text)}
        elif name == "outline":
            kw = {"max_chars": int(opts.get("maxChars", 8000))}
            if opts.get("after"):
                kw["after"] = str(opts["after"])
            o = d.text.outline(**kw)
            items = [dict(x) for x in o]
            out["outline"] = {"items": items, "complete": bool(getattr(o, "complete", True)),
                              "next": getattr(o, "next_after", None) or getattr(o, "after", None)}
        elif name == "tables":
            out["tables"] = _tables(doc.data, max_cells=int(opts.get("maxCells", 2000)))
        elif name == "validate":
            out["validate"] = _validation_summary(doc.data)
    out["revision"] = doc.revision
    return out


# ------------------------------------------------------------------------------------ export


def export(handle: str, fmt: str = "hwpx") -> dict[str, Any]:
    doc = _doc(handle)
    if fmt == "hwpx":
        return {"format": "hwpx", "revision": doc.revision, "bytes": doc.data}
    from hwpx import HwpxDocument

    if fmt == "txt":
        return {"format": "txt", "revision": doc.revision, "text": HwpxDocument.open(doc.data).text.plain()}
    if fmt == "md":
        if not _has_automation():
            raise OpsError("capability/missing", "Markdown export needs python-hwpx-automation.",
                           suggestion='Create the engine with { features: ["markdown"] }.')
        from hwpx_automation.markdown import to_markdown

        return {"format": "md", "revision": doc.revision, "text": to_markdown(HwpxDocument.open(doc.data))}
    raise OpsError("export/unknown-format", f"Unknown export format {fmt!r}.", suggestion=f"Formats: {', '.join(EXPORT_FORMATS)}")


# ---------------------------------------------------------------------------------- dispatch

_HANDLERS: dict[str, Callable[[dict[str, Any], Any], dict[str, Any]]] = {
    "versions": lambda p, b: {"versions": versions(), "capabilities": capabilities()},
    "open": lambda p, b: open_document(b, str(p.get("name") or "문서.hwpx")),
    "create": lambda p, b: create_document(str(p.get("name") or "문서.hwpx"), p.get("markdown"), p.get("style")),
    "query": lambda p, b: query(p.get("handle"), p.get("queries")),
    "apply": lambda p, b: apply(p.get("handle"), p.get("batch")),
    "export": lambda p, b: export(p.get("handle"), str(p.get("format") or "hwpx")),
    "close": lambda p, b: close_document(p.get("handle")),
    "validateBatch": lambda p, b: {k: v for k, v in validate_batch(p.get("batch")).items() if k != "ops"},
}


def dispatch(kind: str, payload: Mapping[str, Any] | None = None, data: Any = None) -> dict[str, Any]:
    """The only entry point the JS host calls. Returns ``{ok, result}`` or ``{ok: False, error}``.

    ``result["bytes"]``, when present, is a Python ``bytes`` object that the host transfers out.
    """
    handler = _HANDLERS.get(kind)
    if handler is None:
        return {"ok": False, "error": OpsError("protocol/unknown-type", f"Unknown message type {kind!r}.").to_dict()}
    try:
        return {"ok": True, "result": handler(dict(payload or {}), data)}
    except OpsError as exc:
        return {"ok": False, "error": exc.to_dict()}
    except Exception as exc:  # noqa: BLE001
        return {"ok": False, "error": _from_engine_error(exc).to_dict()}


def dispatch_json(kind: str, payload_json: str | None = None, data: Any = None) -> tuple[str, bytes | None]:
    """JSON in, JSON out, for the JS host: ``(response_json, document_bytes_or_None)``."""
    import json

    try:
        payload = json.loads(payload_json) if payload_json else {}
    except ValueError as exc:
        return json.dumps({"ok": False, "error": {"code": "protocol/bad-json", "message": str(exc)}}), None
    r = dispatch(kind, payload, data)
    blob = None
    if r.get("ok") and isinstance(r["result"].get("bytes"), (bytes, bytearray)):
        blob = bytes(r["result"].pop("bytes"))
    return json.dumps(r, ensure_ascii=False), blob
