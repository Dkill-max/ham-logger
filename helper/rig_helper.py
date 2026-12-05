#!/usr/bin/env python3
# NEM Logger - Copyright (C) 2026 Nemury Valladares, W4NEM
# Free software under the GNU GPL v3 or later; see LICENSE. No warranty.
"""
NEM Logger - rig control helper.

Reads frequency and mode from your radio and shares them with the W4NEM
Logger web app running in your browser. It can also tune the radio when you
type a new frequency in the logger. It also listens for contacts logged in
WSJT-X or JTDX (UDP port 2237) and passes them to the logger, and looks up
callsigns on QRZ.com or HamQTH, and uploads QSOs to QRZ Logbook, Club Log
and LoTW (logins kept in config.ini on this computer).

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
import collections
import gzip
import io
import zipfile
import configparser
import json
import mimetypes
import os
import shutil
import subprocess
import tempfile
import re
import socket
import struct
import threading
import time
import urllib.parse
import urllib.error
import urllib.request
import uuid
import xmlrpc.client
import xml.etree.ElementTree as ET
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

VERSION = "1.6"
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

    def set_mode(self, mode):
        hamlib = HAMLIB_MODE.get(mode)
        if hamlib:
            self._cmd(f"M {hamlib} 0", 1)  # passband 0 = the radio's normal filter

    def set_split(self, tx_hz, mode=None):
        """tx_hz = transmit frequency (split on), 0 = split off."""
        if not tx_hz:
            self._cmd("S 0 VFOA", 1)
            return
        self._cmd("S 1 VFOB", 1)
        self._cmd(f"I {int(tx_hz)}", 1)
        hamlib = HAMLIB_MODE.get(mode or "")
        if hamlib:
            try:
                self._cmd(f"X {hamlib} 0", 1)
            except RuntimeError:  # some radios can't set the TX mode separately
                pass

    def read_split(self):
        if getattr(self, "no_split", False):
            return None
        try:
            if self._cmd("s", 2)[0] != "1":
                return False, 0
            return True, int(float(self._cmd("i", 1)[0]))
        except RuntimeError:
            self.no_split = True
            return None


HAMLIB_MODE = {"LSB": "LSB", "USB": "USB", "CW": "CW", "RTTY": "RTTY", "AM": "AM", "FM": "FM", "DATA-U": "PKTUSB"}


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

    # flrig mode names differ per radio (CW-U on Yaesu, USB-D on Icom...): use the first one it offers
    MODES = {
        "LSB": ["LSB"], "USB": ["USB"], "AM": ["AM"], "FM": ["FM"],
        "CW": ["CW-U", "CW", "CW-USB", "CWU"],
        "RTTY": ["RTTY-L", "RTTY", "FSK", "RTTY-LSB"],
        "DATA-U": ["DATA-U", "USB-D", "USB-D1", "D-USB", "DATA-USB", "PKT-U", "PKTUSB", "DIGU", "DATA"],
    }

    def set_mode(self, mode):
        if not getattr(self, "modes", None):
            try:
                self.modes = [str(m).upper() for m in self.proxy.rig.get_modes()]
            except Exception:
                self.modes = []
        want = self.MODES.get(mode, [])
        pick = next((m for m in want if m in self.modes), None if self.modes else (want[0] if want else None))
        if pick:
            self.proxy.rig.set_mode(pick)
        self.last_pick = pick or ""

    def confirm_mode(self):
        """flrig can re-send its older copy of the mode with a frequency change: read it back, set it again if needed."""
        want = (getattr(self, "last_pick", "") or "").upper()
        if not want:
            return True
        for _ in range(4):
            time.sleep(0.35)
            try:
                cur = str(self.proxy.rig.get_mode()).upper()
            except Exception:
                return False
            if cur == want:
                return True
            self.proxy.rig.set_mode(self.last_pick)
        return False

    def set_split(self, tx_hz, mode=None):
        if not tx_hz:
            self.proxy.rig.set_split(0)
            return
        self.proxy.rig.set_vfoB(float(tx_hz))
        pick = next((m for m in self.MODES.get(mode or "", []) if m in (getattr(self, "modes", None) or [])), None)
        if pick:
            try:
                self.proxy.rig.set_modeB(pick)
            except Exception:  # older flrig
                pass
        self.proxy.rig.set_split(1)

    def read_split(self):
        if getattr(self, "no_split", False):
            return None
        try:
            if int(self.proxy.rig.get_split()) != 1:
                return False, 0
            return True, int(float(self.proxy.rig.get_vfoB()))
        except xmlrpc.client.Fault:
            self.no_split = True
            return None

    def close(self):
        self.modes = None
        self.no_split = False


class NoRigBackend:
    """No radio connection - use the helper for WSJT-X logging only."""

    name = "none"

    def __init__(self, *_):
        pass

    def read(self):
        raise RuntimeError("no rig backend (WSJT-X only)")

    def set_freq(self, hz):
        raise RuntimeError("rig control is off (--backend none)")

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
        if not getattr(self, "mode_set", False):
            self.mode = "CW" if (self.freq % 1_000_000) < 70_000 else "USB"
        self.mode_set = False
        self.t = time.time()

    def set_mode(self, mode):
        self.mode = {"DATA-U": "PKTUSB"}.get(mode, mode)
        self.mode_set = True

    def set_split(self, tx_hz, mode=None):
        self.split, self.tx = bool(tx_hz), int(tx_hz or 0)

    def read_split(self):
        return getattr(self, "split", False), getattr(self, "tx", 0)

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
                sp = self.backend.read_split() if hasattr(self.backend, "read_split") else None
                self.state = {
                    "split": bool(sp and sp[0]),
                    "tx_freq_mhz": round(sp[1] / 1e6, 6) if sp and sp[0] and sp[1] else 0,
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

    def set_freq(self, hz, mode=None, split_tx=None):
        with self.lock:
            if mode and hasattr(self.backend, "set_mode"):
                self.backend.set_mode(mode)  # spot clicks send the mode too
            self.backend.set_freq(hz)
            if mode and hasattr(self.backend, "set_mode"):
                time.sleep(0.12)
                self.backend.set_mode(mode)  # again: a band change can bring back that band's last mode
                if hasattr(self.backend, "confirm_mode") and not self.backend.confirm_mode():
                    print(f"mode {mode} not confirmed by the radio")
            if split_tx is not None and hasattr(self.backend, "set_split"):
                try:  # "UP 2" spots: VFO B + split on; other spots: split off
                    self.backend.set_split(split_tx, mode)
                except Exception as e:
                    print(f"split not set: {e}")
        self._poll_once()


# ---------------------------------------------------------------- WSJT-X

WSJTX_MAGIC = 0xADBCCBDA
WSJTX_LOGGED_ADIF = 12


def _read_utf8(data, pos):
    """WSJT-X 'utf8' field: quint32 length (0xffffffff = null) + bytes."""
    (n,) = struct.unpack_from(">I", data, pos)
    pos += 4
    if n == 0xFFFFFFFF:
        return "", pos
    return data[pos:pos + n].decode("utf-8", "replace"), pos + n


def decode_wsjtx(data):
    """Return the ADIF text in a WSJT-X datagram, or None if it isn't a logged QSO."""
    if len(data) >= 12 and struct.unpack_from(">I", data, 0)[0] == WSJTX_MAGIC:
        _schema, msg_type = struct.unpack_from(">II", data, 4)
        if msg_type != WSJTX_LOGGED_ADIF:
            return None  # heartbeat, status, decodes… not needed
        _id, pos = _read_utf8(data, 12)
        adif, _ = _read_utf8(data, pos)
        return adif if "<eor>" in adif.lower() else None
    text = data.decode("utf-8", "replace")  # plain ADIF text (other loggers / relays)
    return text if "<eor>" in text.lower() else None


