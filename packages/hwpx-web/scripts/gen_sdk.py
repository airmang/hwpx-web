# SPDX-License-Identifier: Apache-2.0
"""Generate the SDK's derived files from one source (python/hwpx_web_ops.py + the engine).

  src/sdk/ops_py.js         the Python runtime module, embedded (no extra fetch at boot)
  schema/ops-v1.schema.json JSON Schema for hwpx-web.ops/v1 batches
  src/sdk/schema.js         the same schema as an ES module (for opsSchema() / LLM tool definitions)
  types/ops-v1.d.ts         TypeScript types for batches

Run with the pinned python-hwpx installed: `npm run gen` (CI fails if the output differs, so an
engine bump that changes the edit-plan vocabulary shows up as a diff).
"""
from __future__ import annotations

import json
import sys
from importlib.metadata import version
from pathlib import Path

PKG = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PKG / "python"))
import hwpx_web_ops as ops  # noqa: E402

S = lambda d="": {"type": "string", **({"description": d} if d else {})}  # noqa: E731
I = lambda d="", lo=0, hi=None: {"type": "integer", "minimum": lo, **({"maximum": hi} if hi is not None else {}), **({"description": d} if d else {})}  # noqa: E731
SECTION = S('Section part, default "Contents/section0.xml".')
TABLE_INDEX = I("Table index within the section, counting every table in document order (nested ones too), as query('tables') reports.")

ITEM = {
    "paragraph_patch.patches": {
        "type": "object", "required": ["paragraph_index", "text"],
        "properties": {"section_path": SECTION, "paragraph_index": I("Zero-based paragraph index in the section."), "text": S()},
    },
    "fill_cells.cells": {
        "type": "object", "required": ["row", "col", "text"],
        "properties": {"section_path": SECTION, "table_index": TABLE_INDEX, "table_anchor": S("Text that identifies the table, instead of table_index."),
                       "row": I(), "col": I(), "text": S(), "max_lines": I("Shrink the font so the text fits in this many lines.", 1)},
    },
    "apply_table_ops.ops": {
        "type": "object", "required": ["op"],
        "description": "Table structure op, run by the engine (see python-hwpx table_patch.apply_table_ops).",
        "properties": {"op": {"enum": ["delete_column", "delete_row", "delete_table", "insert_row_by_clone", "insert_column_by_clone",
                                       "insert_block_by_clone", "split_table", "merge_table", "split_cell", "fill_cell"]},
                       "section_path": SECTION, "table_index": TABLE_INDEX},
    },
    "apply_body_ops.ops": {
        "type": "object", "required": ["op"],
        "description": "Body paragraph op, run by the engine (see python-hwpx body_patch.apply_body_ops).",
        "properties": {"op": {"enum": ["replace_text", "delete_paragraph", "insert_paragraph_by_clone", "set_paragraph_text",
                                       "reorder_paragraphs", "restyle_text"]}, "section_path": SECTION},
    },
}

ARG = {
    ("fill_cells", "fit_max_lines"): I("Shrink fonts so each cell fits in this many lines.", 1),
    ("fill_cells", "min_font_pt"): {"type": "number", "minimum": 1},
    ("recolor_runs_by_color", "from_hexes"): {"type": "array", "minItems": 1, "items": S("#RRGGBB")},
    ("recolor_runs_by_color", "to_color"): S("#RRGGBB"),
    ("strip_runs_by_color", "hex_colors"): {"type": "array", "minItems": 1, "items": S("#RRGGBB")},
    ("set_text", "changes"): {"type": "object", "minProperties": 1, "additionalProperties": {"type": "string"},
                              "description": "Outline id (from query('outline')) → new text."},
    ("find_replace", "find"): {"type": "string", "minLength": 1},
    ("find_replace", "replace"): S(),
    ("find_replace", "regex"): {"type": "boolean"},
    ("find_replace", "expect"): I("Refuse unless exactly this many matches.", 1),
    ("add_heading", "text"): S(),
    ("add_heading", "level"): I("", 1, 6),
    ("add_paragraph", "text"): S("One paragraph per line."),
    ("add_table", "rows"): I("", 1, ops._MAX_ROWS),
    ("add_table", "cols"): I("", 1, ops._MAX_COLS),
    ("add_table", "cells"): {"type": "array", "items": {"type": "array", "items": {"type": "string"}}, "description": "Row-major cell text."},
    ("add_table", "header_rows"): I("", 0),
    ("add_picture", "data_base64"): {"type": "string", "minLength": 1},
    ("add_picture", "format"): {"enum": list(ops._PICTURE_FORMATS)},
    ("add_picture", "width_mm"): {"type": "number", "minimum": 1, "maximum": 500},
    ("add_picture", "height_mm"): {"type": "number", "minimum": 1, "maximum": 500},
    ("add_picture", "align"): {"enum": ["left", "center", "right"]},
}

