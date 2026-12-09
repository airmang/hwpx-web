"""Compare two probe outputs (CPython vs Pyodide). Exit 1 if any fingerprint differs.

Usage: python3 probe/compare.py <a.json> <b.json> [max_files_to_print]
Either file may be the raw probe output or run-browser.mjs's wrapper ({"result": ...}).
Timing fields (ms) are ignored. capabilities differs only by the Python version string, so it is reported, not failed.
"""
import collections
import json
import sys

IGNORED_SCENARIOS = {"capabilities"}


def load(path):
    d = json.load(open(path, encoding="utf-8"))
    return d["result"] if "corpus" not in d else d


def strip(o):
    if isinstance(o, dict):
        return {k: strip(v) for k, v in o.items() if k not in ("ms", "tb")}
    if isinstance(o, list):
        return [strip(x) for x in o]
    return o


def diffs(a, b, path=""):
    if type(a) is not type(b):
        yield path, a, b
    elif isinstance(a, dict):
        for k in sorted(set(a) | set(b)):
            if k not in a or k not in b:
                yield f"{path}.{k}", a.get(k, "<missing>"), b.get(k, "<missing>")
            else:
                yield from diffs(a[k], b[k], f"{path}.{k}")
    elif a != b:
        yield path, a, b


def main():
    A, B = load(sys.argv[1]), load(sys.argv[2])
    show = int(sys.argv[3]) if len(sys.argv) > 3 else 10
    print("A", A["env"])
    print("B", B["env"])
    failed = False
    sa, sb = strip(A["scenarios"]), strip(B["scenarios"])
    for k in sa:
        ds = list(diffs(sa[k], sb.get(k)))
        status = "SAME" if not ds else f"{len(ds)} diffs" + (" (ignored)" if k in IGNORED_SCENARIOS else "")
        print(f"scenario {k}: {status}")
        for p, x, y in ds[:8]:
            print("   ", p, "|", str(x)[:150], "|", str(y)[:150])
        failed |= bool(ds) and k not in IGNORED_SCENARIOS
    ca, cb = strip(A["corpus"]), strip(B["corpus"])
    byfield = collections.Counter()
    bad = []
    for n in ca:
        ds = list(diffs(ca[n], cb.get(n, {})))
        if ds:
            bad.append((n, ds))
            for p, *_ in ds:
                byfield[p.split(".")[1]] += 1
    print(f"corpus: {len(ca)} files, {len(ca) - len(bad)} identical, {len(bad)} differ; by field {dict(byfield)}")
    for n, ds in bad[:show]:
        print(" ", n)
        for p, x, y in ds[:5]:
            print("    ", p, "|", str(x)[:160], "|", str(y)[:160])
    failed |= bool(bad) or set(ca) != set(cb)
    print("RESULT:", "DIFFERENT" if failed else "IDENTICAL")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
