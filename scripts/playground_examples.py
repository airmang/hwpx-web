"""Extract the runnable ("Standalone example") Python blocks from python-hwpx's manuals for the Playground.

Usage: python3 scripts/playground_examples.py <python-hwpx checkout at the pinned tag> <out.json>

Only blocks the manuals mark with ``<!-- standalone-python-example -->`` are taken: python-hwpx's own
test suite runs exactly those with the core wheel alone, so each one runs as is in the Playground.
"""
import json
import re
import subprocess
import sys
from pathlib import Path

SOURCES = ["README.md", "docs/quickstart.md", "docs/examples.md", "docs/golden-api.md", "docs/usage.md"]
BLOCK = re.compile(r"<!-- standalone-python-example -->\s*```python\n(.*?)```", re.S)
HEADING = re.compile(r"^(#+) (.*)$", re.M)


def slug(text: str) -> str:
    return re.sub(r"[^\w가-힣-]+", "-", text.strip().lower()).strip("-")


def main(repo: Path, out: Path) -> None:
    commit = subprocess.check_output(["git", "-C", str(repo), "rev-parse", "HEAD"], text=True).strip()
    tag = subprocess.run(["git", "-C", str(repo), "describe", "--tags", "--exact-match"], text=True,
                         capture_output=True).stdout.strip() or commit[:12]
    items = []
    for src in SOURCES:
        text = (repo / src).read_text(encoding="utf-8")
        for m in BLOCK.finditer(text):
            heads = HEADING.findall(text[: m.start()])
            title = heads[-1][1].strip() if heads else src
            title = re.sub(r"`([^`]*)`", r"\1", title)
            n = sum(1 for it in items if it["source"] == src and it["title"] == title)
            items.append({
                "id": f"{Path(src).stem}-{len(items) + 1}",
                "source": src,
                "title": title + (f" ({n + 1})" if n else ""),
                "url": f"https://github.com/airmang/python-hwpx/blob/{tag}/{src}#{slug(title)}",
                "code": m.group(1).rstrip() + "\n",
            })
    out.write_text(json.dumps({"python_hwpx": tag, "commit": commit, "examples": items}, ensure_ascii=False,
                              indent=1) + "\n", encoding="utf-8")
    print(f"{len(items)} examples from {tag} ({commit[:12]}) -> {out}")


if __name__ == "__main__":
    main(Path(sys.argv[1]), Path(sys.argv[2]))
