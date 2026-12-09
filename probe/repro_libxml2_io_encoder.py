"""Minimal repro of the libxml2 2.9.10 bug that breaks python-hwpx saves on Pyodide 0.26.4.

etree.tostring() with no encoding writes ASCII and turns non-ASCII characters into &#...; references.
On libxml2 2.9.10 this raises SerialisationError: IO_ENCODER when such a reference straddles the
~4 KB output buffer. libxml2 2.12+ (CPython lxml 5.2.1 wheel) and 2.15.3 (Pyodide 314.0.8) pass.
encoding="UTF-8" or "unicode" avoids it on every version.
"""
import lxml.etree as et


def ok(s, **kw):
    try:
        et.tostring(et.fromstring(s), **kw)
        return True
    except Exception:
        return False


print("libxml2", et.LIBXML_VERSION)
for ch in ["가", "①", "😀", "é"]:
    fails = [n for n in range(1, 6000) if not ok(f"<a>{'x' * n}{ch * 50}</a>")]
    print(repr(ch), "default(ASCII) failures:", len(fails), fails[:5])
print("UTF-8 always ok:", all(ok(f"<a>{'x' * n}{'가' * 50}</a>", encoding="UTF-8") for n in range(1, 6000)))