class WsjtxListener:
    """Receives logged QSOs from WSJT-X (or JTDX) over UDP and keeps the last 500."""

    def __init__(self, port, multicast=None):
        self.port, self.multicast = port, multicast
        self.lock = threading.Lock()
        self.items = collections.deque(maxlen=500)
        self.seq = 0
        self.session = uuid.uuid4().hex[:8]  # changes each time the helper starts
        self.error = None
        self.sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM, socket.IPPROTO_UDP)
        self.sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        if hasattr(socket, "SO_REUSEPORT"):
            try:
                self.sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEPORT, 1)
            except OSError:
                pass
        if multicast:
            self.sock.bind(("", port))
            mreq = struct.pack("4s4s", socket.inet_aton(multicast), socket.inet_aton("0.0.0.0"))
            self.sock.setsockopt(socket.IPPROTO_IP, socket.IP_ADD_MEMBERSHIP, mreq)
        else:
            self.sock.bind(("127.0.0.1", port))

    def run(self):
        while True:
            try:
                data, _ = self.sock.recvfrom(65535)
                adif = decode_wsjtx(data)
                if adif:
                    with self.lock:
                        self.seq += 1
                        self.items.append({"seq": self.seq, "adif": adif, "received": time.time()})
                    call = re.search(r"<call:\d+>([^<\s]+)", adif, re.I)
                    print(f"WSJT-X logged {call.group(1) if call else 'a QSO'}")
            except Exception as e:  # keep listening whatever arrives
                self.error = str(e)

    def summary(self):
        with self.lock:
            return {"port": self.port, "multicast": self.multicast, "session": self.session,
                    "last_seq": self.seq, "count": len(self.items)}

    def since(self, seq):
        with self.lock:
            return [i for i in self.items if i["seq"] > seq]


# ---------------------------------------------------------------- callsign lookup

def _xml_fields(node):
    """Flatten an XML node's children into {tag: text}, ignoring namespaces."""
    out = {}
    if node is None:
        return out
    for child in node:
        out[child.tag.split("}")[-1].lower()] = (child.text or "").strip()
    return out


def _find(root, name):
    for el in root.iter():
        if el.tag.split("}")[-1].lower() == name:
            return el
    return None


def _nice(s):
    """'FRED L' -> 'Fred L'; leaves mixed-case text alone."""
    s = (s or "").strip()
    return s.title() if s.isupper() else s


