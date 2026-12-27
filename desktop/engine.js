// NEM Logger - Copyright (C) 2026 Nemury Valladares, W4NEM
// Free software under the GNU GPL v3 or later; see LICENSE. No warranty.
// NEM Logger engine - runs inside the desktop program (Windows, Linux, Mac).
// Same jobs and the same local web API as helper/rig_helper.py, so no Python is needed:
//   GET  /status  /qsos?since=N  /lookup?call=X     POST /freq  /upload
// plus serving the logger's own files. Listens on 127.0.0.1 only.
'use strict';
const http = require('http');
const net = require('net');
const dgram = require('dgram');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');

const VERSION = '2.0';
const UA = `NEMLogger/${VERSION}`;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.css': 'text/css; charset=utf-8', '.webmanifest': 'application/manifest+json' };

/* ---------------------------------------------------------------- modes */
const MODE_MAP = { USB: 'SSB', LSB: 'SSB', CW: 'CW', CWR: 'CW', 'CW-U': 'CW', 'CW-L': 'CW', 'CW-R': 'CW', FM: 'FM', FMN: 'FM', WFM: 'FM', 'FM-N': 'FM',
  DV: 'DSTAR', AM: 'AM', AMN: 'AM', 'AM-N': 'AM', RTTY: 'RTTY', RTTYR: 'RTTY', 'RTTY-L': 'RTTY', 'RTTY-U': 'RTTY', 'RTTY-R': 'RTTY',
  PKTUSB: 'DATA', PKTLSB: 'DATA', PKTFM: 'DATA', 'USB-D': 'DATA', 'LSB-D': 'DATA', 'DATA-U': 'DATA', 'DATA-L': 'DATA', 'D-USB': 'DATA', 'D-LSB': 'DATA', 'USB-D1': 'DATA', DIG: 'DATA' };
const mapMode = (raw) => { raw = String(raw || '').trim().toUpperCase(); return MODE_MAP[raw] || raw; };

/* ---------------------------------------------------------------- radio backends */
class RigctldBackend {
  constructor(host, port) { this.name = 'rigctld'; this.host = host; this.port = port; this.sock = null; this.buf = ''; this.waiters = []; }
  connect() {
    return new Promise((resolve, reject) => {
      const s = net.createConnection({ host: this.host, port: this.port });
      const fail = (e) => { s.destroy(); reject(e); };
      s.setTimeout(3000, () => fail(new Error('rigctld timed out')));
      s.once('error', fail);
      s.once('connect', () => {
        s.removeListener('error', fail); s.setTimeout(0);
        s.on('data', (d) => { this.buf += d.toString('ascii'); this.flush(); });
        s.on('error', () => this.close()); s.on('close', () => this.close());
        this.sock = s; resolve();
      });
    });
  }
  flush() {
    while (this.waiters.length) {
      const w = this.waiters[0], lines = this.buf.split('\n');
      if (lines.length - 1 < w.n) return;
      this.waiters.shift(); w.resolve(lines.slice(0, w.n).map((l) => l.trim())); this.buf = lines.slice(w.n).join('\n');
    }
  }
  close() { if (this.sock) { this.sock.destroy(); this.sock = null; } this.buf = ''; for (const w of this.waiters.splice(0)) w.reject(new Error('rigctld closed the connection')); }
  async cmd(c, n) {
    if (!this.sock) await this.connect();
    const out = await new Promise((resolve, reject) => {
      const t = setTimeout(() => { this.close(); reject(new Error('rigctld did not answer')); }, 3000);
      this.waiters.push({ n, resolve: (v) => { clearTimeout(t); resolve(v); }, reject: (e) => { clearTimeout(t); reject(e); } });
      this.sock.write(c + '\n');
    });
    if (out[0].startsWith('RPRT') && out[0] !== 'RPRT 0') throw new Error(`rigctld error ${out[0]} for '${c}'`);
    return out;
  }
  async read() { const f = await this.cmd('f', 1); const m = await this.cmd('m', 2); return [Math.round(parseFloat(f[0])), m[0]]; }
  async setFreq(hz) { await this.cmd(`F ${Math.round(hz)}`, 1); }
  async setMode(m) {   // Hamlib names; passband 0 = the radio's normal filter
    const h = HAMLIB_MODE[m];
    if (h) await this.cmd(`M ${h} 0`, 1);
  }
  async setSplit(txHz, m) {   // txHz = transmit frequency (split on), 0 = split off
    if (!txHz) return this.cmd('S 0 VFOA', 1);
    await this.cmd('S 1 VFOB', 1); await this.cmd(`I ${Math.round(txHz)}`, 1);
    const h = HAMLIB_MODE[m]; if (h) { try { await this.cmd(`X ${h} 0`, 1); } catch (e) { /* some radios can't set the TX mode separately */ } }
  }
  async readSplit() {
    if (this.noSplit) return null;
    try { const s = await this.cmd('s', 2); if (s[0] !== '1') return { split: false, tx: 0 }; const t = await this.cmd('i', 1); return { split: true, tx: Math.round(parseFloat(t[0])) || 0 }; }
    catch (e) { if (/rigctld error/.test(e.message)) this.noSplit = true; else throw e; return null; }
  }
}
const HAMLIB_MODE = { LSB: 'LSB', USB: 'USB', CW: 'CW', RTTY: 'RTTY', AM: 'AM', FM: 'FM', 'DATA-U': 'PKTUSB' };

/* flrig mode names differ per radio (CW-U on Yaesu, USB-D on Icom…): pick the first one this radio offers */
const FLRIG_MODES = {
  LSB: ['LSB'], USB: ['USB'], AM: ['AM'], FM: ['FM'],
  CW: ['CW-U', 'CW', 'CW-USB', 'CWU'],
  RTTY: ['RTTY-L', 'RTTY', 'FSK', 'RTTY-LSB'],
  'DATA-U': ['DATA-U', 'USB-D', 'USB-D1', 'D-USB', 'DATA-USB', 'PKT-U', 'PKTUSB', 'DIGU', 'DATA'],
};

class FlrigBackend {
  constructor(host, port) { this.name = 'flrig'; this.host = host; this.port = port; }
  rpc(method, params = [], all = false) {
    const val = (p) => (typeof p === 'object' && p ? `<int>${p.int}</int>` : typeof p === 'string' ? `<string>${p.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</string>` : `<double>${p}</double>`);
    const body = `<?xml version="1.0"?><methodCall><methodName>${method}</methodName><params>${params.map((p) => `<param><value>${val(p)}</value></param>`).join('')}</params></methodCall>`;
    return new Promise((resolve, reject) => {
      const req = http.request({ host: this.host, port: this.port, path: '/RPC2', method: 'POST', headers: { 'Content-Type': 'text/xml', 'Content-Length': Buffer.byteLength(body) }, timeout: 3000 }, (r) => {
        let d = ''; r.on('data', (c) => (d += c)); r.on('end', () => {
          if (/<fault>/i.test(d)) return reject(new Error('flrig error'));
          if (all) return resolve([...d.matchAll(/<value>\s*(?:<string>)?([^<]*)/gi)].map((x) => x[1].trim()).filter(Boolean));
          const m = d.match(/<value>\s*(?:<(?:string|double|int|i4)>)?([^<]*)/i); resolve(m ? m[1].trim() : '');
        });
      });
      req.on('timeout', () => req.destroy(new Error('flrig did not answer'))); req.on('error', reject); req.end(body);
    });
  }
  async read() { return [Math.round(parseFloat(await this.rpc('rig.get_vfo'))), await this.rpc('rig.get_mode')]; }
  async setFreq(hz) { await this.rpc('rig.set_frequency', [Math.round(Number(hz))]); }
  async setMode(m) {
    if (!this.modes || !this.modes.length) { try { this.modes = (await this.rpc('rig.get_modes', [], true)).map((x) => x.toUpperCase()); } catch (e) { this.modes = []; } }
    const want = FLRIG_MODES[m] || [], pick = want.find((x) => this.modes.includes(x)) || (this.modes.length ? null : want[0]);
    if (pick) await this.rpc('rig.set_mode', [pick]);
    this.lastPick = pick || '';
  }
  async confirmMode() {   // flrig can re-send its older copy of the mode with a frequency change: read it back, set it again if needed
    const want = (this.lastPick || '').toUpperCase(); if (!want) return true;
    for (let i = 0; i < 4; i++) {
      await new Promise((r) => setTimeout(r, 350));
      let cur = ''; try { cur = String(await this.rpc('rig.get_mode')).toUpperCase(); } catch (e) { return false; }
      if (cur === want) return true;
      await this.rpc('rig.set_mode', [this.lastPick]);
    }
    return false;
  }
  async setSplit(txHz, m) {
    if (!txHz) return this.rpc('rig.set_split', [{ int: 0 }]);
    await this.rpc('rig.set_vfoB', [Math.round(txHz)]);
    if (this.modes && this.modes.length) { const pick = (FLRIG_MODES[m] || []).find((x) => this.modes.includes(x)); if (pick) { try { await this.rpc('rig.set_modeB', [pick]); } catch (e) { /* older flrig */ } } }
    await this.rpc('rig.set_split', [{ int: 1 }]);
  }
  async readSplit() {
    if (this.noSplit) return null;
    try { const sp = parseInt(await this.rpc('rig.get_split'), 10); if (sp !== 1) return { split: false, tx: 0 }; return { split: true, tx: Math.round(parseFloat(await this.rpc('rig.get_vfoB'))) || 0 }; }
    catch (e) { if (/flrig error/.test(e.message)) this.noSplit = true; else throw e; return null; }
  }
  close() { this.modes = null; this.noSplit = false; }
}

