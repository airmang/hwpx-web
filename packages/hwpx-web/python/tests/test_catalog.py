"""The Canvas document catalog: kinds and guides come from the vendored hwpx-school, the bridge builds."""
from __future__ import annotations

import os
import sys
from pathlib import Path

import pytest

PKG = Path(__file__).resolve().parents[2]
pytest.importorskip("openpyxl")
pytest.importorskip("docx")
pytest.importorskip("PIL")


@pytest.fixture(scope="module")
def b(tmp_path_factory):
    os.environ["HWPX_WEB_SCHOOL"] = str(PKG / "school")
    os.environ["HWPX_WEB_OUT"] = str(tmp_path_factory.mktemp("out"))
    os.environ["HWPX_SCHOOL_HOME"] = str(tmp_path_factory.mktemp("home"))
    sys.path.insert(0, str(PKG / "python"))
    import hwpx_web_bridge

    return hwpx_web_bridge


ENGINES = ["form", "report", "exam", "worksheet", "assessment"]


def test_kinds_come_from_school(b):
    kinds = {k["종류"]: k for k in b.doc_kinds(ENGINES)}
    assert {"가정통신문", "가정통신문_회신서", "회의록", "계획서", "학습지", "시험지"} <= set(kinds)
    assert all(k["설명"] for k in kinds.values())
    assert "기안문" not in kinds  # text only, no file engine here
    for k in kinds:
        g = b.doc_guide(k)
        assert g["ok"] and len(g["guide"]) > 200, k
    assert b.doc_spec("가정통신문 회신서")["form"] == "가정통신문_회신서"


def test_make_form_with_school_info(b):
    md = "## 제목\n현장체험학습 안내\n## 인사말\n현장체험학습을 안내드립니다.\n## 본문\n1. 일시: 2026. 12. 18.(금)\n## 작성일\n2026. 12. 10."
    r = b.make_doc("가정통신문", md, "안내", {"학교명": "과천중학교"})
    assert r["ok"] and r["files"][0]["valid"], r
    from hwpx import HwpxDocument

    assert "과천중학교" in HwpxDocument.open(r["files"][0]["file"]).text.plain()


def test_make_report_worksheet_exam(b):
    r = b.make_doc("계획서", "# 2027 독서교육 운영 계획\n## Ⅰ. 목적\n- 독서 습관을 기른다.\n", "독서")
    assert r["ok"], r
    r = b.make_doc("학습지", "---\ntitle: 광합성\n---\n## 광합성이란\n광합성: 빛 에너지로 [[4]]을 만드는 과정\n", "광합성")
    assert r["ok"] and [f["name"] for f in r["files"]] == ["광합성.hwpx", "광합성.docx"], r
    exam = (PKG / "school/exam/samples/합성서식_6문항.md").read_text(encoding="utf-8").replace("(○)", "(월)")
    r = b.make_doc("시험지", exam, "시험")
    assert r["ok"] and len(r["files"]) == 2, r


def test_bad_manuscript_is_reported_not_raised(b):
    r = b.make_doc("시험지", "---\n양식: synthetic\n시행: 언젠가\n---\n## 1. [5점]\n문제", "시험")
    assert not r["ok"] and r["problems"]