class CallsignLookup:
    """QRZ.com XML or HamQTH lookups with a reusable session and a small cache."""

    AGENT = "NEMLogger"

    def __init__(self, service, username, password):
        self.service = service
        self.username, self.password = username, password
        self.key = None
        self.lock = threading.Lock()
        self.cache = {}
        base = os.environ.get("W4NEM_LOOKUP_BASE")  # for testing only
        self.url = base or {"qrz": "https://xmldata.qrz.com/xml/current/",
                            "hamqth": "https://www.hamqth.com/xml.php"}[service]

    def _get(self, params):
        url = self.url + "?" + urllib.parse.urlencode(params)
        req = urllib.request.Request(url, headers={"User-Agent": f"{self.AGENT}/{VERSION}"})
        with urllib.request.urlopen(req, timeout=8) as r:
            return ET.fromstring(r.read())

    def _login(self):
        if self.service == "qrz":
            root = self._get({"username": self.username, "password": self.password, "agent": self.AGENT})
            sess = _xml_fields(_find(root, "session"))
            if not sess.get("key"):
                raise RuntimeError("QRZ login failed: " + (sess.get("error") or "no session key"))
            self.key = sess["key"]
        else:
            root = self._get({"u": self.username, "p": self.password})
            sess = _xml_fields(_find(root, "session"))
            if not sess.get("session_id"):
                raise RuntimeError("HamQTH login failed: " + (sess.get("error") or "no session id"))
            self.key = sess["session_id"]

    def _query(self, call):
        if self.service == "qrz":
            root = self._get({"s": self.key, "callsign": call})
            sess = _xml_fields(_find(root, "session"))
            rec = _xml_fields(_find(root, "callsign"))
            err = sess.get("error", "")
            if not sess.get("key") or "session" in err.lower() or "timeout" in err.lower():
                return None, "session"
            if not rec.get("call"):
                return None, err or "not found"
            first = rec.get("nickname") or (rec.get("fname") or "").split(" ")[0]
            return {
                "note": "QRZ sent limited data (needs an XML subscription)" if "subscri" in (sess.get("message") or "").lower() else "",
                "call": rec.get("call", call).upper(),
                "name": _nice(first),
                "fullname": _nice(" ".join(x for x in (rec.get("fname"), rec.get("name")) if x)),
                "city": _nice(rec.get("addr2")),
                "state": rec.get("state", "").upper(),
                "county": _nice(rec.get("county")),
                "country": rec.get("country", ""),
                "grid": rec.get("grid", ""),
                "dxcc": rec.get("dxcc", ""),
                "cq": rec.get("cqzone", ""),
                "itu": rec.get("ituzone", ""),
                "lat": rec.get("lat", ""),
                "lon": rec.get("lon", ""),
                "lotw": rec.get("lotw", "").upper(),
                "eqsl": rec.get("eqsl", "").upper(),
            }, None
        root = self._get({"id": self.key, "callsign": call, "prg": self.AGENT})
        err = _xml_fields(_find(root, "session")).get("error", "")
        if "session" in err.lower() or "expired" in err.lower():
            return None, "session"
        rec = _xml_fields(_find(root, "search"))
        if not rec.get("callsign"):
            return None, err or "not found"
        return {
            "call": rec.get("callsign", call).upper(),
            "name": _nice(rec.get("nick") or (rec.get("adr_name") or "").split(" ")[0]),
            "fullname": _nice(rec.get("adr_name")),
            "city": _nice(rec.get("qth") or rec.get("adr_city")),
            "state": rec.get("us_state", "").upper(),
            "county": _nice(rec.get("us_county")),
            "country": rec.get("country", ""),
            "grid": rec.get("grid", ""),
            "dxcc": rec.get("adif", ""),
            "cq": rec.get("cq", ""),
            "itu": rec.get("itu", ""),
            "lat": rec.get("latitude", ""),
            "lon": rec.get("longitude", ""),
            "lotw": rec.get("lotw", "").upper(),
            "eqsl": rec.get("eqsl", "").upper(),
        }, None

    def lookup(self, call):
        call = call.strip().upper()
        if not re.fullmatch(r"[A-Z0-9/]{3,15}", call):
            return {"found": False, "error": "not a callsign"}
        if call in self.cache and time.time() - self.cache[call][0] < 6 * 3600:
            return self.cache[call][1]
        # try the call as typed, then the main part of a portable call (VE3/W4NEM, W4NEM/P)
        tries = [call] + ([max(call.split("/"), key=len)] if "/" in call else [])
        with self.lock:
            result = {"found": False, "error": "not found"}
            for c in tries:
                for attempt in range(2):
                    if not self.key:
                        self._login()
                    data, err = self._query(c)
                    if err == "session" and attempt == 0:
                        self.key = None  # expired - log in again once
                        continue
                    break
                if data:
                    result = {"found": True, "source": self.service, **data}
                    extra = [x for x in call.split("/") if x and x != c]
                    if c != call and any(x not in ("P", "M", "QRP", "A", "PORT") for x in extra):
                        # e.g. VE3/W4NEM or W4NEM/KH6: the station is somewhere else
                        for k in ("city", "state", "county", "country", "grid", "dxcc", "cq", "itu", "lat", "lon"):
                            result[k] = ""
                        result["note"] = "operating away from home - location not filled"
                    break
                result = {"found": False, "error": err}
        self.cache[call] = (time.time(), result)
        return result


def read_config(path):
    """config.ini next to the script (older installs: lookup.ini)."""
    cfg = configparser.ConfigParser(interpolation=None)
    if path and not os.path.exists(path):
        old = os.path.join(os.path.dirname(path), "lookup.ini")
        if os.path.exists(old):
            path = old
    if path and os.path.exists(path):
        cfg.read(path, encoding="utf-8")
    cfg.path = path
    return cfg


def load_lookup(cfg):
    """[lookup] service/username/password from config.ini, or env vars."""
    path = cfg.path
    sec = cfg["lookup"] if cfg.has_section("lookup") else {}
    service = (os.environ.get("LOOKUP_SERVICE") or sec.get("service", "")).strip().lower()
    user = os.environ.get("LOOKUP_USERNAME") or sec.get("username", "")
    pwd = os.environ.get("LOOKUP_PASSWORD") or sec.get("password", "")
    if not service or service == "off":
        return None
    if service not in ("qrz", "hamqth"):
        print(f"Lookup off: unknown service '{service}' - use qrz or hamqth")
        return None
    if not user or not pwd:
        print(f"Lookup off: '{service}' needs a username and password in {path}")
        return None
    return CallsignLookup(service, user.strip(), pwd.strip())


# ---------------------------------------------------------------- log uploads

def _clean(t):
    t = re.sub(r"<[^>]*>", " ", str(t or "")).replace("&nbsp;", " ")
    return re.sub(r"\s+", " ", t).strip()


def _tqsl_locations():
    """Station location names from TQSL's station_data file, or None if it can't be read."""
    base = os.environ.get("TQSLDIR") or (os.path.join(os.environ.get("APPDATA", os.path.expanduser("~")), "TrustedQSL")
                                          if os.name == "nt" else os.path.join(os.path.expanduser("~"), ".tqsl"))
    try:
        with open(os.path.join(base, "station_data"), encoding="utf-8") as f:
            x = f.read()
    except OSError:
        return None
    import html
    return [html.unescape(m) for m in re.findall(r'<StationData\b[^>]*?\bname\s*=\s*"([^"]*)"', x)]


def _first_call(adif):
    m = re.search(r"<call:\d+(?::\w)?>([^<\s]+)", adif, re.I)
    return m.group(1).upper() if m else "?"