class NoRigBackend { constructor() { this.name = 'none'; } async read() { throw new Error('no rig backend'); } async setFreq() { throw new Error('rig control is off'); } close() {} }

class DemoBackend {
  constructor() { this.name = 'demo'; this.hz = 14074000; this.mode = 'PKTUSB'; }
  async read() { return [this.hz, this.mode]; }
  async setFreq(hz) { this.hz = Math.round(hz); if (!this.set) this.mode = this.hz % 1e6 < 70000 ? 'CW' : 'USB'; this.set = false; }
  async setMode(m) { this.mode = { 'DATA-U': 'PKTUSB' }[m] || m; this.set = true; }
  async setSplit(txHz) { this.split = !!txHz; this.tx = Math.round(txHz || 0); }
  async readSplit() { return { split: !!this.split, tx: this.tx || 0 }; }
  close() {}
}

/* ---------------------------------------------------------------- WSJT-X */
const WSJTX_MAGIC = 0xadbccbda;
function readUtf8(buf, pos) {
  const n = buf.readUInt32BE(pos); pos += 4;
  if (n === 0xffffffff) return ['', pos];
  return [buf.slice(pos, pos + n).toString('utf8'), pos + n];
}
function decodeWsjtx(buf) {
  if (buf.length >= 12 && buf.readUInt32BE(0) === WSJTX_MAGIC) {
    if (buf.readUInt32BE(8) !== 12) return null;          // only "Logged ADIF"
    let [, pos] = readUtf8(buf, 12); const [adif] = readUtf8(buf, pos);
    return /<eor>/i.test(adif) ? adif : null;
  }
  const t = buf.toString('utf8'); return /<eor>/i.test(t) ? t : null;   // plain ADIF text
}

/* ---------------------------------------------------------------- tiny XML helpers (QRZ / HamQTH answers) */
const xmlBlock = (xml, tag) => { const m = xml.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'i')); return m ? m[1] : null; };
const xmlFields = (block) => {
  const o = {}; if (!block) return o;
  for (const m of block.matchAll(/<([A-Za-z_][\w]*)(?:\s[^>]*)?>([^<]*)<\/\1>/g)) o[m[1].toLowerCase()] = decodeEnt(m[2].trim());
  return o;
};
const decodeEnt = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const nice = (s) => { s = String(s || '').trim(); return s && s === s.toUpperCase() ? s.toLowerCase().replace(/\b\w/g, (m) => m.toUpperCase()) : s; };

class CallsignLookup {
  constructor(service, user, pass) {
    this.service = service; this.user = user; this.pass = pass; this.key = null; this.cache = new Map(); this.busy = Promise.resolve();
    this.url = process.env.NEM_LOOKUP_BASE || (service === 'qrz' ? 'https://xmldata.qrz.com/xml/current/' : 'https://www.hamqth.com/xml.php');
  }
  async get(params) {
    const r = await fetch(this.url + '?' + new URLSearchParams(params), { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(8000) });
    return r.text();
  }
  async login() {
    if (this.service === 'qrz') {
      const s = xmlFields(xmlBlock(await this.get({ username: this.user, password: this.pass, agent: 'NEMLogger' }), 'Session'));
      if (!s.key) throw new Error('QRZ login failed: ' + (s.error || 'no session key'));
      this.key = s.key;
    } else {
      const s = xmlFields(xmlBlock(await this.get({ u: this.user, p: this.pass }), 'session'));
      if (!s.session_id) throw new Error('HamQTH login failed: ' + (s.error || 'no session id'));
      this.key = s.session_id;
    }
  }
  async query(c) {
    if (this.service === 'qrz') {
      const x = await this.get({ s: this.key, callsign: c }); const s = xmlFields(xmlBlock(x, 'Session')); const r = xmlFields(xmlBlock(x, 'Callsign'));
      const err = s.error || '';
      if (!s.key || /session|timeout/i.test(err)) return ['session'];
      if (!r.call) return [err || 'not found'];
      const note = /subscri/i.test(s.message || '') ? 'QRZ sent limited data (needs an XML subscription)' : '';
      return [null, { note, call: r.call.toUpperCase(), name: nice(r.nickname || (r.fname || '').split(' ')[0]), fullname: nice([r.fname, r.name].filter(Boolean).join(' ')),
        city: nice(r.addr2), state: (r.state || '').toUpperCase(), county: nice(r.county), country: r.country || '', grid: r.grid || '', dxcc: r.dxcc || '',
        cq: r.cqzone || '', itu: r.ituzone || '', lat: r.lat || '', lon: r.lon || '', lotw: (r.lotw || '').toUpperCase(), eqsl: (r.eqsl || '').toUpperCase() }];
    }
    const x = await this.get({ id: this.key, callsign: c, prg: 'NEMLogger' }); const err = xmlFields(xmlBlock(x, 'session')).error || ''; const r = xmlFields(xmlBlock(x, 'search'));
    if (/session|expired/i.test(err)) return ['session'];
    if (!r.callsign) return [err || 'not found'];
    return [null, { call: r.callsign.toUpperCase(), name: nice(r.nick || (r.adr_name || '').split(' ')[0]), fullname: nice(r.adr_name), city: nice(r.qth || r.adr_city),
      state: (r.us_state || '').toUpperCase(), county: nice(r.us_county), country: r.country || '', grid: r.grid || '', dxcc: r.adif || '', cq: r.cq || '', itu: r.itu || '',
      lat: r.latitude || '', lon: r.longitude || '', lotw: (r.lotw || '').toUpperCase(), eqsl: (r.eqsl || '').toUpperCase() }];
  }
  lookup(call) {
    const run = async () => {
      call = String(call || '').trim().toUpperCase();
      if (!/^[A-Z0-9/]{3,15}$/.test(call)) return { found: false, error: 'not a callsign' };
      const hit = this.cache.get(call); if (hit && Date.now() - hit.t < 6 * 3600e3) return hit.v;
      const tries = [call, ...(call.includes('/') ? [call.split('/').reduce((a, b) => (b.length > a.length ? b : a), '')] : [])];
      let res = { found: false, error: 'not found' };
      for (const c of tries) {
        let err, data;
        for (let n = 0; n < 2; n++) {
          if (!this.key) await this.login();
          [err, data] = await this.query(c);
          if (err === 'session' && n === 0) { this.key = null; continue; }
          break;
        }
        if (data) {
          res = { found: true, source: this.service, ...data };
          const extra = call.split('/').filter((x) => x && x !== c);
          if (c !== call && extra.some((x) => !['P', 'M', 'QRP', 'A', 'PORT'].includes(x))) {
            for (const k of ['city', 'state', 'county', 'country', 'grid', 'dxcc', 'cq', 'itu', 'lat', 'lon']) res[k] = '';
            res.note = 'operating away from home - location not filled';
          }
          break;
        }
        res = { found: false, error: err };
      }
      this.cache.set(call, { t: Date.now(), v: res });
      return res;
    };
    const p = this.busy.then(run, run); this.busy = p.catch(() => {}); return p;
  }
}

/* ---------------------------------------------------------------- uploads */
const TQSL_CODES = { 0: [true, null], 8: [true, 'all QSOs were already uploaded (duplicates)'], 9: [true, 'some QSOs were duplicates'], 1: [false, 'cancelled'],
  2: [false, 'rejected by LoTW'], 3: [false, 'unexpected response from LoTW'], 4: [false, 'TQSL error'], 5: [false, 'TQSLlib error'], 6: [false, 'TQSL could not open the log file'],
  7: [false, 'TQSL could not write a file'], 10: [false, 'TQSL command error'], 11: [false, 'could not reach LoTW'] };
const ADIF_HEAD = '<ADIF_VER:5>3.1.4 <PROGRAMID:10>NEM Logger <EOH>\n';
const CL_DENIED = 'Club Log refused the login (403). Check your Club Log email, app password, callsign and API key in Settings → Logbook uploads. Automatic Club Log uploads are paused until you change them, so Club Log does not block your internet connection.';
const CL_TOKEN_DENIED = 'Club Log did not accept the token (401). Create a new token at clublog.org → Settings → API (leave Test mode unticked) and paste it in Settings → Logbook uploads. Automatic Club Log uploads are paused until you change it.';
const CL_TEST_MODE = 'This is a Club Log test-mode token: Club Log checked the QSO but stored nothing. Create a token with Test mode unticked at clublog.org → Settings → API.';
const clean = (t) => String(t || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
// TQSL keeps its station locations in station_data (same folder rules as TQSL itself)
function tqslDir() {
  if (process.env.TQSLDIR) return process.env.TQSLDIR;
  if (process.platform === 'win32') return path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'TrustedQSL');
  if (process.platform === 'darwin') {   // TQSL for Mac keeps its settings here; older versions used ~/.tqsl
    const lib = path.join(os.homedir(), 'Library', 'Application Support', 'TrustedQSL');
    if (fs.existsSync(lib) || !fs.existsSync(path.join(os.homedir(), '.tqsl'))) return lib;
  }
  return path.join(os.homedir(), '.tqsl');
}
function tqslLocations() {   // null when the file can't be read (then TQSL itself decides)
  try {
    const x = fs.readFileSync(path.join(tqslDir(), 'station_data'), 'utf8');
    const dec = (t) => t.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
    return [...x.matchAll(/<StationData\b[^>]*?\bname\s*=\s*"([^"]*)"/g)].map((m) => dec(m[1]));
  } catch (_) { return null; }
}

