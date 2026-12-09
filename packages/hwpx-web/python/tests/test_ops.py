# SPDX-License-Identifier: Apache-2.0
"""CPython tests for the ops/v1 runtime. The same module runs in Pyodide (see test/sdk.node.test.mjs)."""
from __future__ import annotations

import base64
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import hwpx_web_ops as ops  # noqa: E402

V = ops.SCHEMA_VERSION
PNG_1x1 = base64.b64encode(bytes.fromhex(
    "89504e470d0a1a0a0000000d4948445200000001000000010806000000"
    "1f15c4890000000d49444154789c6360000002000001e221bc330000000049454e44ae426082")).decode()


def call(kind, payload=None, data=None):
    r = ops.dispatch(kind, payload, data)
    if not r["ok"]:
        raise AssertionError(r["error"])
    return r["result"]


def fail(kind, payload=None, data=None):
    r = ops.dispatch(kind, payload, data)
    assert not r["ok"], r
    return r["error"]


def new_doc_with_table():
    h = call("create")["handle"]
    call("apply", {"handle": h, "batch": {"schemaVersion": V, "ops": [
        {"op": "add_heading", "args": {"text": "가정통신문", "level": 1}},
        {"op": "add_paragraph", "args": {"text": "2025학년도 행사 안내"}},
        {"op": "add_table", "args": {"rows": 2, "cols": 2, "cells": [["이름", ""], ["반", "3"]], "header_rows": 1}},
    ]}})
    return h


def test_edit_vocabulary_matches_engine():
    from hwpx.plan import PLAN_OPS

    assert set(ops.EDIT_OPS) == set(PLAN_OPS)
    for name, spec in ops.EDIT_OPS.items():
        assert {k for k, req in spec.items() if req} == set(PLAN_OPS[name].required), name
        assert set(spec) == set(PLAN_OPS[name].allowed), name


def test_versions_and_no_exec():
    r = call("versions")
    assert r["versions"]["schemaVersion"] == V
    assert r["capabilities"]["exec"] is False
    assert "exec" not in ops._HANDLERS and "runPython" not in Path(ops.__file__).read_text()


def test_write_then_edit_roundtrip():
    h = new_doc_with_table()
    q = call("query", {"handle": h, "queries": ["info", "text", "tables", "outline", "validate"]})
    assert q["revision"] == 1 and q["validate"]["ok"]
    assert "가정통신문" in q["text"]["text"]
    t = q["tables"][0]
    assert (t["section_path"], t["table_index"], t["rows"], t["cols"]) == ("Contents/section0.xml", 0, 2, 2)
    assert {(c["row"], c["col"]): c["text"] for c in t["cells"]}[(1, 1)] == "3"

    r = call("apply", {"handle": h, "batch": {"schemaVersion": V, "ops": [
        {"op": "fill_cells", "args": {"cells": [{"table_index": 0, "row": 0, "col": 1, "text": "홍길동"}]}},
        {"op": "apply_body_ops", "args": {"ops": [{"op": "replace_text", "find": "2025학년도", "replace": "2026학년도", "count": 1}]}},
    ]}})
    assert r["kind"] == "edit" and r["changed"] and r["revision"] == 2 and r["validation"]["ok"]
    assert "/tmp" not in str(r["report"]) and "hwpx-web-" not in str(r["report"])
    q = call("query", {"handle": h, "queries": ["text", "tables"]})
    assert "2026학년도" in q["text"]["text"]
    assert {(c["row"], c["col"]): c["text"] for c in q["tables"][0]["cells"]}[(0, 1)] == "홍길동"

    out = call("export", {"handle": h, "format": "hwpx"})
    h2 = call("open", {"name": "x.hwpx"}, out["bytes"])["handle"]
    assert "홍길동" in call("query", {"handle": h2, "queries": "text"})["text"]["text"]


def test_all_or_nothing_on_refusal():
    h = new_doc_with_table()
    before = call("export", {"handle": h})["bytes"]
    err = fail("apply", {"handle": h, "batch": {"schemaVersion": V, "ops": [
        {"op": "fill_cells", "args": {"cells": [{"table_index": 0, "row": 0, "col": 1, "text": "ok"}]}},
        {"op": "fill_cells", "args": {"cells": [{"table_index": 7, "row": 0, "col": 0, "text": "nope"}]}},
    ]}})
    assert err["code"] == "ops/refused" and err["context"]["opIndex"] == 1
    assert call("export", {"handle": h})["bytes"] == before
    assert call("query", {"handle": h, "queries": "info"})["revision"] == 1


def test_write_refusal_keeps_document():
    h = new_doc_with_table()
    before = call("export", {"handle": h})["bytes"]
    err = fail("apply", {"handle": h, "batch": {"schemaVersion": V, "ops": [
        {"op": "add_paragraph", "args": {"text": "추가"}},
        {"op": "find_replace", "args": {"find": "없는 말", "replace": "x"}},
    ]}})
    assert err["code"] == "ops/refused" and err["context"]["opIndex"] == 1
    assert call("export", {"handle": h})["bytes"] == before