class Uploader:
    """Sends ADIF records to QRZ Logbook, Club Log and LoTW (through TQSL)."""

    UA = f"NEMLogger/{VERSION}"

    def __init__(self, cfg):
        self.qrz = dict(cfg["qrz"]) if cfg.has_section("qrz") else {}
        self.clublog = dict(cfg["clublog"]) if cfg.has_section("clublog") else {}
        self.lotw = dict(cfg["lotw"]) if cfg.has_section("lotw") else {}
        self.lock = threading.Lock()
        self.qrz_url = os.environ.get("W4NEM_QRZ_LOGBOOK_URL", "https://logbook.qrz.com/api")
        self.cl_base = os.environ.get("W4NEM_CLUBLOG_BASE", "https://clublog.org/")
        self.cl_api = os.environ.get("W4NEM_CLUBLOG_API", "https://clublog.org/api/v1")

    def tqsl_path(self):
        p = (self.lotw.get("tqsl") or "").strip()
        if p:
            return p if os.path.exists(p) or shutil.which(p) else None
        for c in ("tqsl", r"C:\Program Files (x86)\TrustedQSL\tqsl.exe", r"C:\Program Files\TrustedQSL\tqsl.exe",
                  "/Applications/TrustedQSL/tqsl.app/Contents/MacOS/tqsl"):
            if shutil.which(c) or os.path.exists(c):
                return shutil.which(c) or c
        return None

    def available(self):
        return {
            "qrz": bool(self.qrz.get("api_key")),
            "clublog": bool(self.clublog.get("callsign")) and (bool((self.clublog.get("token") or "").strip()) or
                                                                all(self.clublog.get(k) for k in ("email", "app_password", "api_key"))),
            "lotw": bool(self.lotw.get("station_location")) and bool(self.tqsl_path()),
        }

    def _post(self, url, data, headers=None, timeout=30):
        body = data if isinstance(data, bytes) else urllib.parse.urlencode(data).encode()
        req = urllib.request.Request(url, data=body, headers={"User-Agent": self.UA, **(headers or {})})
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return r.status, r.read().decode("utf-8", "replace")
        except urllib.error.HTTPError as e:
            return e.code, e.read().decode("utf-8", "replace")

    # --- QRZ Logbook: one INSERT per QSO
    def upload_qrz(self, records):
        out = []
        for rec in records:
            try:
                code, text = self._post(self.qrz_url, {"KEY": self.qrz["api_key"], "ACTION": "INSERT", "OPTION": "REPLACE", "ADIF": rec["adif"]})
                res = {k: v[0] for k, v in urllib.parse.parse_qs(text.strip()).items()}
                if res.get("RESULT") in ("OK", "REPLACE"):
                    out.append({"id": rec["id"], "ok": True, "logid": res.get("LOGID", "")})
                elif "duplicate" in res.get("REASON", "").lower():
                    out.append({"id": rec["id"], "ok": True, "dup": True})
                else:
                    reason = res.get("REASON") or text.strip()[:200] or f"HTTP {code}"
                    out.append({"id": rec["id"], "ok": False, "error": reason})
                    if re.search(r"invalid api key|auth|subscription", reason, re.I):
                        out += [{"id": r["id"], "ok": False, "error": reason} for r in records[len(out):]]
                        break
            except Exception as e:
                out.append({"id": rec["id"], "ok": False, "error": str(e)})
            time.sleep(0.15)
        return out

    # --- Club Log: realtime.php for one QSO, putlogs.php for a batch
    CL_DENIED = ("Club Log refused the login (403). Check email, app_password, callsign and api_key in the [clublog] "
                 "section of config.ini. Automatic Club Log uploads are paused until you change them, so Club Log "
                 "does not block your internet connection.")

    CL_TOKEN_DENIED = ("Club Log did not accept the token (401). Create a new token at clublog.org -> Settings -> API "
                       "(leave Test mode unticked) and put it in token under [clublog] in config.ini. Automatic Club Log "
                       "uploads are paused until you change it.")
    CL_TEST_MODE = ("This is a Club Log test-mode token: Club Log checked the QSO but stored nothing. Create a token with "
                    "Test mode unticked at clublog.org -> Settings -> API.")

    # --- Club Log REST API: one personal token from clublog.org -> Settings -> API
    def upload_clublog_rest(self, records, auto=False):
        token = (self.clublog.get("token") or "").strip()
        call = (self.clublog.get("callsign") or "").strip().upper()
        if auto and getattr(self, "cl_denied", None) == token:
            return [{"id": r["id"], "ok": False, "error": self.CL_TOKEN_DENIED} for r in records]
        head = {"Authorization": f"Bearer {token}", "Content-Type": "application/json", "Accept": "application/json"}

        def one(r, j):
            st = str(j.get("status") or "").lower()
            if j.get("test_mode"):
                return {"id": r["id"], "ok": False, "error": self.CL_TEST_MODE}
            if st in ("created", "duplicate", "updated"):
                return {"id": r["id"], "ok": True, "dup": st == "duplicate", "note": j.get("warning") or ""}
            return {"id": r["id"], "ok": False, "error": _clean(j.get("message") or j.get("error") or st or "rejected by Club Log")[:200]}
        out = []
        try:
            for i in range(0, len(records), 100):
                chunk = records[i:i + 100]
                single = len(records) == 1
                body = {"call": call, "adif": chunk[0]["adif"]} if single else {"qsos": [{"call": call, "adif": r["adif"]} for r in chunk]}
                code, text = self._post(self.cl_api + ("/qso" if single else "/qso/batch"), json.dumps(body).encode("utf-8"), head, timeout=60)
                try:
                    j = json.loads(text)
                except ValueError:
                    j = {"message": text}
                rest = records[i:]
                if code == 401:
                    self.cl_denied = token
                    return out + [{"id": r["id"], "ok": False, "error": self.CL_TOKEN_DENIED} for r in rest]
                if code == 403:
                    return out + [{"id": r["id"], "ok": False, "error": f"Club Log: the callsign {call} isn't on the Club Log "
                                   "account that owns this token. Check callsign under [clublog] in config.ini."} for r in rest]
                if code == 429:
                    return out + [{"id": r["id"], "ok": False, "error": "Club Log is limiting uploads right now; try again later."} for r in rest]
                if code >= 500:
                    return out + [{"id": r["id"], "ok": False, "error": f"Club Log server error ({code}); try again later."} for r in rest]
                self.cl_denied = None
                if single:
                    out.append({"id": chunk[0]["id"], "ok": False, "error": _clean(j.get("message") or "rejected by Club Log")[:200]}
                               if code == 422 else one(chunk[0], j))
                elif code == 422 or not isinstance(j.get("results"), list):
                    # Club Log turned the whole batch down (often one bad QSO): send these one at a time
                    for k, r in enumerate(chunk):
                        c1, t1 = self._post(self.cl_api + "/qso", json.dumps({"call": call, "adif": r["adif"]}).encode("utf-8"), head, timeout=60)
                        try:
                            j1 = json.loads(t1)
                        except ValueError:
                            j1 = {"message": t1}
                        if c1 in (401, 403, 429) or c1 >= 500:
                            out += [{"id": x["id"], "ok": False, "error": _clean(j1.get("message") or f"HTTP {c1}")[:200]} for x in chunk[k:]]
                            break
                        out.append({"id": r["id"], "ok": False, "error": _clean(j1.get("message") or "rejected by Club Log")[:200]}
                                   if c1 == 422 else one(r, j1))
                        time.sleep(0.15)
                else:
                    res = j["results"]
                    out += [one(r, res[k] if k < len(res) else {}) for k, r in enumerate(chunk)]
            return out
        except Exception as e:
            return out + [{"id": r["id"], "ok": False, "error": str(e)} for r in records[len(out):]]

    def upload_clublog(self, records, auto=False):
        if (self.clublog.get("token") or "").strip():
            return self.upload_clublog_rest(records, auto)
        c = self.clublog
        auth = {"email": c["email"].strip(), "password": c["app_password"], "callsign": c["callsign"].strip().upper(),
                "api": c["api_key"].strip()}
        key = repr(sorted(auth.items()))
        # Club Log firewalls an address that keeps sending a bad login: after a 403, automatic
        # uploads stop until the settings change; an Upload click still tries once.
        if auto and getattr(self, "cl_denied", None) == key:
            return [{"id": r["id"], "ok": False, "error": self.CL_DENIED} for r in records]

        def bad(code, text):
            if code == 403:
                self.cl_denied = key
                return self.CL_DENIED
            return _clean(text)[:200] or f"HTTP {code}"
        try:
            if len(records) == 1:
                code, text = self._post(self.cl_base + "realtime.php", {**auth, "adif": records[0]["adif"]})
                t = text.strip()
                if code == 200:
                    self.cl_denied = None
                    return [{"id": records[0]["id"], "ok": True, "dup": "dupe" in t.lower()}]
                return [{"id": records[0]["id"], "ok": False, "error": bad(code, t)}]
            boundary = "----nemlog" + uuid.uuid4().hex
            parts = []
            for k, v in auth.items():
                parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n')
            adif = "<ADIF_VER:5>3.1.4 <PROGRAMID:10>NEM Logger <EOH>\n" + "\n".join(r["adif"] for r in records) + "\n"
            parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="nemlog.adi"\r\n'
                         f"Content-Type: text/plain\r\n\r\n{adif}\r\n--{boundary}--\r\n")
            code, text = self._post(self.cl_base + "putlogs.php", "".join(parts).encode("utf-8"),
                                    {"Content-Type": f"multipart/form-data; boundary={boundary}"}, timeout=120)
            if code == 200:
                self.cl_denied = None
                return [{"id": r["id"], "ok": True} for r in records]
            err = bad(code, text)
            return [{"id": r["id"], "ok": False, "error": err} for r in records]
        except Exception as e:
            return [{"id": r["id"], "ok": False, "error": str(e)} for r in records]

    # --- LoTW: sign and upload with TQSL's command line
    TQSL_CODES = {
        0: (True, None), 8: (True, "all QSOs were already uploaded (duplicates)"), 9: (True, "some QSOs were duplicates"),
        1: (False, "cancelled"), 2: (False, "rejected by LoTW"), 3: (False, "unexpected response from LoTW"),
        4: (False, "TQSL error"), 5: (False, "TQSLlib error"), 6: (False, "TQSL could not open the log file"),
        7: (False, "TQSL could not write a file"), 10: (False, "TQSL command error"), 11: (False, "could not reach LoTW"),
    }

    def upload_lotw(self, records):
        tqsl = self.tqsl_path()
        if not tqsl:
            return [{"id": r["id"], "ok": False, "error": "TQSL not found - set [lotw] tqsl in config.ini"} for r in records]
        want = (self.lotw.get("station_location") or "").strip()
        locs = _tqsl_locations()
        exact = next((n.strip() for n in (locs or []) if n.strip().lower() == want.lower()), None)
        if exact:
            want = exact  # TQSL wants the name exactly as it spells it (capitals too)
        if locs is not None and not exact:
            err = (f'TQSL has no station location called "{want}". Your TQSL station locations: {", ".join(locs)}. '
                   "Put one of them in station_location under [lotw] in config.ini." if locs else
                   "TQSL has no station locations yet. Open TQSL, choose Station Location -> Add, then put its name in config.ini.")
            return [{"id": r["id"], "ok": False, "error": err} for r in records]
        fd, path = tempfile.mkstemp(suffix=".adi", prefix="nem-lotw-")
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                f.write("<ADIF_VER:5>3.1.4 <PROGRAMID:10>NEM Logger <EOH>\n" + "\n".join(r["adif"] for r in records) + "\n")
            cmd = [tqsl, "-d", "-u", "-a", "all", "-l", want]
            if self.lotw.get("certificate_password"):
                cmd += ["-p", self.lotw["certificate_password"]]
            cmd += ["-x", path]
            p = subprocess.run(cmd, capture_output=True, text=True, timeout=600)
            ok, note = self.TQSL_CODES.get(p.returncode, (False, f"TQSL exit code {p.returncode}"))
            # the last line is only "Final Status: ..."; the one before it says what went wrong
            lines = [l.strip() for l in ((p.stderr or "") + "\n" + (p.stdout or "")).splitlines()
                     if l.strip() and not re.match(r"(Final Status|TQSL Version)\b", l.strip(), re.I)]
            detail = lines[-1:] or [""]
            msg = note if ok else f"{note}: {detail[0]}".strip(": ")
            return [{"id": r["id"], "ok": ok, "note": msg, "dup": p.returncode == 8} if ok else
                    {"id": r["id"], "ok": False, "error": msg} for r in records]
        except subprocess.TimeoutExpired:
            return [{"id": r["id"], "ok": False, "error": "TQSL took too long (over 10 minutes)"} for r in records]
        finally:
            try:
                os.remove(path)
            except OSError:
                pass

    def upload(self, service, records, auto=False):
        if not self.available().get(service):
            raise RuntimeError(f"{service} upload is not set up in config.ini")
        records = [r for r in records if r.get("adif") and "<eor>" in r["adif"].lower()][:2000]
        with self.lock:  # one upload at a time
            fn = {"qrz": self.upload_qrz, "clublog": self.upload_clublog, "lotw": self.upload_lotw}[service]
            results = fn(records, auto) if service == "clublog" else fn(records)
        ok = sum(1 for r in results if r["ok"])
        print(f"Upload to {service}: {ok} of {len(results)} OK" + "".join(
            f"\n  {_first_call(rec['adif'])}: {res.get('error')}" for rec, res in zip(records, results) if not res["ok"])[:2000])
        return results