function findOnPath(name) {
  const exts = process.platform === 'win32' ? ['.exe', '.cmd', ''] : [''];
  for (const dir of (process.env.PATH || '').split(path.delimiter)) for (const e of exts) {
    const p = path.join(dir, name + e); try { if (fs.statSync(p).isFile()) return p; } catch (_) {}
  }
  return null;
}

class Uploader {
  constructor(cfg) {
    this.qrz = cfg.qrz || {}; this.clublog = cfg.clublog || {}; this.lotw = cfg.lotw || {}; this.busy = Promise.resolve();
    this.qrzUrl = process.env.NEM_QRZ_LOGBOOK_URL || 'https://logbook.qrz.com/api';
    this.clBase = process.env.NEM_CLUBLOG_BASE || 'https://clublog.org/';
    this.clApi = process.env.NEM_CLUBLOG_API || 'https://clublog.org/api/v1';
  }
  tqslPath() {
    const p = String(this.lotw.tqsl || '').trim();
    if (p) return fs.existsSync(p) ? p : findOnPath(p);
    const cands = process.platform === 'win32'
      ? [path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'TrustedQSL', 'tqsl.exe'), path.join(process.env.ProgramFiles || 'C:\\Program Files', 'TrustedQSL', 'tqsl.exe')]
      : ['/Applications/TrustedQSL/tqsl.app/Contents/MacOS/tqsl', '/Applications/tqsl.app/Contents/MacOS/tqsl', path.join(os.homedir(), 'Applications', 'TrustedQSL', 'tqsl.app', 'Contents', 'MacOS', 'tqsl'), '/opt/homebrew/bin/tqsl', '/usr/bin/tqsl', '/usr/local/bin/tqsl'];
    return findOnPath('tqsl') || cands.find((c) => fs.existsSync(c)) || null;
  }
  available() {
    return { qrz: !!this.qrz.api_key, clublog: !!this.clublog.callsign && (!!String(this.clublog.token || '').trim() || ['email', 'app_password', 'api_key'].every((k) => this.clublog[k])),
      lotw: !!this.lotw.station_location && !!this.tqslPath() };
  }
  async post(url, body, headers = {}, timeoutMs = 30000) {
    const r = await fetch(url, { method: 'POST', body, headers: { 'User-Agent': UA, ...headers }, signal: AbortSignal.timeout(timeoutMs) });
    return [r.status, await r.text()];
  }
  async uploadQrz(records) {
    const out = [];
    for (let i = 0; i < records.length; i++) {
      const rec = records[i];
      try {
        const [code, text] = await this.post(this.qrzUrl, new URLSearchParams({ KEY: this.qrz.api_key, ACTION: 'INSERT', OPTION: 'REPLACE', ADIF: rec.adif }));
        const res = Object.fromEntries(new URLSearchParams(text.trim()));
        if (['OK', 'REPLACE'].includes(res.RESULT)) out.push({ id: rec.id, ok: true, logid: res.LOGID || '' });
        else if (/duplicate/i.test(res.REASON || '')) out.push({ id: rec.id, ok: true, dup: true });
        else {
          const reason = res.REASON || text.trim().slice(0, 200) || `HTTP ${code}`;
          out.push({ id: rec.id, ok: false, error: reason });
          if (/invalid api key|auth|subscription/i.test(reason)) { for (const r of records.slice(i + 1)) out.push({ id: r.id, ok: false, error: reason }); break; }
        }
      } catch (e) { out.push({ id: rec.id, ok: false, error: e.message }); }
      await new Promise((r) => setTimeout(r, 150));
    }
    return out;
  }
  // Club Log's REST API: one personal token (Settings → API on clublog.org), no app key
  async uploadClublogRest(records, opts = {}) {
    const token = String(this.clublog.token || '').trim(), call = String(this.clublog.callsign || '').trim().toUpperCase();
    const fail = (error) => records.map((r) => ({ id: r.id, ok: false, error }));
    if (this.clDenied === token && opts.auto) return fail(CL_TOKEN_DENIED);
    const head = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json' };
    const one = (r, j) => {   // one result object from Club Log -> our result
      const st = String(j.status || '').toLowerCase();
      if (j.test_mode) return { id: r.id, ok: false, error: CL_TEST_MODE };
      if (st === 'created' || st === 'duplicate' || st === 'updated') return { id: r.id, ok: true, dup: st === 'duplicate', note: j.warning || '' };
      return { id: r.id, ok: false, error: clean(j.message || j.error || st || 'rejected by Club Log').slice(0, 200) };
    };
    const out = [];
    try {
      for (let i = 0; i < records.length; i += 100) {
        const chunk = records.slice(i, i + 100), single = records.length === 1;
        const body = single ? { call, adif: chunk[0].adif } : { qsos: chunk.map((r) => ({ call, adif: r.adif })) };
        const r = await fetch(this.clApi + (single ? '/qso' : '/qso/batch'), { method: 'POST', headers: { 'User-Agent': UA, ...head }, body: JSON.stringify(body), signal: AbortSignal.timeout(60000) });
        let j = {}; const text = await r.text(); try { j = JSON.parse(text); } catch (_) { j = { message: text }; }
        if (r.status === 401) { this.clDenied = token; return [...out, ...fail(CL_TOKEN_DENIED).slice(out.length)]; }
        if (r.status === 403) return [...out, ...records.slice(i).map((x) => ({ id: x.id, ok: false, error: `Club Log: the callsign ${call} isn't on the Club Log account that owns this token. Check Club Log callsign in Settings → Logbook uploads.` }))];
        if (r.status === 429) return [...out, ...records.slice(i).map((x) => ({ id: x.id, ok: false, error: `Club Log is limiting uploads right now; try again in ${r.headers.get('retry-after') || 'a few'} seconds.` }))];
        if (r.status >= 500) return [...out, ...records.slice(i).map((x) => ({ id: x.id, ok: false, error: `Club Log server error (${r.status}); try again later.` }))];
        this.clDenied = null;
        if (single) out.push(r.status === 422 ? { id: chunk[0].id, ok: false, error: clean(j.message || 'rejected by Club Log').slice(0, 200) } : one(chunk[0], j));
        else if (r.status === 422 || !Array.isArray(j.results)) {   // Club Log turned the whole batch down (often one bad QSO): send these one at a time so the good ones go through
          for (const x of chunk) {
            const r1 = await fetch(this.clApi + '/qso', { method: 'POST', headers: { 'User-Agent': UA, ...head }, body: JSON.stringify({ call, adif: x.adif }), signal: AbortSignal.timeout(60000) });
            let j1 = {}; const t1 = await r1.text(); try { j1 = JSON.parse(t1); } catch (_) { j1 = { message: t1 }; }
            if (r1.status === 401 || r1.status === 403 || r1.status === 429 || r1.status >= 500) { out.push(...chunk.slice(chunk.indexOf(x)).map((y) => ({ id: y.id, ok: false, error: clean(j1.message || `HTTP ${r1.status}`).slice(0, 200) }))); break; }
            out.push(r1.status === 422 ? { id: x.id, ok: false, error: clean(j1.message || 'rejected by Club Log').slice(0, 200) } : one(x, j1));
            await new Promise((res) => setTimeout(res, 150));
          }
        }
        else chunk.forEach((x, k) => out.push(one(x, j.results[k] || {})));
      }
      return out;
    } catch (e) { return [...out, ...records.slice(out.length).map((x) => ({ id: x.id, ok: false, error: e.name === 'TimeoutError' ? 'Club Log did not answer' : e.message }))]; }
  }
  async uploadClublog(records, opts = {}) {
    if (String(this.clublog.token || '').trim()) return this.uploadClublogRest(records, opts);
    const c = this.clublog, auth = { email: String(c.email).trim(), password: c.app_password, callsign: String(c.callsign).trim().toUpperCase(), api: String(c.api_key).trim() };
    const key = JSON.stringify(auth), fail = (error) => records.map((r) => ({ id: r.id, ok: false, error }));
    // Club Log firewalls an internet address that keeps sending a bad login, so after a 403
    // automatic uploads stop until the settings change; a click on Upload still tries once.
    if (this.clDenied === key && opts.auto) return fail(CL_DENIED);
    const bad = (code, text) => { if (code === 403) { this.clDenied = key; return CL_DENIED; } return clean(text).slice(0, 200) || `HTTP ${code}`; };
    try {
      if (records.length === 1) {
        const [code, text] = await this.post(this.clBase + 'realtime.php', new URLSearchParams({ ...auth, adif: records[0].adif }));
        if (code === 200) this.clDenied = null;
        return code === 200 ? [{ id: records[0].id, ok: true, dup: /dupe/i.test(text) }] : [{ id: records[0].id, ok: false, error: bad(code, text) }];
      }
      const fd = new FormData();
      for (const [k, v] of Object.entries(auth)) fd.append(k, v);
      fd.append('file', new Blob([ADIF_HEAD + records.map((r) => r.adif).join('\n') + '\n'], { type: 'text/plain' }), 'nemlog.adi');
      const [code, text] = await this.post(this.clBase + 'putlogs.php', fd, {}, 120000);
      if (code === 200) this.clDenied = null;
      return code === 200 ? records.map((r) => ({ id: r.id, ok: true })) : fail(bad(code, text));
    } catch (e) { return records.map((r) => ({ id: r.id, ok: false, error: e.message })); }
  }
  async uploadLotw(records) {
    const tqsl = this.tqslPath();
    if (!tqsl) return records.map((r) => ({ id: r.id, ok: false, error: 'TQSL not found - install TQSL or set its path in Station settings' }));
    let want = String(this.lotw.station_location || '').trim(); const locs = tqslLocations();
    const exact = locs && locs.find((n) => n.trim().toLowerCase() === want.toLowerCase());
    if (exact) want = exact.trim();   // TQSL wants the name exactly as it spells it (capitals too)
    if (locs && !exact) {
      const error = locs.length
        ? `TQSL has no station location called "${want}". Your TQSL station locations: ${locs.join(', ')}. Pick one in Settings → Logbook uploads.`
        : 'TQSL has no station locations yet. Open TQSL, choose Station Location → Add, then put its name in Settings → Logbook uploads.';
      return records.map((r) => ({ id: r.id, ok: false, error }));
    }
    const file = path.join(os.tmpdir(), `nem-lotw-${crypto.randomBytes(6).toString('hex')}.adi`);
    fs.writeFileSync(file, ADIF_HEAD + records.map((r) => r.adif).join('\n') + '\n');
    const args = ['-d', '-u', '-a', 'all', '-l', want];
    if (this.lotw.certificate_password) args.push('-p', this.lotw.certificate_password);
    args.push('-x', file);
    try {
      const { code, out } = await new Promise((resolve) => {
        let out = ''; const p = spawn(tqsl, args, { windowsHide: true });
        const t = setTimeout(() => p.kill(), 600000);
        p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (out += d));
        p.on('error', (e) => { clearTimeout(t); resolve({ code: -1, out: e.message }); });
        p.on('close', (code) => { clearTimeout(t); resolve({ code, out }); });
      });
      const [ok, note] = TQSL_CODES[code] || [false, code === -1 ? 'could not start TQSL' : `TQSL exit code ${code}`];
      // the last line is only "Final Status: …"; the line before it says what actually went wrong
      const lines = out.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !/^(Final Status|TQSL Version)\b/i.test(l));
      const last = lines.pop() || '';
      const msg = ok ? note : `${note}: ${last}`.replace(/: $/, '');
      return records.map((r) => (ok ? { id: r.id, ok: true, note: msg, dup: code === 8 } : { id: r.id, ok: false, error: msg }));
    } finally { fs.rm(file, { force: true }, () => {}); }
  }
  upload(service, records, opts = {}) {
    const run = async () => {
      if (!this.available()[service]) throw new Error(`${service} upload is not set up`);
      records = (records || []).filter((r) => r && r.adif && /<eor>/i.test(r.adif)).slice(0, 2000);
      const fn = { qrz: this.uploadQrz, clublog: this.uploadClublog, lotw: this.uploadLotw }[service];
      const results = await fn.call(this, records, opts);
      this.log(`Upload to ${service}: ${results.filter((r) => r.ok).length} of ${results.length} OK`);
      return results;
    };
    const p = this.busy.then(run, run); this.busy = p.catch(() => {}); return p;   // one upload at a time
  }
}