def test_set_text_by_outline_id():
    h = new_doc_with_table()
    items = call("query", {"handle": h, "queries": "outline"})["outline"]["items"]
    pid = next(i["id"] for i in items if "행사" in i["text"])
    call("apply", {"handle": h, "batch": {"schemaVersion": V, "ops": [{"op": "set_text", "args": {"changes": {pid: "새 안내"}}}]}})
    assert "새 안내" in call("query", {"handle": h, "queries": "text"})["text"]["text"]
    err = fail("apply", {"handle": h, "batch": {"schemaVersion": V, "ops": [{"op": "set_text", "args": {"changes": {"s9p9": "x"}}}]}})
    assert err["code"] == "ops/refused"


def test_dry_run_does_not_commit():
    h = new_doc_with_table()
    before = call("export", {"handle": h})["bytes"]
    r = call("apply", {"handle": h, "batch": {"schemaVersion": V, "dryRun": True, "ops": [
        {"op": "fill_cells", "args": {"cells": [{"table_index": 0, "row": 0, "col": 1, "text": "미리"}]}}]}})
    assert r["dryRun"] and r["changed"] and r["revision"] == 1
    assert call("export", {"handle": h})["bytes"] == before


def test_picture_and_page_break():
    h = call("create")["handle"]
    r = call("apply", {"handle": h, "batch": {"schemaVersion": V, "ops": [
        {"op": "add_paragraph", "args": {"text": "1쪽"}},
        {"op": "add_page_break"},
        {"op": "add_paragraph", "args": {"text": "2쪽"}},
        {"op": "add_picture", "args": {"data_base64": PNG_1x1, "format": "png", "width_mm": 20}},
    ]}})
    assert r["validation"]["ok"]


@pytest.mark.parametrize("batch,code", [
    ({"ops": [{"op": "add_paragraph", "args": {"text": "x"}}]}, "ops/schema"),
    ({"schemaVersion": V, "ops": []}, "ops/schema"),
    ({"schemaVersion": V, "ops": [{"op": "exec", "args": {}}]}, "ops/unknown-op"),
    ({"schemaVersion": V, "ops": [{"op": "add_paragraph", "args": {"text": "x", "code": "1"}}]}, "ops/schema"),
    ({"schemaVersion": V, "ops": [{"op": "fill_cells", "args": {}}]}, "ops/schema"),
    ({"schemaVersion": V, "partial": True, "ops": [{"op": "add_paragraph", "args": {"text": "x"}}]}, "ops/partial-unsupported"),
    ({"schemaVersion": V, "ops": [{"op": "add_paragraph", "args": {"text": "x"}},
                                  {"op": "strip_trailing_table_captions"}]}, "ops/mixed-kinds"),
    ({"schemaVersion": V, "ops": [{"op": "add_table", "args": {"rows": 0, "cols": 2}}]}, "ops/schema"),
    ({"schemaVersion": V, "ops": [{"op": "add_heading", "args": {"text": "x", "level": True}}]}, "ops/schema"),
])
def test_batch_rejections(batch, code):
    h = call("create")["handle"]
    assert fail("apply", {"handle": h, "batch": batch})["code"] == code


def test_handles_and_formats():
    assert fail("query", {"handle": "nope", "queries": "info"})["code"] == "doc/unknown-handle"
    assert fail("open", {}, b"not a document")["code"] == "doc/open-failed"
    assert fail("nope")["code"] == "protocol/unknown-type"
    h = call("create")["handle"]
    assert fail("export", {"handle": h, "format": "pdf"})["code"] == "export/unknown-format"
    assert fail("query", {"handle": h, "queries": ["nope"]})["code"] == "query/unknown"
    call("close", {"handle": h})
    assert fail("export", {"handle": h})["code"] == "doc/unknown-handle"


CORPUS = Path(__file__).resolve().parents[4] / "vendor" / "corpus"


@pytest.mark.skipif(not CORPUS.is_dir(), reason="run scripts/setup.sh for the fixture corpus")
def test_real_file_fill_matches_tables_query():
    data = (CORPUS / "examples_FormattingShowcase.hwpx").read_bytes()
    h = call("open", {"name": "showcase.hwpx"}, data)["handle"]
    t = call("query", {"handle": h, "queries": "tables"})["tables"][0]
    cell = next(c for c in t["cells"] if c["text"])
    call("apply", {"handle": h, "batch": {"schemaVersion": V, "ops": [{"op": "fill_cells", "args": {"cells": [
        {"section_path": t["section_path"], "table_index": t["table_index"], "row": cell["row"], "col": cell["col"], "text": "바뀜"}]}}]}})
    t2 = call("query", {"handle": h, "queries": "tables"})["tables"][0]
    assert next(c for c in t2["cells"] if (c["row"], c["col"]) == (cell["row"], cell["col"]))["text"] == "바뀜"