DOC = {
    "paragraph_patch": "Replace the text of body paragraphs by index (byte-preserving).",
    "fill_cells": "Fill table cells by (table_index, row, col), byte-preserving.",
    "apply_table_ops": "Table structure edits (insert/delete rows and columns, split/merge), then cell fills.",
    "apply_body_ops": "Body paragraph edits: replace_text, set_paragraph_text, insert by clone, delete, reorder, restyle.",
    "recolor_runs_by_color": "Recolor text runs of the given colors.",
    "strip_runs_by_color": "Delete text runs of the given colors (e.g. guide text).",
    "strip_trailing_table_captions": "Remove captions left after tables.",
    "set_text": "Set text by outline id (query('outline')), through the object model.",
    "find_replace": "Find and replace everywhere (tables, headers too), like Hancom's Replace All.",
    "add_heading": "Append a heading.",
    "add_paragraph": "Append paragraphs (one per line).",
    "add_table": "Append a table, optionally filled.",
    "add_picture": "Append a picture.",
    "add_page_break": "Start a new page.",
}


def op_schema(name: str, spec: dict[str, bool], kind: str) -> dict:
    props = {}
    for arg in spec:
        key = f"{name}.{arg}"
        if key in ITEM:
            props[arg] = {"type": "array", "minItems": 1, "items": {**ITEM[key], "additionalProperties": True}}
        else:
            props[arg] = ARG[(name, arg)]
    args = {"type": "object", "additionalProperties": False, "properties": props}
    req = [k for k, r in spec.items() if r]
    if req:
        args["required"] = req
    s = {"type": "object", "additionalProperties": False, "required": ["op"] + (["args"] if req else []),
         "description": f"[{kind}] {DOC[name]}", "properties": {"op": {"const": name}, "args": args}}
    return s


def schema() -> dict:
    from hwpx.plan import edit_plan_json_schema

    edit = {n: op_schema(n, s, "edit") for n, s in sorted(ops.EDIT_OPS.items())}
    write = {n: op_schema(n, s, "write") for n, s in sorted(ops.WRITE_OPS.items())}
    engine_ops = edit_plan_json_schema()["properties"]["steps"]["items"]["properties"]["op"]["enum"]
    return {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$id": "https://cdn.jsdelivr.net/npm/hwpx-web/schema/ops-v1.schema.json",
        "title": ops.SCHEMA_VERSION,
        "description": "A batch of document ops, applied all or nothing. Edit ops (byte-preserving, for existing files) and write ops (object model, for building) cannot be mixed in one batch.",
        "type": "object",
        "additionalProperties": False,
        "required": ["schemaVersion", "ops"],
        "properties": {
            "schemaVersion": {"const": ops.SCHEMA_VERSION},
            "ops": {"type": "array", "minItems": 1, "items": {"$ref": "#/$defs/op"}},
            "partial": {"const": False},
            "verify": {"type": "object", "additionalProperties": False, "properties": {"validate": {"type": "boolean", "default": True}}},
            "dryRun": {"type": "boolean", "default": False},
        },
        "$defs": {
            "op": {"oneOf": [{"$ref": f"#/$defs/{n}"} for n in [*edit, *write]]},
            **edit,
            **write,
        },
        "x-hwpx-web": {
            "editOps": sorted(edit),
            "writeOps": sorted(write),
            "engine": {"python-hwpx": version("python-hwpx"), "editPlanOps": sorted(engine_ops)},
        },
    }