/* ---------------------------------------------------------------- rule packs (Field Day, contests) */
const RULES_RAW = process.env.NEM_RULES_BASE || 'https://raw.githubusercontent.com/Dkill-max/ham-logger/main/rules/';
const RULE_FILES = ['arrl-fd.json', 'contests.json', 'cty.json', 'clusters.json', 'radios.json'];

/* ---------------------------------------------------------------- live log sharing (Field Day / contests) */
class ShareHub {
  constructor(dir, log) { this.dir = dir; this.log = log; this.events = new Map(); this.session = crypto.randomBytes(4).toString('hex'); }
  file(ev) { return path.join(this.dir, `share-${ev.replace(/[^A-Za-z0-9_-]/g, '_')}.json`); }
  hub(ev) {
    if (!this.events.has(ev)) {
      const h = { seq: 0, items: new Map(), stations: new Map() };
      try { const d = JSON.parse(fs.readFileSync(this.file(ev), 'utf8')); for (const q of d.items || []) { h.seq++; h.items.set(q.id, { seq: h.seq, q }); } } catch (_) {}
      this.events.set(ev, h);
    }
    return this.events.get(ev);
  }
  sync(ev, since, changes, station) {
    const h = this.hub(ev); let changed = false;
    for (const c of (changes || []).slice(0, 5000)) {
      if (!c || typeof c.id !== 'string' || c.id.length > 40) continue;
      const prev = h.items.get(c.id);
      if (prev && (prev.q.mod || 0) >= (c.mod || 0)) continue;
      h.seq++; h.items.set(c.id, { seq: h.seq, q: { ...c, event: ev } }); changed = true;
    }
    if (station && station.name) h.stations.set(String(station.name).slice(0, 40), { name: String(station.name).slice(0, 40), op: String(station.op || '').slice(0, 15), count: +station.count || 0, seen: Date.now() });
    if (changed) { clearTimeout(this.saveT); this.saveT = setTimeout(() => this.save(ev), 1000); }
    const out = [...h.items.values()].filter((x) => x.seq > (+since || 0)).map((x) => x.q);
    return { session: this.session, seq: h.seq, changes: out, stations: [...h.stations.values()].filter((s) => Date.now() - s.seen < 120000) };
  }
  save(ev) { try { const h = this.hub(ev); fs.writeFileSync(this.file(ev), JSON.stringify({ items: [...h.items.values()].map((x) => x.q) })); } catch (e) { this.log('share save failed: ' + e.message); } }
}
const lanAddresses = () => Object.values(os.networkInterfaces()).flat().filter((a) => a && a.family === 'IPv4' && !a.internal).map((a) => a.address);
const keyOk = (a, b) => { const x = Buffer.from(String(a || '')), y = Buffer.from(String(b || '')); return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y); };

