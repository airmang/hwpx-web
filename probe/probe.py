"""Deterministic fingerprint probe for python-hwpx; runs identically under CPython and Pyodide.

Usage (CPython): python probe.py <corpus_dir> <out.json>
In Pyodide the worker imports this module and calls run_all(corpus_dir).
"""
from __future__ import annotations

import datetime as _dt
import hashlib
import io
import json
import os
import struct
import sys
import time
import traceback
import zipfile
import zlib

NOW = _dt.datetime(2026, 1, 1, 9, 0, 0)


def sha(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()[:16]


def sjson(o) -> str:
    return sha(json.dumps(o, ensure_ascii=False, sort_keys=True, default=str).encode())


def zip_fp(data: bytes) -> dict:
    """Content-level fingerprint of a zip: entry names + per-entry content hashes; images separately."""
    if data[:4] != b"PK\x03\x04":
        return {"kind": "non-zip", "sha": sha(data), "size": len(data)}
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        entries = [(i.filename, sha(z.read(i.filename)), i.compress_type) for i in z.infolist()]
    images = {n: h for n, h, _ in entries if n.startswith("BinData/")}
    return {"kind": "zip", "entries": sjson(entries), "n": len(entries), "images": images}


def err(e: BaseException) -> dict:
    return {"exc": type(e).__name__, "code": getattr(e, "code", None), "msg": str(e)[:200]}


def step(out: dict, key: str, fn):
    try:
        out[key] = fn()
    except Exception as e:  # noqa: BLE001
        out[key] = err(e)


def fingerprint(name: str, data: bytes) -> dict:
    from hwpx import HwpxDocument

    out: dict = {"size": len(data)}
    t0 = time.perf_counter()
    try:
        doc = HwpxDocument.open(data, seed=1, now=NOW)
    except Exception as e:  # noqa: BLE001
        out["open"] = err(e)
        out["ms"] = round((time.perf_counter() - t0) * 1000, 1)
        return out
    out["open"] = "ok"
    step(out, "text", lambda: (lambda t: {"len": len(t), "sha": sha(t.encode())})(doc.text.plain()))
    step(out, "paragraphs", lambda: len(doc.paragraphs))
    step(out, "tables", lambda: sjson(doc.tables.map()))
    step(out, "images", lambda: sorted((b.href, b.format, b.size) for b in doc.media.images))
    step(out, "validate", lambda: (lambda r: {"ok": r.ok, "issues": sjson([str(i) for i in r.issues])})(doc.validate()))
    if data[:4] != b"PK\x03\x04":
        step(out, "conversion", lambda: sjson(repr(doc.conversion_report)))

    def resave():
        b = doc.to_bytes()
        fp = zip_fp(b)
        fp["bytes"] = sha(b)
        d2 = HwpxDocument.open(b)
        fp["reopen_text_same"] = d2.text.plain() == doc.text.plain()
        return fp

    step(out, "resave", resave)
    if data[:4] == b"PK\x03\x04":
        step(out, "patch_identical", lambda: HwpxDocument.open(data).to_bytes(mode="patch") == data)
    out["ms"] = round((time.perf_counter() - t0) * 1000, 1)
    return out


def tiny_png(w=8, h=8) -> bytes:
    raw = b"".join(b"\x00" + b"".join(bytes((x * 30 % 256, y * 30 % 256, 128)) for x in range(w)) for y in range(h))
    def chunk(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b"")


def scenarios(corpus: str) -> dict:
    from hwpx import HwpxDocument

    res: dict = {}

    def create():
        doc = HwpxDocument.new(seed=7, now=NOW)
        doc.add_heading("2026 운영계획", level=1)
        p = doc.add_paragraph("추진 배경", style="개요 2")
        t = doc.add_paragraph("가운데 제목")
        t.alignment = "CENTER"
        t.runs[-1].size = 16
        tb = doc.add_table(3, 3)
        tb.cell(0, 0).text = "기간"
        tb.cell(0, 1).text = "3월 ~ 7월"
        tb.merge_cells(1, 0, 2, 1)
        png = tiny_png()
        doc.add_picture(png, "png", width_mm=20, height_mm=20)
        buf = io.BytesIO()
        rep = doc.save(buf)
        b = buf.getvalue()
        d2 = HwpxDocument.open(b)
        fp = zip_fp(b)
        return {
            "bytes": sha(b), "zip": fp, "png": sha(png),
            "img_roundtrip": list(fp["images"].values()) == [sha(png)],
            "text": d2.text.plain(), "tables": sjson(d2.tables.map()),
            "report": type(rep).__name__,
            "cells": [(pl.row, pl.col, pl.paragraph.text) for pl in d2.text.iter_paragraphs(where={"cell"})],
        }

    def form_fill():
        src = open(os.path.join(corpus, "tests_fixtures_exam_A_form.hwpx"), "rb").read()
        doc = HwpxDocument.open(src, seed=7, now=NOW)
        tbl = doc.tables.with_nested[0]
        tbl.cell(0, 0).text = "홍길동"
        b = doc.to_bytes(mode="patch", fallback="error")
        z0 = zipfile.ZipFile(io.BytesIO(src)); z1 = zipfile.ZipFile(io.BytesIO(b))
        changed = sorted(n for n in z0.namelist() if z0.read(n) != z1.read(n))
        return {"bytes": sha(b), "changed_parts": changed, "cell": HwpxDocument.open(b).tables.with_nested[0].cell(0, 0).text}

    def hwp_read_and_write():
        out = {}
        for n in sorted(os.listdir(corpus)):
            if n.endswith(".hwp"):
                d = HwpxDocument.open(open(os.path.join(corpus, n), "rb").read(), seed=1, now=NOW)
                h = {}
                step(h, "to_hwpx", lambda: zip_fp(d.to_bytes())["entries"])
                step(h, "to_hwp", lambda: (lambda b: {"sha": sha(b), "reopen_len": len(HwpxDocument.open(b).text.plain())})(d.to_bytes(format="hwp")))
                out[n] = h
        return out

    def page_estimate():
        from hwpx.experimental import estimate_pages
        out = {}
        for n in ["examples_FormattingShowcase.hwpx", "tests_fixtures_exam_A_form.hwpx", "tests_fixtures_hwpxlib_corpus_reader_writer__MultiColumn.hwpx"]:
            e = estimate_pages(open(os.path.join(corpus, n), "rb").read())
            out[n] = {"pages": e.pages, "unsupported": list(e.unsupported), "lines": sjson(repr(e.lines))}
        return out

    def edit_plan():
        from hwpx.experimental import describe_capabilities
        return sjson(describe_capabilities())

    for k, fn in [("create_save_reopen", create), ("form_fill_patch", form_fill), ("hwp_read_write", hwp_read_and_write),
                  ("estimate_pages", page_estimate), ("capabilities", edit_plan)]:
        t0 = time.perf_counter()
        try:
            res[k] = {"result": fn()}
        except Exception as e:  # noqa: BLE001
            res[k] = {"result": err(e), "tb": traceback.format_exc()[-800:]}
        res[k]["ms"] = round((time.perf_counter() - t0) * 1000, 1)
    return res


def run_all(corpus: str, limit: int | None = None) -> dict:
    import hwpx
    import lxml.etree as et
    t0 = time.perf_counter()
    files = sorted(os.listdir(corpus))[:limit]
    fps = {n: fingerprint(n, open(os.path.join(corpus, n), "rb").read()) for n in files}
    corpus_ms = round((time.perf_counter() - t0) * 1000)
    return {
        "env": {"python": sys.version.split()[0], "platform": sys.platform, "hwpx": hwpx.__version__,
                "lxml": et.__version__, "libxml2": et.LIBXML_VERSION},
        "scenarios": scenarios(corpus),
        "corpus_ms": corpus_ms,
        "corpus": fps,
    }


if __name__ == "__main__":
    lim = int(sys.argv[3]) if len(sys.argv) > 3 else None
    r = run_all(sys.argv[1], lim)
    json.dump(r, open(sys.argv[2], "w"), ensure_ascii=False, indent=1, default=str)
    print(r["env"], "corpus_ms", r["corpus_ms"], {k: v["ms"] for k, v in r["scenarios"].items()})