# ---------------------------------------------------------------- HTTP API

def unpack_text(raw):
    """Club Log's users file: a zip (or gzip / plain JSON) -> JSON text."""
    if raw[:2] == b"PK":
        with zipfile.ZipFile(io.BytesIO(raw)) as z:
            names = [n for n in z.namelist() if n.lower().endswith(".json")] or z.namelist()
            return z.read(names[0]).decode("utf-8", "replace")
    if raw[:2] == b"\x1f\x8b":
        return gzip.decompress(raw).decode("utf-8", "replace")
    return raw.decode("utf-8", "replace")


def parse_cl_users(j):
    """Tolerant: {CALL: {...}}, [{call: ...}], or either one wrapped in another object."""
    out = {}

    def put(call, o):
        if not isinstance(call, str) or not call:
            return
        x = {re.sub(r"[_-]", "", str(k).lower()): v for k, v in (o or {}).items()}
        lu = str(x.get("lastupload") or x.get("lastuploaddate") or "")[:10]
        oq = x.get("oqrs", x.get("hasoqrs"))
        out[call.strip().upper()] = {"oqrs": oq is True or oq == 1 or str(oq).lower() in ("1", "y", "yes", "true"),
                                     "last_upload": lu if re.fullmatch(r"\d{4}-\d\d-\d\d", lu) else ""}

    def walk(v, d):
        if d > 3 or not v:
            return
        if isinstance(v, list):
            for e in v:
                if isinstance(e, dict):
                    put(e.get("call") or e.get("callsign") or e.get("Call") or e.get("Callsign"), e)
                elif isinstance(e, list) and e and isinstance(e[0], str):
                    put(e[0], {})
            return
        if not isinstance(v, dict):
            return
        ks = list(v.keys())
        if ks and any(re.search(r"\d", k) for k in ks) and all(re.fullmatch(r"[A-Za-z0-9/]+", k) and isinstance(v[k], dict) for k in ks):
            for k in ks:
                put(k, v[k])
            return
        for k in ks:
            walk(v[k], d + 1)

    walk(j, 0)
    return out