/* ---------------------------------------------------------------- the engine */
/* ---------- DX cluster (telnet) ---------- */
const SPOT_RE = /^DX de\s+([A-Z0-9/#-]+?)[-#]*:?\s+(\d{3,6}(?:\.\d+)?)\s+([A-Z0-9/]{3,})\s+(.*?)\s*(\d{4})Z/i;
const cleanLine = (s) => s.replace(/\xff[\xfb-\xfe][\s\S]|\xff[^\xfb-\xfe]/g, '').replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '');
class Cluster {
  constructor(log) { this.log = log; this.sock = null; this.cfg = { host: '', port: 23, call: '', on: false }; this.spots = []; this.seq = 0; this.lines = []; this.lseq = 0; this.state = 'off'; this.error = ''; this.timer = null; this.loggedIn = false; this.buf = ''; }
  status() { return { state: this.state, error: this.error, host: this.cfg.host, port: this.cfg.port, call: this.cfg.call, seq: this.seq, lseq: this.lseq }; }
  config(c) {
    const host = String(c.host || '').trim(), port = parseInt(c.port, 10) || 23, call = String(c.call || '').trim().toUpperCase();
    if (c.on && !/^[A-Za-z0-9.-]{1,253}$/.test(host)) throw new Error('enter a cluster address');
    if (c.on && !(port > 0 && port < 65536)) throw new Error('enter a port between 1 and 65535');
    if (c.on && !/^[A-Z0-9/]{3,12}$/.test(call)) throw new Error('enter your callsign to log in');
    const same = this.cfg.on && c.on && host === this.cfg.host && port === this.cfg.port && call === this.cfg.call && this.sock;
    this.cfg = { host, port, call, on: !!c.on };
    if (same) return this.status();
    this.close(); if (this.cfg.on) this.connect(); else this.state = 'off';
    return this.status();
  }
  close() { clearTimeout(this.timer); this.timer = null; if (this.sock) { this.sock.removeAllListeners(); this.sock.on('error', () => {}); this.sock.destroy(); this.sock = null; } this.loggedIn = false; this.buf = ''; }
  addLine(t) { this.lseq++; this.lines.push({ seq: this.lseq, t }); if (this.lines.length > 300) this.lines.splice(0, this.lines.length - 300); }
  connect() {
    const { host, port, call } = this.cfg; this.state = 'connecting'; this.error = '';
    const sock = net.connect({ host, port }); this.sock = sock; sock.setEncoding('latin1'); sock.setKeepAlive(true, 60000);
    const login = () => { if (!this.loggedIn && this.sock === sock) { this.loggedIn = true; sock.write(call + '\r\n'); this.log(`cluster: logged in to ${host}:${port} as ${call}`); } };
    const t0 = setTimeout(() => { if (this.sock === sock && sock.readyState !== 'open') { this.error = `no answer from ${host}:${port}`; sock.destroy(); } }, 15000);
    sock.on('connect', () => { clearTimeout(t0); this.state = 'connected'; this.addLine(`*** connected to ${host}:${port}`); this.timer = setTimeout(login, 5000); });
    sock.on('data', (d) => {
      this.buf += d; const parts = this.buf.split(/\r?\n|\r/); this.buf = parts.pop();
      for (const raw of parts) { const t = cleanLine(raw).trimEnd(); if (!t) continue; this.addLine(t); this.parse(t); }
      const tail = cleanLine(this.buf);
      if (!this.loggedIn && /(login|call(sign)?)[^:]{0,20}:\s*$/i.test(tail)) { clearTimeout(this.timer); login(); }
      if (this.buf.length > 4096) this.buf = '';
    });
    const down = (why) => {
      if (this.sock !== sock) return; clearTimeout(t0); this.sock = null; this.loggedIn = false;
      this.state = 'error'; this.error = this.error || why; this.addLine(`*** disconnected: ${this.error}`);
      if (this.cfg.on) this.timer = setTimeout(() => { if (this.cfg.on && !this.sock) this.connect(); }, 30000);
    };
    sock.on('error', (e) => { this.error = e.code === 'ENOTFOUND' ? `can't find ${host}` : e.code === 'ECONNREFUSED' ? `${host}:${port} refused the connection` : e.message; });
    sock.on('close', () => down('connection closed'));
  }
  parse(t) {
    const m = t.match(SPOT_RE); if (!m) return;
    const freq = parseFloat(m[2]); if (!(freq >= 1800 && freq <= 1300000)) return;
    this.seq++; this.spots.push({ seq: this.seq, de: m[1].toUpperCase().replace(/[-#]+$/, ''), freq, call: m[3].toUpperCase(), comment: m[4].trim().slice(0, 40), time: m[5], at: Date.now() });
    if (this.spots.length > 500) this.spots.splice(0, this.spots.length - 500);
  }
  send(cmd) {
    cmd = String(cmd || '').replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 120);
    if (!cmd) throw new Error('nothing to send');
    if (!this.sock || this.state !== 'connected') throw new Error('not connected to a cluster');
    this.sock.write(cmd + '\r\n'); this.addLine('> ' + cmd);
  }
  spot(b) {
    const call = String(b.call || '').trim().toUpperCase(), freq = parseFloat(b.freq), comment = String(b.comment || '').replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 30);
    if (!/^[A-Z0-9/]{3,15}$/.test(call)) throw new Error('enter a valid callsign to spot');
    if (!(freq >= 1800 && freq <= 1300000)) throw new Error('enter the frequency in kHz, like 14023.0');
    this.send(`DX ${freq.toFixed(1)} ${call} ${comment}`.trim());
  }
}

/* ---------- propagation: N0NBH solar data (hamqsl.com), NOAA SWPC as a fallback ---------- */
async function fetchProp() {
  const out = { source: '', updated: '', sfi: null, ssn: null, a: null, k: null, xray: '', geomag: '', noise: '', bands: [] };
  try {
    const r = await fetch('https://www.hamqsl.com/solarxml.php', { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15000) });
    if (r.ok) {
      const x = await r.text(), g = (t) => { const v = xmlBlock(x, t); return v == null ? null : decodeEnt(v).trim(); }, num = (t) => { const v = parseFloat(g(t)); return isFinite(v) ? v : null; };
      Object.assign(out, { source: 'N0NBH (hamqsl.com)', updated: g('updated') || '', sfi: num('solarflux'), ssn: num('sunspots'), a: num('aindex'), k: num('kindex'), xray: g('xray') || '', geomag: g('geomagfield') || '', noise: g('signalnoise') || '' });
      const cc = xmlBlock(x, 'calculatedconditions') || '', re = /<band\s+name="([^"]+)"\s+time="([^"]+)"\s*>([^<]*)<\/band>/gi; let m; const b = {};
      while ((m = re.exec(cc))) { (b[m[1]] = b[m[1]] || { name: m[1] })[m[2].toLowerCase()] = m[3].trim(); }
      out.bands = Object.values(b);
      if (out.sfi != null) return out;
    }
  } catch (_) {}
  try {
    const [f, k] = await Promise.all([
      fetch('https://services.swpc.noaa.gov/json/f107_cm_flux.json', { signal: AbortSignal.timeout(15000) }).then((r) => r.json()),
      fetch('https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json', { signal: AbortSignal.timeout(15000) }).then((r) => r.json())]);
    const fl = (Array.isArray(f) ? f : []).filter((x) => x && x.flux).sort((a, b) => String(b.time_tag).localeCompare(String(a.time_tag)))[0];
    const last = Array.isArray(k) ? k[k.length - 1] : null;
    Object.assign(out, { source: 'NOAA SWPC', updated: (fl && fl.time_tag) || '', sfi: fl ? Math.round(+fl.flux) : null,
      k: last ? (Array.isArray(last) ? parseFloat(last[1]) : parseFloat(last.Kp ?? last.kp_index)) : null, a: last ? (Array.isArray(last) ? parseFloat(last[2]) : parseFloat(last.a_running)) : null });
  } catch (e) { out.error = 'Solar data could not be loaded. Check the internet connection.'; }
  return out;
}

/* ---------- POTA: active spots, self-spots and spotting hunted activators (api.pota.app) ---------- */
const POTA_API = process.env.NEM_POTA_BASE || 'https://api.pota.app/';
const POTA_CALL = /^[A-Z0-9]{1,3}[0-9][A-Z0-9]{0,5}(\/[A-Z0-9]{1,4})?$/, POTA_REF = /^[A-Z0-9]{1,4}-[0-9]{4,5}$/;
class Pota {
  constructor(log) { this.log = log; this.cache = null; this.at = 0; this.lastPost = 0; }
  async spots(fresh) {
    if (this.cache && !fresh && Date.now() - this.at < 30000) return this.cache;
    const r = await fetch(POTA_API + 'spot/activator', { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error(`POTA answered ${r.status}`);
    const j = await r.json(); this.cache = Array.isArray(j) ? j : []; this.at = Date.now(); return this.cache;
  }
  async parks(q) {
    const n = ['s', 'w', 'n', 'e'].map((k) => parseFloat(q.get(k)));
    if (n.some((x) => !isFinite(x)) || n[0] < -90 || n[2] > 90 || n[2] - n[0] > 6 || n[3] - n[1] > 8) throw new Error('bad area');
    const r = await fetch(POTA_API + `park/grids/${n.map((x) => x.toFixed(3)).join('/')}/0`, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error(`POTA answered ${r.status}`);
    const j = await r.json();
    return (j.features || []).map((f) => ({ ref: f.properties && f.properties.reference, name: f.properties && f.properties.name, lon: f.geometry && f.geometry.coordinates[0], lat: f.geometry && f.geometry.coordinates[1] })).filter((x) => x.ref && isFinite(x.lat));
  }
  async spot(b) {
    const activator = String(b.activator || '').trim().toUpperCase(), spotter = String(b.spotter || '').trim().toUpperCase(), reference = String(b.reference || '').trim().toUpperCase();
    const frequency = Number(b.frequency), mode = String(b.mode || '').trim().toUpperCase().slice(0, 12), comments = String(b.comments || '').replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 100);
    if (!POTA_CALL.test(activator)) throw new Error('enter the activator\'s callsign');
    if (!POTA_CALL.test(spotter)) throw new Error('set your callsign in Station settings first');
    if (!POTA_REF.test(reference)) throw new Error('enter a park reference like US-1234');
    if (!(frequency >= 1800 && frequency <= 1300000)) throw new Error('enter the frequency in kHz, like 14062');
    const wait = 15000 - (Date.now() - this.lastPost); if (wait > 0) throw new Error(`wait ${Math.ceil(wait / 1000)} s between spots`);
    this.lastPost = Date.now();
    const r = await fetch(POTA_API + 'spot/', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': UA },
      body: JSON.stringify({ activator, spotter, frequency: String(frequency), reference, mode, source: 'NEM Logger', comments }), signal: AbortSignal.timeout(15000) });
    const text = (await r.text()).slice(0, 300);
    if (!r.ok) throw new Error(`POTA did not take the spot (${r.status}${text ? ': ' + text.replace(/<[^>]*>/g, '').trim().slice(0, 120) : ''})`);
    this.cache = null; this.log(`POTA spot: ${activator} at ${reference} on ${frequency} by ${spotter}`);
    return { ok: true };
  }
}

/* ---------------------------------------------------------------- member badges
   LoTW: ARRL's public user list (call, date of last upload), downloaded once a day.
   Club Log: watch.php, needs the user's Club Log API key; cached for a day; stops at the first 403 as Club Log asks. */
/* Club Log's users file: a zip (or gzip / plain JSON) of every callsign Club Log knows, with OQRS and last upload where held */
function unpackText(buf) {
  if (buf[0] === 0x50 && buf[1] === 0x4b) {   // zip: walk the central directory, take the (first) .json entry
    const zlib = require('zlib');
    let e = buf.length - 22; while (e >= 0 && buf.readUInt32LE(e) !== 0x06054b50) e--;
    if (e < 0) throw new Error('bad zip');
    const n = buf.readUInt16LE(e + 10); let o = buf.readUInt32LE(e + 16);
    for (let i = 0; i < n; i++) {
      if (buf.readUInt32LE(o) !== 0x02014b50) break;
      const meth = buf.readUInt16LE(o + 10), cs = buf.readUInt32LE(o + 20), nl = buf.readUInt16LE(o + 28), el = buf.readUInt16LE(o + 30), cl = buf.readUInt16LE(o + 32), lo = buf.readUInt32LE(o + 42);
      const name = buf.toString('utf8', o + 46, o + 46 + nl); o += 46 + nl + el + cl;
      if (n > 1 && !/\.json$/i.test(name)) continue;
      const ds = lo + 30 + buf.readUInt16LE(lo + 26) + buf.readUInt16LE(lo + 28), data = buf.subarray(ds, ds + cs);
      return (meth === 8 ? zlib.inflateRawSync(data) : data).toString('utf8');
    }
    throw new Error('no JSON in the zip');
  }
  if (buf[0] === 0x1f && buf[1] === 0x8b) return require('zlib').gunzipSync(buf).toString('utf8');
  return buf.toString('utf8');
}
function parseClUsers(j) {   // tolerant: {CALL: {...}}, [{call: ...}], or either one wrapped in another object
  const m = new Map(), low = (o) => { const r = {}; for (const k in o) r[k.toLowerCase().replace(/[_-]/g, '')] = o[k]; return r; };
  const put = (call, o) => {
    if (!call || typeof call !== 'string') return; const x = low(o || {});
    const lu = String(x.lastupload || x.lastuploaddate || '').slice(0, 10), oq = x.oqrs ?? x.hasoqrs;
    m.set(call.trim().toUpperCase(), { oqrs: oq === true || oq === 1 || /^(1|y|yes|true)$/i.test(String(oq ?? '')), last_upload: /^\d{4}-\d\d-\d\d$/.test(lu) ? lu : '' });
  };
  const walk = (v, d) => {
    if (d > 3 || !v) return;
    if (Array.isArray(v)) { for (const e of v) { if (e && typeof e === 'object' && !Array.isArray(e)) put(e.call || e.callsign || e.Call || e.Callsign, e); else if (Array.isArray(e) && typeof e[0] === 'string') put(e[0], {}); } return; }
    if (typeof v !== 'object') return;
    const ks = Object.keys(v);
    if (ks.length && ks.some((k) => /\d/.test(k)) && ks.every((k) => /^[A-Z0-9/]+$/i.test(k) && v[k] && typeof v[k] === 'object' && !Array.isArray(v[k]))) { for (const k of ks) put(k, v[k]); return; }
    for (const k of ks) walk(v[k], d + 1);
  };
  walk(j, 0); return m;
}

class Members {
  constructor(dataDir, log = () => {}) {
    this.file = path.join(dataDir, 'lotw-user-activity.csv'); this.log = log;
    this.url = process.env.NEM_LOTW_URL || 'https://lotw.arrl.org/lotw-user-activity.csv';
    this.clBase = (process.env.NEM_CLUBLOG_BASE || 'https://clublog.org/').replace(/\/?$/, '/');
    this.lotw = null; this.lotwAt = 0; this.loading = null; this.tried = 0; this.cl = new Map(); this.clStop = false;
    this.clApi = (process.env.NEM_CLUBLOG_API || 'https://clublog.org/api/v1').replace(/\/$/, '');
    this.clFile = path.join(dataDir, 'clublog-users.json'); this.clUsers = null; this.clUsersAt = 0; this.clTried = 0; this.clLoading = null; this.clDenied = '';
  }
  async loadClUsers(token) {   // once a day with the operator's own Club Log token, as Club Log asks (no per-callsign lookups)
    const day = 24 * 3600e3;
    if (this.clUsers && Date.now() - this.clUsersAt < day) return;
    if (this.clLoading) return this.clLoading;
    this.clLoading = (async () => {
      let st = null; try { st = fs.statSync(this.clFile); } catch (e) { /* none yet */ }
      const fromFile = () => { this.clUsers = parseClUsers(JSON.parse(fs.readFileSync(this.clFile, 'utf8'))); };
      if (st && Date.now() - st.mtimeMs < day) { if (!this.clUsers) { fromFile(); this.clUsersAt = st.mtimeMs; } return; }
      if (this.clDenied === token || Date.now() - this.clTried < 3600e3) { if (!this.clUsers && st) { fromFile(); this.clUsersAt = Date.now() - day + 3600e3; } return; }
      this.clTried = Date.now();
      try {
        const r = await fetch(`${this.clApi}/reference/clublog-users`, { headers: { 'User-Agent': UA, Authorization: `Bearer ${token}`, Accept: '*/*' }, signal: AbortSignal.timeout(120000) });
        if (r.status === 401 || r.status === 403) { this.clDenied = token; throw new Error(`Club Log refused the token (${r.status})`); }
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const text = unpackText(Buffer.from(await r.arrayBuffer())), m = parseClUsers(JSON.parse(text));
        if (m.size < 10) throw new Error('the users file looks empty or in an unknown format');
        fs.mkdirSync(path.dirname(this.clFile), { recursive: true }); fs.writeFileSync(this.clFile + '.tmp', text); fs.renameSync(this.clFile + '.tmp', this.clFile);
        this.clUsers = m; this.clUsersAt = Date.now(); this.log(`Club Log users file: ${m.size} calls`);
      } catch (e) {
        this.log(`Club Log users file not downloaded: ${e.message}`);
        if (!this.clUsers && st) { try { fromFile(); this.clUsersAt = Date.now() - day + 3600e3; } catch (_) { /* unreadable */ } }
      }
    })().finally(() => { this.clLoading = null; });
    return this.clLoading;
  }
  parse(text) {
    const m = new Map();
    for (const line of text.split('\n')) { const [c, d] = line.split(','); if (c && /^\d{4}-\d\d-\d\d$/.test((d || '').trim())) m.set(c.trim().toUpperCase(), d.trim()); }
    return m;
  }
  async loadLotw() {
    const day = 24 * 3600e3;
    if (this.lotw && Date.now() - this.lotwAt < day) return;
    if (this.loading) return this.loading;
    this.loading = (async () => {
      let st = null; try { st = fs.statSync(this.file); } catch (e) { /* none yet */ }
      if (st && Date.now() - st.mtimeMs < day) { if (!this.lotw) { this.lotw = this.parse(fs.readFileSync(this.file, 'utf8')); this.lotwAt = st.mtimeMs; } return; }
      if (Date.now() - this.tried < 3600e3) return;   // download failed lately: keep the old list
      this.tried = Date.now();
      try {
        const r = await fetch(this.url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(90000) });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const text = await r.text(), m = this.parse(text);
        if (m.size < 10) throw new Error('list looks empty');
        fs.mkdirSync(path.dirname(this.file), { recursive: true }); fs.writeFileSync(this.file + '.tmp', text); fs.renameSync(this.file + '.tmp', this.file);
        this.lotw = m; this.lotwAt = Date.now(); this.log(`LoTW user list: ${m.size} calls`);
      } catch (e) {
        this.log(`LoTW user list not downloaded: ${e.message}`);
        if (!this.lotw && st) { this.lotw = this.parse(fs.readFileSync(this.file, 'utf8')); this.lotwAt = Date.now() - day + 3600e3; }
      }
    })().finally(() => { this.loading = null; });
    return this.loading;
  }
  async clublog(call, key) {
    key = String(key || '').trim(); if (!key || this.clStop) return null;
    const hit = this.cl.get(call); if (hit && Date.now() - hit.t < 24 * 3600e3) return hit.v;
    try {
      const r = await fetch(`${this.clBase}watch.php?${new URLSearchParams({ callsign: call, api: key })}`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(8000) });
      if (r.status === 403) { this.clStop = true; this.log('Club Log refused the member check (403) - stopped until restart; check the API key'); return null; }
      if (!r.ok) return null;
      const j = await r.json(), info = j.clublog_info || {};
      const v = { user: !!j.clublog_user, oqrs: !!j.has_oqrs, last_upload: String(info.last_clublog_upload || '').slice(0, 10) };
      this.cl.set(call, { t: Date.now(), v }); if (this.cl.size > 3000) this.cl.delete(this.cl.keys().next().value);
      return v;
    } catch (e) { return null; }
  }
  async get(call, clKey, clToken) {
    const base = call.includes('/') ? call.split('/').reduce((a, b) => (b.length > a.length ? b : a), '') : call;
    clToken = String(clToken || '').trim();
    let cl = null;
    if (clToken) {   // the token way: Club Log's users file
      await Promise.all([this.loadLotw().catch(() => {}), this.loadClUsers(clToken).catch(() => {})]);
      if (this.clUsers) { const e = this.clUsers.get(call) || this.clUsers.get(base); cl = e ? { user: true, oqrs: e.oqrs, last_upload: e.last_upload } : { user: false, oqrs: false, last_upload: '' }; }
    }
    if (!cl) [, cl] = await Promise.all([this.loadLotw().catch(() => {}), this.clublog(base, clKey)]);
    const lotw = this.lotw ? this.lotw.get(call) || this.lotw.get(base) || null : null;
    return { call, lotw_ready: !!this.lotw, lotw, clublog: cl };
  }
}

class Engine {
  constructor({ port, webDir, dataDir, log = () => {} }) {
    this.port = port; this.webDir = webDir; this.dataDir = dataDir || os.tmpdir(); this.log = log; this.server = null; this.udp = null; this.timer = null;
    this.share = { role: 'off', key: '', host: '', event: '', lanPort: 52074, server: null, error: '' };
    this.hubs = new ShareHub(this.dataDir, log);
    this.cluster = new Cluster(log); this.pota = new Pota(log); this.prop = null; this.propAt = 0;
    this.members = new Members(this.dataDir, log);
    this.origins = [`http://127.0.0.1:${port}`, `http://localhost:${port}`];
  }
  async start(cfg = {}) {
    const radio = cfg.radio || {}, lk = cfg.lookup || {};
    let backend = String(radio.backend || 'none').toLowerCase();
    const host = String(radio.rig_host || '127.0.0.1').trim() || '127.0.0.1';
    const rport = parseInt(radio.rig_port, 10) || { rigctld: 4532, flrig: 12345 }[backend] || 0;
    this.backend = backend === 'rigctld' ? new RigctldBackend(host, rport) : backend === 'flrig' ? new FlrigBackend(host, rport) : backend === 'demo' ? new DemoBackend() : new NoRigBackend();
    this.state = { connected: false, error: 'Starting…' };
    const svc = String(lk.service || '').toLowerCase();
    this.lookup = ['qrz', 'hamqth'].includes(svc) && lk.username && lk.password ? new CallsignLookup(svc, lk.username, lk.password) : null;
    this.uploader = new Uploader(cfg);
    this.uploader.log = this.log;
    const wp = parseInt((cfg.wsjtx || {}).port, 10), mc = String((cfg.wsjtx || {}).multicast || '').trim();
    this.wsjtx = { items: [], seq: 0, session: crypto.randomBytes(4).toString('hex'), port: wp >= 1024 && wp <= 65535 ? wp : 2237,
      multicast: /^2(2[4-9]|3\d)\.\d+\.\d+\.\d+$/.test(mc) ? mc : null, heard: 0, error: '' };
    await this.startUdp();
    this.poll(); this.timer = setInterval(() => this.poll(), 500);
    await new Promise((resolve, reject) => {
      this.server = http.createServer((q, s) => this.handle(q, s).catch((e) => this.json(s, 500, { error: e.message })));
      this.server.once('error', reject);
      this.server.listen(this.port, '127.0.0.1', resolve);
    });
    this.refreshRules();
    this.log(`NEM Logger engine ${VERSION} - radio: ${this.backend.name}, lookup: ${this.lookup ? this.lookup.service : 'off'}, uploads: ${Object.entries(this.uploader.available()).filter(([, v]) => v).map(([k]) => k).join(', ') || 'off'}`);
  }
  startUdp() {
    return new Promise((resolve) => {
      const w = this.wsjtx, sock = dgram.createSocket({ type: 'udp4', reuseAddr: !!w.multicast });
      sock.on('message', (msg) => {
        try {
          if (msg.length >= 4 && msg.readUInt32BE(0) === 0xadbccbda) w.heard = Date.now();   // any WSJT-X / JTDX packet (heartbeats too)
          const adif = decodeWsjtx(msg); if (!adif) return;
          w.seq++; w.items.push({ seq: w.seq, adif, received: Date.now() / 1000 }); if (w.items.length > 500) w.items.shift();
          const m = adif.match(/<call:\d+>([^<\s]+)/i); this.log(`WSJT-X logged ${m ? m[1] : 'a QSO'}`);
        } catch (_) {}
      });
      sock.once('error', (e) => { this.log(`WSJT-X listener not started - UDP ${w.port} busy (${e.code})`); w.off = true; w.error = e.code === 'EADDRINUSE' ? 'busy' : String(e.code || e.message); try { sock.close(); } catch (_) {} resolve(); });
      sock.bind(w.port, w.multicast ? undefined : '127.0.0.1', () => {
        if (w.multicast) try { sock.addMembership(w.multicast); } catch (e) { this.log('multicast join failed: ' + e.message); }
        this.udp = sock; resolve();
      });
    });
  }
  async poll() {
    if (this.polling) return; this.polling = true;
    try {
      const [hz, raw] = await this.backend.read();
      const sp = this.backend.readSplit ? await this.backend.readSplit() : null;
      this.state = { connected: true, freq_hz: hz, freq_mhz: Math.round(hz) / 1e6, mode_raw: raw, mode: mapMode(raw), backend: this.backend.name, updated: Date.now() / 1000,
        split: !!(sp && sp.split), tx_freq_mhz: sp && sp.split && sp.tx ? sp.tx / 1e6 : 0 };
    } catch (e) {
      if (this.backend.close) this.backend.close();
      this.state = { connected: false, backend: this.backend.name, error: e.code === 'ECONNREFUSED' ? `can't connect to ${this.backend.name} (is it running?)` : e.message };
    } finally { this.polling = false; }
  }
  /* rule packs: bundled copy, replaced by a newer one from GitHub when available */
  rulesCache(f) { return path.join(this.dataDir, 'rules', f); }
  async refreshRules() {
    const out = [];
    for (const f of RULE_FILES) {
      try {
        const r = await fetch(RULES_RAW + f, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15000) });
        if (!r.ok) { out.push({ file: f, ok: false, error: `HTTP ${r.status}` }); continue; }
        const txt = await r.text(), pack = JSON.parse(txt);
        let bundled = {}; try { bundled = JSON.parse(fs.readFileSync(path.join(this.webDir, 'rules', f), 'utf8')); } catch (_) {}
        const ver = p => String(p.packVersion || p.version || 0);
        if (ver(pack).localeCompare(ver(bundled), undefined, { numeric: true }) >= 0 && (pack.id || pack.contests || pack.entities)) {
          fs.mkdirSync(path.dirname(this.rulesCache(f)), { recursive: true }); fs.writeFileSync(this.rulesCache(f), txt);
          this.log(`rules ${f}: version ${ver(pack)}`);
        }
        out.push({ file: f, ok: true, version: ver(pack), updated: pack.updated || '' });
      } catch (e) { out.push({ file: f, ok: false, error: e.name === 'TimeoutError' ? 'timed out' : (e.cause && e.cause.code === 'ENOTFOUND' ? 'no internet connection' : e.message) }); }
    }
    return out;
  }
  async checkRulesPage(file, id) {   // does the sponsor's rules page still show the revision our rules were written from?
    let pack; try { pack = JSON.parse(this.readRules(file)); } catch (_) { return { error: 'unknown rule pack' }; }
    if (id) pack = (pack.packs || {})[id] || {};
    const c = pack.check; if (!c || !c.url) return { error: 'no check for this pack' };
    const want = String(c.expect || pack.revised || '');
    try {
      const r = await fetch(c.url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15000) });
      let text = await r.text(); if (!c.raw) text = text.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
      const m = text.match(new RegExp(c.pattern || c.revisedPattern, 'i'));
      if (!m) return { checked: true, found: null, pack: want, changed: null };
      const found = m[1].replace(/\s+/g, ' ').trim();
      return { checked: true, found, pack: want, changed: found.toLowerCase() !== want.toLowerCase() };
    } catch (e) { return { checked: false, error: e.name === 'TimeoutError' ? 'timed out' : e.message }; }
  }
  readRules(f) {
    if (!/^[a-z0-9-]+\.json$/.test(f)) throw new Error('bad name');
    const c = this.rulesCache(f);
    return fs.existsSync(c) ? fs.readFileSync(c, 'utf8') : fs.readFileSync(path.join(this.webDir, 'rules', f), 'utf8');
  }

  /* live sharing: the main station hosts a hub on the LAN, others join with the event key */
  async shareConfig(c) {
    const role = ['off', 'host', 'client'].includes(c.role) ? c.role : 'off';
    Object.assign(this.share, { role, key: String(c.key || ''), host: String(c.host || '').trim(), event: String(c.event || '') });
    if (role === 'host' && !this.share.server) {
      await new Promise((resolve) => {
        const srv = http.createServer((q, s) => this.handleLan(q, s).catch((e) => this.json(s, 500, { error: e.message })));
        srv.once('error', (e) => { this.share.error = `can't host on port ${this.share.lanPort} (${e.code})`; this.log(this.share.error); resolve(); });
        srv.listen(this.share.lanPort, '0.0.0.0', () => { this.share.server = srv; this.share.error = ''; this.log(`sharing: hosting on ${lanAddresses().join(', ')}:${this.share.lanPort}`); resolve(); });
      });
    }
    if (role !== 'host' && this.share.server) { this.share.server.close(); this.share.server.closeAllConnections && this.share.server.closeAllConnections(); this.share.server = null; }
    return this.shareStatus();
  }
  shareStatus() { return { role: this.share.role, hosting: !!this.share.server, addresses: lanAddresses(), port: this.share.lanPort, error: this.share.error }; }
  async handleLan(req, res) {
    if (req.method === 'GET' && req.url === '/ping') return this.json(res, 200, { ok: true, app: 'NEM Logger' });
    if (req.method !== 'POST' || req.url !== '/sync') return this.json(res, 404, { error: 'not found' });
    const b = await this.readBody(req, 8e6);
    if (!keyOk(b.key, this.share.key)) return this.json(res, 403, { error: 'wrong event key' });
    if (b.event !== this.share.event) return this.json(res, 409, { error: `the main station is logging ${this.share.event || 'no event'}` });
    return this.json(res, 200, this.hubs.sync(b.event, b.since, b.changes, b.station));
  }
  async shareSync(b) {
    const sh = this.share;
    if (sh.role === 'host') return this.hubs.sync(sh.event, b.since, b.changes, b.station);
    if (sh.role === 'client') {
      if (!sh.host) throw new Error('enter the main station address');
      const host = sh.host.includes(':') ? sh.host : `${sh.host}:${sh.lanPort}`;
      const r = await fetch(`http://${host}/sync`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: sh.key, event: sh.event, since: b.since, changes: b.changes, station: b.station }), signal: AbortSignal.timeout(8000) });
      const j = await r.json(); if (!r.ok) throw new Error(j.error || `main station answered ${r.status}`); return j;
    }
    throw new Error('sharing is off');
  }

  async stop() {
    clearInterval(this.timer);
    this.cluster.cfg.on = false; this.cluster.close();
    if (this.share.server) { this.share.server.close(); this.share.server.closeAllConnections && this.share.server.closeAllConnections(); this.share.server = null; }
    if (this.backend && this.backend.close) this.backend.close();
    if (this.udp) { try { this.udp.close(); } catch (_) {} this.udp = null; }
    if (this.server) { await new Promise((r) => { this.server.close(() => r()); this.server.closeAllConnections && this.server.closeAllConnections(); }); this.server = null; }
  }
  json(res, code, body) {
    const data = Buffer.from(JSON.stringify(body));
    res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Content-Length': data.length });
    res.end(data);
  }
  originOk(req) { const o = req.headers.origin; return !o || this.origins.includes(o); }
  readBody(req, limit) {
    return new Promise((resolve, reject) => {
      let size = 0; const chunks = [];
      req.on('data', (c) => { size += c.length; if (size > limit) { reject(new Error('request too large')); req.destroy(); } else chunks.push(c); });
      req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch (e) { reject(new Error('bad request')); } });
      req.on('error', reject);
    });
  }
  async handle(req, res) {
    if (!this.originOk(req)) return this.json(res, 403, { error: 'origin not allowed' });
    const u = new URL(req.url, `http://127.0.0.1:${this.port}`), p = u.pathname;
    if (req.method === 'GET') {
      if (p === '/status') {
        const w = this.wsjtx;
        return this.json(res, 200, { ...this.state, engine: VERSION, rig: this.backend.name !== 'none',
          wsjtx: w.off ? null : { port: w.port, multicast: w.multicast, session: w.session, last_seq: w.seq, count: w.items.length },
          wsjtx_info: { port: w.port, multicast: w.multicast, listening: !w.off, error: w.error, heard_ago: w.heard ? Math.round((Date.now() - w.heard) / 1000) : null },
          lookup: this.lookup ? this.lookup.service : null, uploads: this.uploader.available() });
      }
      if (p.startsWith('/rules/')) {
        try { const t = this.readRules(p.slice(7)); res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); return res.end(t); }
        catch (_) { return this.json(res, 404, { error: 'no such rule pack' }); }
      }
      if (p === '/rules-check') return this.json(res, 200, await this.checkRulesPage(u.searchParams.get('pack') || '', u.searchParams.get('id') || ''));
      if (p === '/share/status') return this.json(res, 200, this.shareStatus());
      if (p === '/pota/spots') {
        try { return this.json(res, 200, { spots: await this.pota.spots(!!u.searchParams.get('fresh')) }); }
        catch (e) { return this.json(res, 502, { error: e.name === 'TimeoutError' ? 'POTA did not answer' : (e.cause && e.cause.code === 'ENOTFOUND' ? 'no internet connection' : e.message) }); }
      }
      if (p === '/pota/parks') {
        try { return this.json(res, 200, { parks: await this.pota.parks(u.searchParams) }); }
        catch (e) { return this.json(res, 502, { error: e.name === 'TimeoutError' ? 'POTA did not answer' : e.message }); }
      }
      if (p === '/tqsl/locations') return this.json(res, 200, { locations: tqslLocations(), folder: tqslDir() });
      if (p === '/cluster/status') return this.json(res, 200, this.cluster.status());
      if (p === '/cluster/spots') {
        const c = this.cluster, since = parseInt(u.searchParams.get('since'), 10) || 0, lsince = parseInt(u.searchParams.get('lsince'), 10) || 0;
        return this.json(res, 200, { ...c.status(), spots: c.spots.filter((x) => x.seq > since), lines: c.lines.filter((x) => x.seq > lsince) });
      }
      if (p === '/prop') {
        if (!this.prop || Date.now() - this.propAt > 15 * 60e3 || u.searchParams.get('fresh')) { const pr = await fetchProp(); if (pr.sfi != null || !this.prop) { this.prop = pr; this.propAt = Date.now(); } }
        return this.json(res, 200, this.prop);
      }
      if (p === '/qsos') { const since = parseInt(u.searchParams.get('since'), 10) || 0; return this.json(res, 200, { session: this.wsjtx.session, items: this.wsjtx.items.filter((i) => i.seq > since) }); }
      if (p === '/members') {
        const call = String(u.searchParams.get('call') || '').trim().toUpperCase();
        if (!/^[A-Z0-9/]{3,15}$/.test(call)) return this.json(res, 400, { error: 'not a callsign' });
        const c = this.uploader.clublog || {};
        return this.json(res, 200, await this.members.get(call, c.api_key, c.token));
      }
      if (p === '/lookup') {
        if (!this.lookup) return this.json(res, 404, { found: false, error: 'lookup is not set up' });
        try { return this.json(res, 200, await this.lookup.lookup(u.searchParams.get('call') || '')); }
        catch (e) { this.lookup.key = null; return this.json(res, 200, { found: false, error: e.name === 'TimeoutError' ? 'lookup timed out' : e.message }); }
      }
      return this.serveFile(res, p);
    }
    if (req.method === 'POST' && p === '/rules-refresh') return this.json(res, 200, { files: await this.refreshRules() });
    if (req.method === 'POST' && p === '/freq') {
      try {
        const b = await this.readBody(req, 1000), mhz = parseFloat(b.freq_mhz);
        if (!(mhz >= 0.1 && mhz <= 1300)) throw new Error('frequency out of range');
        const md = String(b.mode || '').toUpperCase();
        if (md && this.backend.setMode) await this.backend.setMode(md);   // spot clicks send the mode too
        await this.backend.setFreq(Math.round(mhz * 1e6));
        if (md && this.backend.setMode) { await new Promise((r) => setTimeout(r, 120)); await this.backend.setMode(md); }   // again: a band change can bring back that band's last mode
        if (md && this.backend.confirmMode && !(await this.backend.confirmMode())) this.log(`mode ${md} not confirmed by ${this.backend.name}`);
        if (b.split_tx_mhz != null && this.backend.setSplit) {   // spot clicks: "UP 2" -> VFO B + split on; other spots -> split off
          const tx = parseFloat(b.split_tx_mhz) || 0;
          try { await this.backend.setSplit(tx > 0.1 && tx < 1300 ? Math.round(tx * 1e6) : 0, md); } catch (e) { this.log(`split not set: ${e.message}`); }
        }
        await this.poll(); return this.json(res, 200, this.state);
      } catch (e) { return this.json(res, 400, { error: e.message }); }
    }
    if (req.method === 'POST' && p === '/share/config') {
      try { return this.json(res, 200, await this.shareConfig(await this.readBody(req, 10000))); } catch (e) { return this.json(res, 400, { error: e.message }); }
    }
    if (req.method === 'POST' && p === '/share/sync') {
      try { return this.json(res, 200, await this.shareSync(await this.readBody(req, 8e6))); }
      catch (e) { return this.json(res, 502, { error: e.name === 'TimeoutError' ? 'main station did not answer' : (e.cause && e.cause.code === 'ECONNREFUSED' ? "can't reach the main station" : e.message) }); }
    }
    if (req.method === 'POST' && p === '/pota/spot') {
      try { return this.json(res, 200, await this.pota.spot(await this.readBody(req, 4000))); }
      catch (e) { return this.json(res, 400, { error: e.name === 'TimeoutError' ? 'POTA did not answer' : e.message }); }
    }
    if (req.method === 'POST' && p.startsWith('/cluster/')) {
      try {
        const b = await this.readBody(req, 4000);
        if (p === '/cluster/config') return this.json(res, 200, this.cluster.config(b));
        if (p === '/cluster/send') { this.cluster.send(b.cmd); return this.json(res, 200, this.cluster.status()); }
        if (p === '/cluster/spot') { this.cluster.spot(b); return this.json(res, 200, this.cluster.status()); }
        return this.json(res, 404, { error: 'not found' });
      } catch (e) { return this.json(res, 400, { error: e.message }); }
    }
    if (req.method === 'POST' && p === '/upload') {
      try { const b = await this.readBody(req, 20e6); return this.json(res, 200, { results: await this.uploader.upload(b.service, b.records, { auto: !!b.auto }) }); }
      catch (e) { return this.json(res, 400, { error: e.message }); }
    }
    return this.json(res, 404, { error: 'not found' });
  }
  serveFile(res, p) {
    let rel; try { rel = decodeURIComponent(p).replace(/^\/+/, '') || 'index.html'; } catch (_) { return this.json(res, 400, { error: 'bad path' }); }
    const root = path.resolve(this.webDir), full = path.resolve(root, rel);
    if (!full.startsWith(root + path.sep) || !fs.existsSync(full) || !fs.statSync(full).isFile()) return this.json(res, 404, { error: 'not found' });
    const data = fs.readFileSync(full);
    res.writeHead(200, { 'Content-Type': MIME[path.extname(full).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache', 'Content-Length': data.length });
    res.end(data);
  }
}

module.exports = { Engine, Cluster, Uploader, Members, parseClUsers, unpackText, decodeWsjtx, mapMode };
