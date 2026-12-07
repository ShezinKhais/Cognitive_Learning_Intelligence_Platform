"""Serve the showcase site locally, with byte ranges so the demo film can seek.

Python's http.server ignores Range requests, so a browser can play a video
from the start but cannot jump ahead. Netlify supports ranges; this matches it.

    python backend/scripts/serve_showcase.py            # http://localhost:8090
    python backend/scripts/serve_showcase.py 8095
"""

import http.server
import os
import pathlib
import re
import sys

SITE = pathlib.Path(__file__).resolve().parents[2] / "showcase"


def _site_headers():
    lines = (SITE / "_headers").read_text(encoding="utf-8").splitlines()
    out, inside = [], False
    for line in lines:
        if not line.strip() or line.startswith("#"):
            continue
        if not line.startswith(" "):
            inside = line.strip() == "/*"
        elif inside:
            name, _, value = line.strip().partition(":")
            out.append((name.strip(), value.strip()))
    return out


SITE_HEADERS = _site_headers()
RANGE = re.compile(r"bytes=(\d*)-(\d*)$")


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(SITE), **kwargs)

    def end_headers(self):
        self.send_header("Accept-Ranges", "bytes")
        # The site-wide headers from _headers, so local testing meets the same CSP.
        for name, value in SITE_HEADERS:
            self.send_header(name, value)
        super().end_headers()

    def send_head(self):
        match = RANGE.match(self.headers.get("Range", "").strip())
        path = self.translate_path(self.path)
        if not match or not os.path.isfile(path):
            return super().send_head()
        size = os.path.getsize(path)
        first, last = match.groups()
        if first:
            start, end = int(first), int(last) if last else size - 1
        else:  # "bytes=-N": the last N bytes
            start, end = max(size - int(last or 0), 0), size - 1
        end = min(end, size - 1)
        if start > end or start >= size:
            self.send_response(416)
            self.send_header("Content-Range", f"bytes */{size}")
            self.end_headers()
            return None
        f = open(path, "rb")
        f.seek(start)
        self._remaining = end - start + 1
        self.send_response(206)
        self.send_header("Content-Type", self.guess_type(path))
        self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        self.send_header("Content-Length", str(self._remaining))
        self.end_headers()
        return f

    def copyfile(self, source, outputfile):
        remaining = getattr(self, "_remaining", None)
        if remaining is None:
            return super().copyfile(source, outputfile)
        try:
            while remaining > 0:
                chunk = source.read(min(64 * 1024, remaining))
                if not chunk:
                    break
                outputfile.write(chunk)
                remaining -= len(chunk)
        except (BrokenPipeError, ConnectionResetError):
            pass  # the browser seeks again and drops the old request
        finally:
            self._remaining = None


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8090
    print(f"Serving {SITE} on http://localhost:{port}")
    http.server.ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()
