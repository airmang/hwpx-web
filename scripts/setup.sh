#!/usr/bin/env bash
# Download everything pinned in versions.json into vendor/ (git-ignored):
#   vendor/pyodide-<v>/     full Pyodide release (from GitHub releases, self-hosted; no CDN)
#   vendor/wheels/          python-hwpx wheel from PyPI
#   vendor/corpus/          .hwp/.hwpx fixtures from python-hwpx at a pinned commit, + vendor/corpus.txt
#   vendor/venv-cpython/    CPython baseline with the same Python/lxml line as the Pyodide release (needs uv)
set -euo pipefail
cd "$(dirname "$0")/.."
v() { python3 -c "import json;print(json.load(open('versions.json'))['$1'])"; }
PYODIDE=$(v pyodide); HWPX=$(v python_hwpx); CPY=$(v cpython); LXML=$(v lxml)
REPO=$(v fixtures_repo); COMMIT=$(v fixtures_commit)
mkdir -p vendor/wheels

if [ ! -f "vendor/pyodide-$PYODIDE/pyodide.mjs" ]; then
  echo "== Pyodide $PYODIDE"
  tmp=$(mktemp -d)
  curl -fsSL -o "$tmp/p.tar.bz2" "https://github.com/pyodide/pyodide/releases/download/$PYODIDE/pyodide-$PYODIDE.tar.bz2"
  tar xjf "$tmp/p.tar.bz2" -C "$tmp"
  mv "$tmp/pyodide" "vendor/pyodide-$PYODIDE"; rm -rf "$tmp"
fi

echo "== python-hwpx $HWPX wheel"
python3 -m pip download -q --no-deps --only-binary :all: -d vendor/wheels "python-hwpx==$HWPX"

if [ ! -f vendor/corpus.txt ] || [ "$(cat vendor/corpus.commit 2>/dev/null)" != "$COMMIT" ]; then
  echo "== fixtures @ $COMMIT"
  tmp=$(mktemp -d)
  git -C "$tmp" init -q && git -C "$tmp" remote add origin "$REPO"
  git -C "$tmp" fetch -q --depth 1 origin "$COMMIT" && git -C "$tmp" checkout -q FETCH_HEAD
  rm -rf vendor/corpus && mkdir -p vendor/corpus
  (cd "$tmp" && find . \( -name '*.hwp' -o -name '*.hwpx' \) -not -path './.git/*' | sort) | while read -r f; do
    cp "$tmp/$f" "vendor/corpus/$(echo "${f#./}" | tr '/' '_')"
  done
  LC_ALL=C ls vendor/corpus > vendor/corpus.txt; echo "$COMMIT" > vendor/corpus.commit; rm -rf "$tmp"
  echo "   $(wc -l < vendor/corpus.txt) files"
fi

if [ ! -x vendor/venv-cpython/bin/python ]; then
  echo "== CPython $CPY + lxml $LXML baseline"
  uv venv -q -p "$CPY" vendor/venv-cpython
fi
uv pip install -q -p vendor/venv-cpython "vendor/wheels/python_hwpx-$HWPX-py3-none-any.whl" "lxml==$LXML"
echo "setup done"
