"""Bump the engine pins to the newest python-hwpx, python-hwpx-automation and hwpx-school.

usage: python scripts/update_deps.py            (edits files in place, prints what changed)

Writes changed=true|false and title=... to $GITHUB_OUTPUT when run in Actions. The workflow then
regenerates derived files, runs every test, and merges only when all pass.

- PyPI: the latest release of each package. automation is bumped only when its python-hwpx
  requirement accepts the python-hwpx we pin (the pair is always bumped together).
- hwpx-school: the head of main, vendored with packages/hwpx-web/scripts/vendor_school.py.
"""
from __future__ import annotations

import json
import os
import re
import subprocess
import sys
import tempfile
import urllib.request
from pathlib import Path

from packaging.specifiers import SpecifierSet
from packaging.version import Version

ROOT = Path(__file__).resolve().parents[1]
PKG = ROOT / "packages" / "hwpx-web"
VERSIONS_JSON = ROOT / "versions.json"
VERSIONS_JS = PKG / "src" / "versions.js"
MANIFEST = PKG / "src" / "school-manifest.js"


def get_json(url: str) -> dict:
    req = urllib.request.Request(url, headers={"User-Agent": "hwpx-web-update", "Accept": "application/json"})
    tok = os.environ.get("GITHUB_TOKEN")
    if tok and "api.github.com" in url:
        req.add_header("Authorization", f"Bearer {tok}")
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r)


def latest(name: str) -> str:
    return get_json(f"https://pypi.org/pypi/{name}/json")["info"]["version"]


def hwpx_requirement(automation: str) -> SpecifierSet:
    info = get_json(f"https://pypi.org/pypi/python-hwpx-automation/{automation}/json")["info"]
    for req in info.get("requires_dist") or []:
        m = re.match(r"^python-hwpx\s*\(?([^;)]*)\)?\s*(;.*)?$", req.strip())
        if m and not (m.group(2) and "extra" in m.group(2)):
            return SpecifierSet(m.group(1).strip())
    return SpecifierSet()


def main() -> int:
    vj = json.loads(VERSIONS_JSON.read_text(encoding="utf-8"))
    js = VERSIONS_JS.read_text(encoding="utf-8")
    pin = lambda name: re.search(rf'name: "{name}", version: "([^"]+)"', js).group(1)  # noqa: E731
    cur_h, cur_a = pin("python-hwpx"), pin("python-hwpx-automation")
    cur_s = re.search(r'SCHOOL_COMMIT = "([0-9a-f]{40})"', MANIFEST.read_text(encoding="utf-8")).group(1)

    new_h, new_a = latest("python-hwpx"), latest("python-hwpx-automation")
    if Version(new_h) < Version(cur_h):
        new_h = cur_h
    if Version(new_a) < Version(cur_a):
        new_a = cur_a
    if new_h not in hwpx_requirement(new_a):
        print(f"python-hwpx-automation {new_a} does not accept python-hwpx {new_h}; keeping automation {cur_a}")
        new_a = cur_a
    if new_h not in hwpx_requirement(new_a):
        print(f"python-hwpx-automation {new_a} does not accept python-hwpx {new_h}; keeping python-hwpx {cur_h}")
        new_h = cur_h
    new_s = get_json("https://api.github.com/repos/airmang/hwpx-school/commits/main")["sha"]

    changes = []
    if new_h != cur_h:
        changes.append(f"python-hwpx {cur_h} → {new_h}")
        js = js.replace(f'name: "python-hwpx", version: "{cur_h}"', f'name: "python-hwpx", version: "{new_h}"')
        vj["python_hwpx"] = new_h
    if new_a != cur_a:
        changes.append(f"python-hwpx-automation {cur_a} → {new_a}")
        js = js.replace(f'name: "python-hwpx-automation", version: "{cur_a}"', f'name: "python-hwpx-automation", version: "{new_a}"')
        vj["python_hwpx_automation"] = new_a
    if changes:
        VERSIONS_JS.write_text(js, encoding="utf-8")
        VERSIONS_JSON.write_text(json.dumps(vj, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    if new_s != cur_s:
        changes.append(f"hwpx-school {cur_s[:7]} → {new_s[:7]}")
        with tempfile.TemporaryDirectory() as tmp:
            src = Path(tmp) / "hwpx-school"
            subprocess.run(["git", "clone", "-q", "--filter=blob:none", "https://github.com/airmang/hwpx-school.git", str(src)], check=True)
            subprocess.run(["git", "-C", str(src), "checkout", "-q", new_s], check=True)
            subprocess.run([sys.executable, str(PKG / "scripts" / "vendor_school.py"), str(src), new_s], check=True)

    title = "Update engines: " + ", ".join(changes) if changes else ""
    print(title or "Everything is up to date.")
    out = os.environ.get("GITHUB_OUTPUT")
    if out:
        with open(out, "a", encoding="utf-8") as f:
            f.write(f"changed={'true' if changes else 'false'}\n")
            f.write(f"title={title}\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