class Members:
    """Member badges. LoTW: ARRL's public user list (call, last upload date), downloaded once a day.
    Club Log: watch.php with the Club Log API key from config.ini; cached a day; stops at the first 403."""

    def __init__(self, folder, clublog_key="", clublog_token=""):
        self.file = os.path.join(folder, "lotw-user-activity.csv")
        self.cl_file = os.path.join(folder, "clublog-users.json")
        self.cl_api = os.environ.get("W4NEM_CLUBLOG_API", "https://clublog.org/api/v1").rstrip("/")
        self.cl_token = (clublog_token or "").strip()
        self.cl_users, self.cl_users_at, self.cl_tried, self.cl_denied = None, 0, 0, False
        self.url = os.environ.get("W4NEM_LOTW_URL", "https://lotw.arrl.org/lotw-user-activity.csv")
        self.cl_base = os.environ.get("W4NEM_CLUBLOG_BASE", "https://clublog.org/").rstrip("/") + "/"
        self.cl_key = (clublog_key or "").strip()
        self.lotw, self.lotw_at, self.tried, self.cl, self.cl_stop = None, 0, 0, {}, False
        self.lock = threading.Lock()

    @staticmethod
    def _parse(text):
        out = {}
        for line in text.splitlines():
            parts = line.split(",")
            if len(parts) >= 2 and re.fullmatch(r"\d{4}-\d\d-\d\d", parts[1].strip()):
                out[parts[0].strip().upper()] = parts[1].strip()
        return out

    def _load_lotw(self):
        day = 24 * 3600
        with self.lock:
            if self.lotw is not None and time.time() - self.lotw_at < day:
                return
            mtime = os.path.getmtime(self.file) if os.path.exists(self.file) else 0
            if mtime and time.time() - mtime < day:
                with open(self.file, encoding="utf-8", errors="replace") as f:
                    self.lotw, self.lotw_at = self._parse(f.read()), mtime
                return
            if time.time() - self.tried < 3600:
                return
            self.tried = time.time()
            try:
                req = urllib.request.Request(self.url, headers={"User-Agent": f"NEMLogger/{VERSION}"})
                with urllib.request.urlopen(req, timeout=90) as r:
                    text = r.read().decode("utf-8", "replace")
                found = self._parse(text)
                if len(found) < 10:
                    raise ValueError("list looks empty")
                with open(self.file + ".tmp", "w", encoding="utf-8") as f:
                    f.write(text)
                os.replace(self.file + ".tmp", self.file)
                self.lotw, self.lotw_at = found, time.time()
            except Exception as e:
                print(f"LoTW user list not downloaded: {e}")
                if self.lotw is None and mtime:
                    with open(self.file, encoding="utf-8", errors="replace") as f:
                        self.lotw, self.lotw_at = self._parse(f.read()), time.time() - day + 3600

    def _load_cl_users(self):
        """Once a day with the operator's own Club Log token, as Club Log asks (no per-callsign lookups)."""
        day = 24 * 3600
        with self.lock:
            if self.cl_users is not None and time.time() - self.cl_users_at < day:
                return
            mtime = os.path.getmtime(self.cl_file) if os.path.exists(self.cl_file) else 0

            def from_file():
                with open(self.cl_file, encoding="utf-8", errors="replace") as f:
                    self.cl_users = parse_cl_users(json.load(f))

            if mtime and time.time() - mtime < day:
                from_file()
                self.cl_users_at = mtime
                return
            if self.cl_denied or time.time() - self.cl_tried < 3600:
                if self.cl_users is None and mtime:
                    from_file()
                    self.cl_users_at = time.time() - day + 3600
                return
            self.cl_tried = time.time()
            try:
                req = urllib.request.Request(self.cl_api + "/reference/clublog-users", headers={
                    "User-Agent": f"NEMLogger/{VERSION}", "Authorization": f"Bearer {self.cl_token}", "Accept": "*/*"})
                with urllib.request.urlopen(req, timeout=120) as r:
                    text = unpack_text(r.read())
                found = parse_cl_users(json.loads(text))
                if len(found) < 10:
                    raise ValueError("the users file looks empty or in an unknown format")
                with open(self.cl_file + ".tmp", "w", encoding="utf-8") as f:
                    f.write(text)
                os.replace(self.cl_file + ".tmp", self.cl_file)
                self.cl_users, self.cl_users_at = found, time.time()
            except urllib.error.HTTPError as e:
                if e.code in (401, 403):
                    self.cl_denied = True
                print(f"Club Log users file not downloaded: HTTP {e.code}")
            except Exception as e:
                print(f"Club Log users file not downloaded: {e}")
            if self.cl_users is None and mtime:
                try:
                    from_file()
                    self.cl_users_at = time.time() - day + 3600
                except Exception:
                    pass

    def _clublog(self, call):
        if not self.cl_key or self.cl_stop:
            return None
        hit = self.cl.get(call)
        if hit and time.time() - hit[0] < 24 * 3600:
            return hit[1]
        url = self.cl_base + "watch.php?" + urllib.parse.urlencode({"callsign": call, "api": self.cl_key})
        try:
            req = urllib.request.Request(url, headers={"User-Agent": f"NEMLogger/{VERSION}"})
            with urllib.request.urlopen(req, timeout=8) as r:
                j = json.loads(r.read().decode("utf-8", "replace"))
        except urllib.error.HTTPError as e:
            if e.code == 403:
                self.cl_stop = True
                print("Club Log refused the member check (403) - stopped until restart; check the API key")
            return None
        except Exception:
            return None
        info = j.get("clublog_info") or {}
        v = {"user": bool(j.get("clublog_user")), "oqrs": bool(j.get("has_oqrs")),
             "last_upload": str(info.get("last_clublog_upload") or "")[:10]}
        self.cl[call] = (time.time(), v)
        return v

    def get(self, call):
        base = max(call.split("/"), key=len) if "/" in call else call
        try:
            self._load_lotw()
        except Exception:
            pass
        lotw = (self.lotw.get(call) or self.lotw.get(base)) if self.lotw is not None else None
        cl = None
        if self.cl_token:  # the token way: Club Log's users file
            try:
                self._load_cl_users()
            except Exception:
                pass
            if self.cl_users is not None:
                e = self.cl_users.get(call) or self.cl_users.get(base)
                cl = {"user": True, "oqrs": e["oqrs"], "last_upload": e["last_upload"]} if e else {"user": False, "oqrs": False, "last_upload": ""}
        if cl is None:
            cl = self._clublog(base)
        return {"call": call, "lotw_ready": self.lotw is not None, "lotw": lotw, "clublog": cl}


