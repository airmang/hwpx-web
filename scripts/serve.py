"""Static server. Usage: python3 scripts/serve.py [port] [root]

Without root it serves the repo root (the compat PoC). With a root that holds a Cloudflare Pages
``_headers`` file (dist/playground), it applies those headers too, so CSP and CORS behave as deployed.
"""
import functools
import http.server
import pathlib
import sys
from fnmatch import fnmatch

ROOT = pathlib.Path(__file__).resolve().parent.parent
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
WEBROOT = (ROOT / sys.argv[2]).resolve() if len(sys.argv) > 2 else ROOT


def parse_headers(path: pathlib.Path) -> list[tuple[str, list[tuple[str, str]]]]:
    rules: list[tuple[str, list[tuple[str, str]]]] = []
    if not path.exists():
        return rules
    for raw in path.read_text(encoding="utf-8").splitlines():
        if not raw.strip() or raw.lstrip().startswith("#"):
            continue
        if not raw[0].isspace():
            rules.append((raw.strip(), []))
        elif rules and ":" in raw:
            k, v = raw.strip().split(":", 1)
            rules[-1][1].append((k.strip(), v.strip()))
    return rules


RULES = parse_headers(WEBROOT / "_headers")


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".wasm": "application/wasm",
        ".mjs": "text/javascript",
        ".js": "text/javascript",
        ".json": "application/json",
        ".whl": "application/zip",
    }

    def end_headers(self):
        url = self.path.split("?", 1)[0]
        seen = {}
        for pattern, headers in RULES:
            if fnmatch(url, pattern.replace(":splat", "*")):
                for k, v in headers:
                    seen[k] = v  # later rules win, as on Pages for the same header name
        for k, v in seen.items():
            self.send_header(k, v)
        super().end_headers()

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    handler = functools.partial(Handler, directory=str(WEBROOT))
    with http.server.ThreadingHTTPServer(("127.0.0.1", PORT), handler) as server:
        print(f"serving {WEBROOT} at http://127.0.0.1:{server.server_port}/", flush=True)
        server.serve_forever()
