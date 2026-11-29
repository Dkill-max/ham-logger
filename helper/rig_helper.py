#!/usr/bin/env python3
"""
W4NEM Logger - rig control helper.

Reads frequency and mode from your radio and shares them with the W4NEM
Logger web app running in your browser. It can also tune the radio when you
type a new frequency in the logger.

It talks to the radio through one of these backends:
  rigctld  Hamlib's rig daemon (default). Works with almost every radio.
  flrig    flrig's XML-RPC interface, if you already run flrig.
  demo     A simulated radio, for trying the logger without a rig.

Only the Python standard library is used - nothing to pip install.

Examples:
  python3 rig_helper.py                       # rigctld on localhost:4532
  python3 rig_helper.py --backend flrig       # flrig on localhost:12345
  python3 rig_helper.py --backend demo        # no radio needed
"""

import argparse
import json
import socket
import threading
import time
import xmlrpc.client
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

VERSION = "1.0"
DEFAULT_ORIGINS = ["https://dkill-max.github.io"]

# Hamlib / flrig mode names -> logger mode names
MODE_MAP = {
    "USB": "SSB", "LSB": "SSB",
    "CW": "CW", "CWR": "CW", "CW-U": "CW", "CW-L": "CW", "CW-R": "CW",
    "FM": "FM", "FMN": "FM", "WFM": "FM", "FM-N": "FM", "DV": "DSTAR",
    "AM": "AM", "AMN": "AM", "AM-N": "AM",
    "RTTY": "RTTY", "RTTYR": "RTTY", "RTTY-L": "RTTY", "RTTY-U": "RTTY", "RTTY-R": "RTTY",
    "PKTUSB": "DATA", "PKTLSB": "DATA", "PKTFM": "DATA",
    "USB-D": "DATA", "LSB-D": "DATA", "DATA-U": "DATA", "DATA-L": "DATA",
    "D-USB": "DATA", "D-LSB": "DATA", "USB-D1": "DATA", "DIG": "DATA",
}


def map_mode(raw):
    raw = (raw or "").strip().upper()
    return MODE_MAP.get(raw, raw)


# ---------------------------------------------------------------- backends

class RigctldBackend:
    """Hamlib rigctld over TCP (default port 4532)."""

    name = "rigctld"

    def __init__(self, host, port):
        self.host, self.port = host, port
        self.sock = None
        self.reader = None

    def _connect(self):
        self.close()
        self.sock = socket.create_connection((self.host, self.port), timeout=3)
        self.reader = self.sock.makefile("r", encoding="ascii", newline="\n")

    def close(self):
        try:
            if self.sock:
                self.sock.close()
        except OSError:
            pass
        self.sock = self.reader = None

    def _cmd(self, cmd, lines):
        if not self.sock:
            self._connect()
        try:
            self.sock.sendall((cmd + "\n").encode("ascii"))
            out = [self.reader.readline().strip() for _ in range(lines)]
        except OSError:
            self.close()
            raise
        if any(line == "" for line in out):
            self.close()
            raise ConnectionError("rigctld closed the connection")
        if out[0].startswith("RPRT") and out[0] != "RPRT 0":
            raise RuntimeError(f"rigctld error {out[0]} for '{cmd}'")
        return out

    def read(self):
        freq_hz = int(float(self._cmd("f", 1)[0]))
        mode_raw = self._cmd("m", 2)[0]
        return freq_hz, mode_raw

    def set_freq(self, hz):
        self._cmd(f"F {int(hz)}", 1)


class FlrigBackend:
    """flrig XML-RPC (default http://127.0.0.1:12345)."""

    name = "flrig"

    def __init__(self, host, port):
        self.url = f"http://{host}:{port}/RPC2"
        self.proxy = xmlrpc.client.ServerProxy(self.url)

    def read(self):
        freq_hz = int(float(self.proxy.rig.get_vfo()))
        mode_raw = str(self.proxy.rig.get_mode())
        return freq_hz, mode_raw

    def set_freq(self, hz):
        self.proxy.rig.set_frequency(float(hz))

    def close(self):
        pass


class DemoBackend:
    """Simulated radio that slowly tunes across 20 m."""

    name = "demo"

    def __init__(self, *_):
        self.freq = 14_074_000
        self.mode = "PKTUSB"
        self.t = time.time()

    def read(self):
        if time.time() - self.t > 20:  # change band/mode now and then
            self.t = time.time()
            self.freq, self.mode = (14_250_000, "USB") if self.mode == "PKTUSB" else (14_074_000, "PKTUSB")
        return self.freq, self.mode

    def set_freq(self, hz):
        self.freq = int(hz)
        self.mode = "CW" if (self.freq % 1_000_000) < 70_000 else "USB"
        self.t = time.time()

    def close(self):
        pass