def make_handler(rig, origins, wsjtx=None, lookup=None, uploader=None, app_dir=None, members=None):
    class Handler(BaseHTTPRequestHandler):
        server_version = f"NEMRigHelper/{VERSION}"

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

        def _static(self, path):
            """Serve the logger's own files (desktop program)."""
            rel = urllib.parse.unquote(path).lstrip("/") or "index.html"
            full = os.path.realpath(os.path.join(app_dir, rel))
            if not full.startswith(os.path.realpath(app_dir) + os.sep) or not os.path.isfile(full):
                return self._json(404, {"error": "not found"})
            ctype = mimetypes.guess_type(full)[0] or "application/octet-stream"
            if ctype.startswith("text/") or ctype in ("application/javascript", "application/json", "image/svg+xml"):
                ctype += "; charset=utf-8"
            with open(full, "rb") as f:
                data = f.read()
            self.send_response(200)
            self.send_header("Content-Type", ctype)
            self.send_header("Cache-Control", "no-cache")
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
            path, _, query = self.path.partition("?")
            if app_dir and path not in ("/status", "/qsos", "/lookup", "/members"):
                return self._static(path)
            if path in ("/", "/status"):
                with rig.lock:
                    state = dict(rig.state)
                state["helper"] = VERSION
                state["rig"] = rig.backend.name != "none"
                state["wsjtx"] = wsjtx.summary() if wsjtx else None
                state["lookup"] = lookup.service if lookup else None
                state["uploads"] = uploader.available() if uploader else {}
                return self._json(200, state)
            if path == "/members":
                call = urllib.parse.parse_qs(query).get("call", [""])[0].strip().upper()
                if not members or not re.fullmatch(r"[A-Z0-9/]{3,15}", call):
                    return self._json(400, {"error": "not a callsign"})
                return self._json(200, members.get(call))
            if path == "/lookup":
                if not lookup:
                    return self._json(404, {"found": False, "error": "lookup is not set up"})
                call = urllib.parse.parse_qs(query).get("call", [""])[0]
                try:
                    return self._json(200, lookup.lookup(call))
                except Exception as e:  # offline, bad password, service down…
                    return self._json(200, {"found": False, "error": str(e) or type(e).__name__})
            if path == "/qsos":
                if not wsjtx:
                    return self._json(404, {"error": "WSJT-X listener is off"})
                params = urllib.parse.parse_qs(query)
                try:
                    since = int(params.get("since", ["0"])[0])
                except ValueError:
                    since = 0
                return self._json(200, {"session": wsjtx.session, "items": wsjtx.since(since)})
            self._json(404, {"error": "not found"})

        def do_POST(self):
            if not self._origin_ok():
                return self._json(403, {"error": "origin not allowed"})
            if self.path == "/upload":
                try:
                    length = min(int(self.headers.get("Content-Length", 0)), 20_000_000)
                    body = json.loads(self.rfile.read(length) or b"{}")
                    if not uploader:
                        raise RuntimeError("uploads are not set up")
                    return self._json(200, {"results": uploader.upload(body.get("service"), body.get("records") or [], bool(body.get("auto")))})
                except Exception as e:
                    return self._json(400, {"error": str(e)})
            if self.path != "/freq":
                return self._json(404, {"error": "not found"})
            try:
                length = min(int(self.headers.get("Content-Length", 0)), 1000)
                body = json.loads(self.rfile.read(length) or b"{}")
                mhz = float(body["freq_mhz"])
                if not 0.1 <= mhz <= 1300:
                    raise ValueError("frequency out of range")
                tx = body.get("split_tx_mhz")
                tx = None if tx is None else (round(float(tx) * 1e6) if 0.1 < float(tx or 0) < 1300 else 0)
                rig.set_freq(round(mhz * 1e6), str(body.get("mode") or "").upper() or None, tx)
                with rig.lock:
                    return self._json(200, dict(rig.state))
            except Exception as e:
                return self._json(400, {"error": str(e)})

    return Handler


