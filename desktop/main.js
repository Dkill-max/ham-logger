// NEM Logger - Copyright (C) 2026 Nemury Valladares, W4NEM
// Free software under the GNU GPL v3 or later; see LICENSE. No warranty.
// NEM Logger desktop program.
// Runs the built-in engine (engine.js) on 127.0.0.1, opens the logger in a window,
// and stops it when the window closes. Nothing for the user to install or run by hand.
const { app, BrowserWindow, session, dialog, ipcMain, shell, Menu, screen } = require('electron');
const path = require('path');
const fs = require('fs');

const PORT = 52073;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const res = (p) => (app.isPackaged ? path.join(process.resourcesPath, p) : path.join(__dirname, '..', p));
const appDir = () => (app.isPackaged ? res('web') : path.join(__dirname, '..'));
const cfgPath = () => path.join(app.getPath('userData'), 'config.ini');
const logPath = () => path.join(app.getPath('userData'), 'engine.log');

let win = null, engine = null;

if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });

/* ---------- config.ini (simple INI read/write) ---------- */
function readIni(file) {
  const out = {}; let sec = null;
  if (!fs.existsSync(file)) return out;
  for (const raw of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith(';') || line.startsWith('#')) continue;
    const m = line.match(/^\[(.+)\]$/);
    if (m) { sec = m[1].trim().toLowerCase(); out[sec] = out[sec] || {}; continue; }
    const i = line.indexOf('=');
    if (sec && i > 0) out[sec][line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim();
  }
  return out;
}
function writeIni(file, data) {
  const clean = (v) => String(v ?? '').replace(/[\r\n]/g, ' ').trim();
  let text = '; NEM Logger settings - written by the program (Station settings). Keys and passwords stay on this computer.\n';
  for (const [sec, kv] of Object.entries(data)) {
    if (!/^[a-z]+$/.test(sec)) continue;
    text += `\n[${sec}]\n`;
    for (const [k, v] of Object.entries(kv || {})) if (/^[a-z_]+$/.test(k)) text += `${k} = ${clean(v)}\n`;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, { mode: 0o600 });
}

/* ---------- built-in engine (engine.js - no Python needed) ---------- */
const { Engine } = require('./engine');
const updates = require('./updates');
let logStream = null;
const log = (m) => { try { (logStream ||= fs.createWriteStream(logPath(), { flags: 'a' })).write(`${new Date().toISOString()} ${m}\n`); } catch (_) {} };
async function startEngine() {
  if (!fs.existsSync(cfgPath())) writeIni(cfgPath(), { radio: { backend: 'none' } });
  engine = new Engine({ port: PORT, webDir: appDir(), dataDir: app.getPath('userData'), log });
  await engine.start(readIni(cfgPath()));
}
async function restartEngine() {
  if (engine) await engine.stop();
  await startEngine();
}

/* ---------- window ---------- */
function createWindow() {
  const wb = loadBounds();
  win = new BrowserWindow({
    width: wb.width || 1400, height: wb.height || 950, ...(wb.x != null ? { x: wb.x, y: wb.y } : {}), minWidth: 560, minHeight: 420, title: 'NEM Logger', backgroundColor: '#0f1215',
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true },
  });
  if (wb.maximized) win.maximize();
  // the page keeps its layout: everything scales with the window's width (the page sets how much via ui:scale)
  win.on('resize', () => { applyZoom(); saveBoundsSoon(); });
  win.on('move', saveBoundsSoon);
  win.on('close', saveBounds);
  win.webContents.on('did-finish-load', applyZoom);
  win.loadURL(ORIGIN + '/');
  // links to other sites open in the normal browser
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(ORIGIN)) { e.preventDefault(); shell.openExternal(url); } });
  win.on('closed', () => { win = null; });
}

function setupPermissions() {
  const s = session.defaultSession;
  const ours = (o) => typeof o === 'string' && o.startsWith(ORIGIN);
  s.setPermissionCheckHandler((wc, perm, origin) => ours(origin || (wc && wc.getURL())));
  s.setPermissionRequestHandler((wc, perm, cb) => cb(ours(wc.getURL())));
  s.setDevicePermissionHandler((d) => ours(d.origin));
  // USB serial port chooser for "USB cable" rig control
  s.on('select-serial-port', (event, ports, wc, callback) => {
    event.preventDefault();
    if (!ports.length) {
      dialog.showMessageBox(win, { type: 'info', message: 'No USB serial ports found.', detail: 'Plug in the radio\'s USB cable and turn the radio on, then try again.' + (process.platform === 'win32'
        ? '\n\nWindows needs the radio\'s USB driver (for example the Icom, Yaesu or Silicon Labs CP210x driver). The radio should show up under Ports (COM & LPT) in Device Manager.'
        : '\n\nOn Ubuntu your user must be in the "dialout" group:\nsudo usermod -aG dialout $USER  (then log out and back in)') });
      return callback('');
    }
    const labels = ports.map((p) => `${p.displayName || p.portName}${p.displayName ? ` (${p.portName})` : ''}`);
    const pick = dialog.showMessageBoxSync(win, { type: 'question', title: 'Radio USB port', message: 'Choose the radio\'s USB port', buttons: [...labels, 'Cancel'], cancelId: labels.length, noLink: true });
    callback(pick < ports.length ? ports[pick].portId : '');
  });
}

