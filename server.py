#!/usr/bin/env python3
"""kcal — a tiny local calorie journal.

Serves the web app from ./static and persists everything to ./data/kcal.json.
No dependencies beyond the Python standard library.

    python3 server.py            # opens http://localhost:8642
    python3 server.py --port 9000 --no-browser
"""

import argparse
import json
import os
import shutil
import tempfile
import threading
import time
import webbrowser
from datetime import datetime
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
STATIC_DIR = ROOT / "static"
DATA_DIR = ROOT / "data"
DATA_FILE = DATA_DIR / "kcal.json"
BACKUP_DIR = DATA_DIR / "backups"
MAX_BODY = 20 * 1024 * 1024  # 20 MB is far more than a lifetime of meals

_lock = threading.Lock()


def read_state():
    if not DATA_FILE.exists():
        return None
    with DATA_FILE.open("r", encoding="utf-8") as f:
        return json.load(f)


def write_state(state):
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    # One backup per day, taken before the first write of that day.
    if DATA_FILE.exists():
        BACKUP_DIR.mkdir(exist_ok=True)
        backup = BACKUP_DIR / f"kcal-{datetime.now():%Y-%m-%d}.json"
        if not backup.exists():
            shutil.copy2(DATA_FILE, backup)
    # Atomic write: never leave a half-written file behind.
    fd, tmp = tempfile.mkstemp(dir=DATA_DIR, prefix=".kcal-", suffix=".json")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(state, f, ensure_ascii=False, indent=1)
        os.replace(tmp, DATA_FILE)
    except BaseException:
        if os.path.exists(tmp):
            os.unlink(tmp)
        raise


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(STATIC_DIR), **kwargs)

    def log_message(self, fmt, *args):  # keep the terminal quiet except for errors
        if args and str(args[1]).startswith(("4", "5")):
            super().log_message(fmt, *args)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def _json(self, status, payload):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path.split("?")[0] == "/api/state":
            with _lock:
                try:
                    state = read_state()
                except (OSError, json.JSONDecodeError) as e:
                    return self._json(HTTPStatus.INTERNAL_SERVER_ERROR, {"error": str(e)})
            return self._json(HTTPStatus.OK, {"state": state})
        return super().do_GET()

    def do_POST(self):
        if self.path.split("?")[0] != "/api/shutdown":
            return self._json(HTTPStatus.NOT_FOUND, {"error": "not found"})
        # Only honour requests coming from the app's own page.
        origin = self.headers.get("Origin", "")
        host = self.headers.get("Host", "")
        if origin and origin not in (f"http://{host}", f"http://localhost:{self.server.server_port}",
                                     f"http://127.0.0.1:{self.server.server_port}"):
            return self._json(HTTPStatus.FORBIDDEN, {"error": "forbidden"})
        self._json(HTTPStatus.OK, {"ok": True})
        threading.Thread(target=self.server.shutdown, daemon=True).start()

    def do_PUT(self):
        if self.path.split("?")[0] != "/api/state":
            return self._json(HTTPStatus.NOT_FOUND, {"error": "not found"})
        length = int(self.headers.get("Content-Length") or 0)
        if length <= 0 or length > MAX_BODY:
            return self._json(HTTPStatus.BAD_REQUEST, {"error": "bad body size"})
        try:
            state = json.loads(self.rfile.read(length).decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            return self._json(HTTPStatus.BAD_REQUEST, {"error": "invalid JSON"})
        if not isinstance(state, dict) or "days" not in state or "ingredients" not in state:
            return self._json(HTTPStatus.BAD_REQUEST, {"error": "unexpected shape"})
        with _lock:
            try:
                write_state(state)
            except OSError as e:
                return self._json(HTTPStatus.INTERNAL_SERVER_ERROR, {"error": str(e)})
        return self._json(HTTPStatus.OK, {"ok": True})


def main():
    parser = argparse.ArgumentParser(description="kcal — local calorie journal")
    parser.add_argument("--port", type=int, default=8642)
    parser.add_argument("--no-browser", action="store_true")
    parser.add_argument("--data-dir", help="where to keep kcal.json (default: ./data)")
    parser.add_argument("--parent-pid", type=int, help="exit when this process goes away (used by kcal.app)")
    args = parser.parse_args()

    if args.data_dir:
        global DATA_DIR, DATA_FILE, BACKUP_DIR
        DATA_DIR = Path(args.data_dir).expanduser().resolve()
        DATA_FILE = DATA_DIR / "kcal.json"
        BACKUP_DIR = DATA_DIR / "backups"

    server = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    url = f"http://localhost:{args.port}"
    print(f"\n  🍽  kcal is running at {url}")
    print(f"     data file: {DATA_FILE}")
    print("     press Ctrl+C to stop\n")
    if args.parent_pid:
        def watch_parent():
            # If kcal.app quits or crashes, we get re-parented: stop serving.
            while os.getppid() == args.parent_pid:
                time.sleep(1)
            server.shutdown()
        threading.Thread(target=watch_parent, daemon=True).start()
    if not args.no_browser:
        threading.Timer(0.4, lambda: webbrowser.open(url)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n  bye 👋")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