def main():
    p = argparse.ArgumentParser(description="Rig control helper for NEM Logger")
    p.add_argument("--backend", choices=["rigctld", "flrig", "demo", "none"],
                   help="how to reach the radio (default rigctld, or [radio] backend in config.ini); 'none' = no radio")
    p.add_argument("--rig-host", help="host running rigctld/flrig (default 127.0.0.1)")
    p.add_argument("--app-dir", help="serve the logger's files from this folder (used by the desktop program)")
    p.add_argument("--rig-port", type=int, help="rigctld 4532 / flrig 12345 by default")
    p.add_argument("--port", type=int, default=8073, help="port the logger connects to (default 8073)")
    p.add_argument("--interval", type=float, default=0.5, help="seconds between radio polls")
    p.add_argument("--allow-origin", action="append", default=[],
                   help="extra web page origin allowed to use the helper (repeatable)")
    p.add_argument("--wsjtx-port", type=int, default=2237,
                   help="UDP port WSJT-X sends logged QSOs to (default 2237)")
    p.add_argument("--wsjtx-multicast", metavar="GROUP",
                   help="join a multicast group (e.g. 224.0.0.1) to share WSJT-X with other apps")
    p.add_argument("--no-wsjtx", action="store_true", help="don't listen for WSJT-X")
    p.add_argument("--config", "--lookup-config", dest="config",
                   default=os.path.join(os.path.dirname(os.path.abspath(__file__)), "config.ini"),
                   help="settings file with lookup and upload logins (default: config.ini next to this script)")
    a = p.parse_args()

    cfg = read_config(a.config)
    radio = cfg["radio"] if cfg.has_section("radio") else {}
    a.backend = a.backend or (radio.get("backend") or ("none" if a.app_dir else "rigctld")).strip().lower()
    if a.backend not in ("rigctld", "flrig", "demo", "none"):
        a.backend = "none"
    a.rig_host = a.rig_host or (radio.get("rig_host") or "127.0.0.1").strip()
    if not a.rig_port and str(radio.get("rig_port", "")).strip().isdigit():
        a.rig_port = int(radio.get("rig_port"))
    port = a.rig_port or {"rigctld": 4532, "flrig": 12345, "demo": 0, "none": 0}[a.backend]
    backend = {"rigctld": RigctldBackend, "flrig": FlrigBackend, "demo": DemoBackend,
               "none": NoRigBackend}[a.backend](a.rig_host, port)
    rig = Rig(backend, a.interval)
    threading.Thread(target=rig.run, daemon=True).start()

    wsjtx = None
    if not a.no_wsjtx:
        try:
            wsjtx = WsjtxListener(a.wsjtx_port, a.wsjtx_multicast)
            threading.Thread(target=wsjtx.run, daemon=True).start()
        except OSError as e:
            print(f"WSJT-X listener not started - UDP port {a.wsjtx_port} is busy ({e}).")
            print("  Another program (Log4OM, GridTracker, JTAlert) may be using it. See helper/README.md.")

    lookup = load_lookup(cfg)
    uploader = Uploader(cfg)
    members = Members(os.path.dirname(os.path.abspath(a.config)), uploader.clublog.get("api_key", ""), uploader.clublog.get("token", ""))

    origins = DEFAULT_ORIGINS + a.allow_origin + [f"http://127.0.0.1:{a.port}", f"http://localhost:{a.port}"]
    server = ThreadingHTTPServer(("127.0.0.1", a.port), make_handler(rig, origins, wsjtx, lookup, uploader, a.app_dir, members))
    where = {"demo": "simulated radio", "none": "no radio (WSJT-X only)"}.get(
        a.backend, f"{a.backend} at {a.rig_host}:{port}")
    print(f"NEM Logger helper {VERSION} - {where}")
    if wsjtx:
        group = f" (multicast {a.wsjtx_multicast})" if a.wsjtx_multicast else ""
        print(f"Listening for WSJT-X logged QSOs on UDP {a.wsjtx_port}{group}")
    print(f"Callsign lookup: {lookup.service.upper() if lookup else 'off'}")
    up = [k for k, v in uploader.available().items() if v]
    print(f"Log uploads: {', '.join({'qrz': 'QRZ Logbook', 'clublog': 'Club Log', 'lotw': 'LoTW'}[x] for x in up) if up else 'off'}"
          + ("" if cfg.path and os.path.exists(cfg.path) else "   (copy config.example.ini to config.ini to set up)"))
    print(f"Logger connects to http://127.0.0.1:{a.port}   (Ctrl+C to stop)")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n73!")


if __name__ == "__main__":
    main()