/* window size and position are remembered between runs */
const boundsPath = () => path.join(app.getPath('userData'), 'window.json');
function loadBounds() {
  try {
    const b = JSON.parse(fs.readFileSync(boundsPath(), 'utf8'));
    const ok = b.width >= 560 && b.height >= 420 && (b.x == null || screen.getAllDisplays().some((d) => { const a = d.workArea; return b.x + 100 > a.x && b.x < a.x + a.width - 100 && b.y + 40 > a.y && b.y < a.y + a.height - 40; }));
    return ok ? b : (b.width >= 560 ? { width: b.width, height: b.height } : {});
  } catch (_) { return {}; }
}
function saveBounds() {
  if (!win || win.isDestroyed() || win.isMinimized()) return;
  const b = win.getNormalBounds();
  try { fs.writeFileSync(boundsPath(), JSON.stringify({ ...b, maximized: win.isMaximized() })); } catch (_) {}
}
let boundsTimer = null;
const saveBoundsSoon = () => { clearTimeout(boundsTimer); boundsTimer = setTimeout(saveBounds, 800); };
let uiScale = { mult: 1, fit: true, needH: 1050, minRead: 0.85, needFold: 1020, floor: 0.7 };
const DESIGN_WIDTH = 1280;
function applyZoom() {
  if (!win || win.isDestroyed()) return;
  const [w, h] = win.getContentSize();
  // width sets the size; a short window first folds the side boxes (the page does that), and only
  // when even that isn't enough does the text shrink below minRead, down to floor
  const u = uiScale, zh = Math.max(h / u.needH, Math.min(u.minRead, Math.max(h / u.needFold, u.floor)));
  const z = u.fit ? Math.max(0.4, Math.min(3, Math.min(w / DESIGN_WIDTH, zh) * u.mult)) : u.mult;
  const zr = Math.round(z * 1000) / 1000;
  if (process.env.NEM_DEBUG_ZOOM) console.log('applyZoom', w, h, zr);
  if (Math.abs(win.webContents.getZoomFactor() - zr) < 0.002) return;  // nothing to change: never re-apply the same zoom
  win.webContents.setZoomFactor(zr);
}
ipcMain.handle('ui:scale', (e, s) => {
  const m = Number(s && s.mult);
  const nh = Number(s && s.needH);
  uiScale = { mult: m >= 0.5 && m <= 2 ? m : 1, fit: !(s && s.fit === false), needH: nh >= 500 && nh <= 3000 ? nh : 1060, minRead: Math.min(1, Math.max(0.5, Number(s && s.minRead) || 0.85)),
    needFold: Math.min(3000, Math.max(400, Number(s && s.needFold) || 1020)), floor: Math.min(1, Math.max(0.5, Number(s && s.floor) || 0.7)) };
  applyZoom(); return true;
});
const zoomStep = (d) => { if (win && !win.isDestroyed()) win.webContents.send('ui:step', d); };
ipcMain.handle('app:version', () => app.getVersion());
ipcMain.handle('config:get', () => readIni(cfgPath()));
ipcMain.handle('config:set', async (e, cfg) => {
  if (!e.senderFrame || !e.senderFrame.url.startsWith(ORIGIN)) throw new Error('not allowed');
  const current = readIni(cfgPath());
  const merged = { ...current };
  for (const [sec, kv] of Object.entries(cfg || {})) merged[sec] = { ...(current[sec] || {}), ...kv };
  writeIni(cfgPath(), merged);
  await restartEngine();
  return true;
});

app.whenReady().then(async () => {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'File', submenu: [{ label: 'Open settings folder', click: () => shell.openPath(app.getPath('userData')) }, { type: 'separator' }, { role: 'quit' }] },
    { label: 'View', submenu: [{ role: 'reload' }, { role: 'toggleDevTools' }, { type: 'separator' }, { label: 'Actual size (fit to window)', accelerator: 'CmdOrCtrl+0', click: () => zoomStep(0) }, { label: 'Larger', accelerator: 'CmdOrCtrl+=', click: () => zoomStep(1) }, { label: 'Larger', accelerator: 'CmdOrCtrl+Plus', visible: false, click: () => zoomStep(1) }, { label: 'Smaller', accelerator: 'CmdOrCtrl+-', click: () => zoomStep(-1) }, { role: 'togglefullscreen' }] },
    { label: 'Help', submenu: [
      { label: 'Check for updates…', click: () => updates.check(true) },
      { label: 'Send feedback…', click: () => { if (win && !win.isDestroyed()) win.webContents.send('app:feedback'); } },
      { label: 'Release notes', click: () => shell.openExternal('https://github.com/Dkill-max/ham-logger/releases') },
      { label: 'Project page', click: () => shell.openExternal('https://github.com/Dkill-max/ham-logger') },
      { label: `About NEM Logger ${app.getVersion()}`, click: () => dialog.showMessageBox(win, { message: `NEM Logger ${app.getVersion()}`, detail: 'Ham radio logger by W4NEM.\nhttps://github.com/Dkill-max/ham-logger\n\n73!' }) },
    ] },
  ]));
  setupPermissions();
  try { await startEngine(); }
  catch (err) {
    log('engine failed: ' + err.message);
    dialog.showErrorBox('NEM Logger', `The logger engine did not start (${err.code || err.message}).\n\nIs another copy of NEM Logger already open? Details are in:\n${logPath()}`);
    app.exit(1); return;
  }
  createWindow();
  updates.setup({ logger: log });
});
app.on('window-all-closed', () => app.quit());
app.on('before-quit', () => { if (engine) engine.stop(); });