# ---------------------------------------------------------------- rig state

class Rig:
    """Polls the backend in a background thread and keeps the latest state."""

    def __init__(self, backend, interval):
        self.backend = backend
        self.interval = interval
        self.lock = threading.Lock()
        self.state = {"connected": False, "error": "Starting…"}

    def _poll_once(self):
        with self.lock:
            try:
                hz, raw = self.backend.read()
                self.state = {
                    "connected": True,
                    "freq_hz": hz,
                    "freq_mhz": round(hz / 1e6, 6),
                    "mode_raw": raw,
                    "mode": map_mode(raw),
                    "backend": self.backend.name,
                    "updated": time.time(),
                }
            except Exception as e:  # radio off, cable out, daemon not running…
                self.backend.close()
                self.state = {"connected": False, "backend": self.backend.name, "error": str(e) or type(e).__name__}

    def run(self):
        while True:
            self._poll_once()
            time.sleep(self.interval)

    def set_freq(self, hz):
        with self.lock:
            self.backend.set_freq(hz)
        self._poll_once()


# ---------------------------------------------------------------- HTTP API

def make_handler(rig, origins):
    class Handler(BaseHTTPRequestHandler):
        server_version = f"W4NEMRigHelper/{VERSION}"

        def log_message(self, fmt, *args):  # keep the console quiet
            pass

        def _origin_ok(self):
            origin = self.headers.get("Origin")
            if origin is None:  # curl, or a page on the same machine
                return True
            return "*" in origins or origin in origins

        def _cors(self):
            origin = self.headers.get("Origin")
            if origin and self._origin_ok():
                self.send_header("Access-Control-Allow-Origin", origin)
                self.send_header("Vary", "Origin")
                self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
                self.send_header("Access-Control-Allow-Headers", "Content-Type")
                # Chrome's Private/Local Network Access checks
                self.send_header("Access-Control-Allow-Private-Network", "true")

        def _json(self, code, body):
            data = json.dumps(body).encode()
            self.send_response(code)
            self._cors()
            self.send_header("Content-Type", "application/json")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def do_OPTIONS(self):
            self.send_response(204 if self._origin_ok() else 403)
            self._cors()
            self.end_headers()

        def do_GET(self):
            if not self._origin_ok():
                return self._json(403, {"error": "origin not allowed"})
            if self.path.split("?")[0] in ("/", "/status"):
                with rig.lock:
                    state = dict(rig.state)
                state["helper"] = VERSION
                return self._json(200, state)
            self._json(404, {"error": "not found"})

        def do_POST(self):
            if not self._origin_ok():
                return self._json(403, {"error": "origin not allowed"})
            if self.path != "/freq":
                return self._json(404, {"error": "not found"})
            try:
                length = min(int(self.headers.get("Content-Length", 0)), 1000)
                body = json.loads(self.rfile.read(length) or b"{}")
                mhz = float(body["freq_mhz"])
                if not 0.1 <= mhz <= 1300:
                    raise ValueError("frequency out of range")
                rig.set_freq(round(mhz * 1e6))
                with rig.lock:
                    return self._json(200, dict(rig.state))
            except Exception as e:
                return self._json(400, {"error": str(e)})

    return Handler


def main():
    p = argparse.ArgumentParser(description="Rig control helper for W4NEM Logger")
    p.add_argument("--backend", choices=["rigctld", "flrig", "demo"], default="rigctld")
    p.add_argument("--rig-host", default="127.0.0.1", help="host running rigctld/flrig (default 127.0.0.1)")
    p.add_argument("--rig-port", type=int, help="rigctld 4532 / flrig 12345 by default")
    p.add_argument("--port", type=int, default=8073, help="port the logger connects to (default 8073)")
    p.add_argument("--interval", type=float, default=0.5, help="seconds between radio polls")
    p.add_argument("--allow-origin", action="append", default=[],
                   help="extra web page origin allowed to use the helper (repeatable)")
    a = p.parse_args()

    port = a.rig_port or {"rigctld": 4532, "flrig": 12345, "demo": 0}[a.backend]
    backend = {"rigctld": RigctldBackend, "flrig": FlrigBackend, "demo": DemoBackend}[a.backend](a.rig_host, port)
    rig = Rig(backend, a.interval)
    threading.Thread(target=rig.run, daemon=True).start()

    origins = DEFAULT_ORIGINS + a.allow_origin
    server = ThreadingHTTPServer(("127.0.0.1", a.port), make_handler(rig, origins))
    where = "simulated radio" if a.backend == "demo" else f"{a.backend} at {a.rig_host}:{port}"
    print(f"W4NEM rig helper {VERSION} - {where}")
    print(f"Logger connects to http://127.0.0.1:{a.port}   (Ctrl+C to stop)")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n73!")


if __name__ == "__main__":
    main()