def ts_type(s: dict, indent: str = "") -> str:
    if "const" in s:
        return json.dumps(s["const"], ensure_ascii=False)
    if "enum" in s:
        return " | ".join(json.dumps(v) for v in s["enum"])
    t = s.get("type")
    if t == "string":
        return "string"
    if t in ("integer", "number"):
        return "number"
    if t == "boolean":
        return "boolean"
    if t == "array":
        return f"Array<{ts_type(s['items'], indent)}>"
    if t == "object":
        if "properties" not in s:
            return "Record<string, string>" if s.get("additionalProperties") == {"type": "string"} else "Record<string, unknown>"
        req = set(s.get("required", []))
        lines = []
        for k, v in s["properties"].items():
            doc = f"{indent}  /** {v['description']} */\n" if v.get("description") else ""
            lines.append(f"{doc}{indent}  {k}{'' if k in req else '?'}: {ts_type(v, indent + '  ')};")
        if s.get("additionalProperties") is True:
            lines.append(f"{indent}  [key: string]: unknown;")
        return "{\n" + "\n".join(lines) + f"\n{indent}}}"
    raise ValueError(s)


def typescript(sc: dict) -> str:
    names = sc["x-hwpx-web"]["editOps"] + sc["x-hwpx-web"]["writeOps"]
    pascal = lambda n: "".join(p.title() for p in n.split("_")) + "Op"  # noqa: E731
    out = ["// Generated by scripts/gen_sdk.py from the hwpx-web.ops/v1 schema. Do not edit.", ""]
    for n in names:
        d = sc["$defs"][n]
        out.append(f"/** {d['description']} */")
        out.append(f"export interface {pascal(n)} {ts_type(d)}")
        out.append("")
    edit = " | ".join(pascal(n) for n in sc["x-hwpx-web"]["editOps"])
    write = " | ".join(pascal(n) for n in sc["x-hwpx-web"]["writeOps"])
    out += [
        f"export type EditOp = {edit};",
        f"export type WriteOp = {write};",
        "export type Op = EditOp | WriteOp;",
        "",
        "/** One all-or-nothing batch. Edit ops and write ops cannot be mixed. */",
        "export interface OpsBatch<T extends Op = Op> {",
        f'  schemaVersion: "{ops.SCHEMA_VERSION}";',
        "  ops: T[];",
        "  partial?: false;",
        "  verify?: { validate?: boolean };",
        "  dryRun?: boolean;",
        "}",
        "",
    ]
    return "\n".join(out)


def main() -> None:
    sc = schema()
    text = json.dumps(sc, ensure_ascii=False, indent=2) + "\n"
    (PKG / "schema" / "ops-v1.schema.json").write_text(text, encoding="utf-8")
    (PKG / "src" / "sdk" / "schema.js").write_text(
        "// Generated by scripts/gen_sdk.py. Do not edit.\n"
        f"export const OPS_SCHEMA = {json.dumps(sc, ensure_ascii=False)};\n", encoding="utf-8")
    (PKG / "types" / "ops-v1.d.ts").write_text(typescript(sc), encoding="utf-8")
    src = (PKG / "python" / "hwpx_web_ops.py").read_text(encoding="utf-8")
    (PKG / "src" / "sdk" / "ops_py.js").write_text(
        "// Generated by scripts/gen_sdk.py from python/hwpx_web_ops.py. Do not edit.\n"
        f"export const OPS_PY = {json.dumps(src, ensure_ascii=False)};\n", encoding="utf-8")
    print(f"ops/v1: {len(sc['x-hwpx-web']['editOps'])} edit + {len(sc['x-hwpx-web']['writeOps'])} write ops; engine python-hwpx {sc['x-hwpx-web']['engine']['python-hwpx']}")


if __name__ == "__main__":
    main()
