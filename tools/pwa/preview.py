"""Loopback-only preview of the isolated, fully staged reader."""
import argparse
import os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit


BUILD = ".pwa-candidate" if os.environ.get("PWA_CANDIDATE") == "1" else ".pwa-preview"
ROOT = Path(__file__).resolve().parents[2] / "node_modules" / BUILD


class Preview(SimpleHTTPRequestHandler):
    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        ".js": "text/javascript",
        ".mjs": "text/javascript",
        ".onnx": "application/octet-stream",
        ".wasm": "application/wasm",
        ".webmanifest": "application/manifest+json",
        ".gz": "application/gzip",
    }

    def list_directory(self, path):
        self.send_error(404)

    def log_message(self, fmt, *args):
        pass

    def send_head(self):
        path = Path(self.translate_path(self.path))
        if path.is_dir() and urlsplit(self.path).path.endswith("/"):
            path = path / "index.html"
        compressed = path.with_name(path.name + ".gz")
        if not path.is_file() or not compressed.is_file():
            return super().send_head()
        accepted = self.headers.get("Accept-Encoding", "").lower().split(",")
        self.vary_encoding = True
        if not any(item.strip() == "gzip" for item in accepted):
            return super().send_head()
        self.send_response(200)
        self.send_header("Content-Type", self.guess_type(str(path)))
        self.send_header("Content-Encoding", "gzip")
        self.send_header("Content-Length", str(compressed.stat().st_size))
        self.end_headers()
        return compressed.open("rb")

    def end_headers(self):
        if getattr(self, "vary_encoding", False):
            self.send_header("Vary", "Accept-Encoding")
        if urlsplit(self.path).path.startswith("/app/"):
            self.send_header("Cache-Control", "private, no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Referrer-Policy", "no-referrer")
            self.send_header("Permissions-Policy", "camera=(self), microphone=(), geolocation=()")
            if not self.server.portable:
                self.send_header("Cross-Origin-Opener-Policy", "same-origin")
                self.send_header("Cross-Origin-Embedder-Policy", "require-corp")
                self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        super().end_headers()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=4173)
    parser.add_argument("--portable", action="store_true", help="test without isolation headers")
    args = parser.parse_args()
    if not (ROOT / "app/generated/offline/index.js").is_file():
        parser.error("Build the reader first with npm run build:pwa")
    handler = partial(Preview, directory=str(ROOT))
    with ThreadingHTTPServer(("127.0.0.1", args.port), handler) as server:
        server.portable = args.portable
        print(f"Open http://127.0.0.1:{server.server_port}/", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
