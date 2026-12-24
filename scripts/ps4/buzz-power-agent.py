#!/usr/bin/env python3
"""Micro-agent HTTP léger d'extinction propre pour PS4 Fat Linux (kiosque Buzz Family).

Écoute par défaut sur 0.0.0.0:9999 :
  - GET  /health   -> 200 {"ok": true, "service": "buzz-ps4-power"}
  - POST /poweroff -> 200 {"ok": true, "status": "shutting_down"} puis ferme Chrome proprement et lance sudo -n /sbin/poweroff
"""

from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
import subprocess
import sys
import threading
import time

HOST = os.environ.get("BUZZ_POWER_HOST", "0.0.0.0")
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else int(os.environ.get("BUZZ_POWER_PORT", "9999"))

_shutdown_lock = threading.Lock()
_shutdown_started = False


def _resolve_poweroff_cmd() -> list[str]:
    if os.path.exists("/sbin/poweroff"):
        return ["sudo", "-n", "/sbin/poweroff"]
    return ["sudo", "-n", "/usr/sbin/poweroff"]


def _perform_poweroff() -> None:
    try:
        subprocess.run(["pkill", "-TERM", "-f", "chrome"], check=False)
    except Exception:
        pass
    time.sleep(1.5)
    try:
        subprocess.run(_resolve_poweroff_cmd(), check=False)
    except Exception:
        pass


class PowerHandler(BaseHTTPRequestHandler):
    def _send_json(self, code: int, payload: dict) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:  # noqa: N802
        if self.path.split("?", 1)[0] == "/health":
            self._send_json(200, {"ok": True, "service": "buzz-ps4-power"})
            return
        self._send_json(404, {"ok": False, "error": "not_found"})

    def do_POST(self) -> None:  # noqa: N802
        global _shutdown_started
        if self.path.split("?", 1)[0] != "/poweroff":
            self._send_json(404, {"ok": False, "error": "not_found"})
            return

        with _shutdown_lock:
            already = _shutdown_started
            _shutdown_started = True

        self._send_json(200, {"ok": True, "status": "shutting_down"})
        if not already:
            threading.Thread(target=_perform_poweroff, daemon=True).start()

    def log_message(self, format: str, *args) -> None:  # noqa: A002
        # Journalisation silencieuse en mode kiosque
        return


def main() -> None:
    server = ThreadingHTTPServer((HOST, PORT), PowerHandler)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
