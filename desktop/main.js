// W4NEM Logger desktop program.
// Starts the built-in engine (helper/rig_helper.py) on 127.0.0.1, opens the logger in a window,
// and stops the engine when the window closes. Nothing for the user to run by hand.
const { app, BrowserWindow, session, dialog, ipcMain, shell, Menu } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const { spawn, spawnSync } = require('child_process');

const PORT = 52073;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const res = (p) => (app.isPackaged ? path.join(process.resourcesPath, p) : path.join(__dirname, '..', p));
const appDir = () => (app.isPackaged ? res('web') : path.join(__dirname, '..'));
const helperPy = () => res(path.join('helper', 'rig_helper.py'));
const cfgPath = () => path.join(app.getPath('userData'), 'config.ini');
const logPath = () => path.join(app.getPath('userData'), 'engine.log');

let win = null, engine = null, stopping = false, restarts = 0;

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
  let text = '; W4NEM Logger settings - written by the program (Station settings). Keys and passwords stay on this computer.\n';
  for (const [sec, kv] of Object.entries(data)) {
    if (!/^[a-z]+$/.test(sec)) continue;
    text += `\n[${sec}]\n`;
    for (const [k, v] of Object.entries(kv || {})) if (/^[a-z_]+$/.test(k)) text += `${k} = ${clean(v)}\n`;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, { mode: 0o600 });
}

/* ---------- built-in engine ---------- */
function findPython() {
  const names = process.platform === 'win32' ? ['py', 'python', 'python3'] : ['python3', 'python'];
  for (const n of names) {
    const r = spawnSync(n, ['-c', 'import sys;print(sys.version_info[0])'], { encoding: 'utf8' });
    if (r.status === 0 && r.stdout.trim() === '3') return n;
  }
  return null;
}
function startEngine() {
  const py = findPython();
  if (!py) {
    dialog.showErrorBox('W4NEM Logger', 'Python 3 is needed but was not found.\n\nOn Ubuntu: sudo apt install python3');
    app.exit(1); return;
  }
  if (!fs.existsSync(cfgPath())) writeIni(cfgPath(), { radio: { backend: 'none' } });
  const log = fs.createWriteStream(logPath(), { flags: 'a' });
  log.write(`\n--- ${new Date().toISOString()} starting engine\n`);
  engine = spawn(py, ['-u', helperPy(), '--port', String(PORT), '--app-dir', appDir(), '--config', cfgPath()], { stdio: ['ignore', 'pipe', 'pipe'] });
  engine.stdout.pipe(log); engine.stderr.pipe(log);
  engine.on('exit', (code) => {
    log.write(`engine exited (${code})\n`);
    engine = null;
    if (!stopping && restarts < 5) { restarts++; setTimeout(startEngine, 1000); }
  });
}
function stopEngine() {
  return new Promise((resolve) => {
    if (!engine) return resolve();
    const e = engine; e.once('exit', () => resolve());
    e.kill(); setTimeout(() => { try { e.kill('SIGKILL'); } catch (_) {} resolve(); }, 2000);
  });
}
function waitForEngine(timeoutMs = 15000) {
  const until = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    const tryOnce = () => {
      const req = http.get(`${ORIGIN}/status`, (r) => { r.resume(); r.statusCode === 200 ? resolve() : retry(); });
      req.on('error', retry); req.setTimeout(1000, () => req.destroy());
    };
    const retry = () => (Date.now() > until ? reject(new Error('engine did not start')) : setTimeout(tryOnce, 250));
    tryOnce();
  });
}
async function restartEngine() {
  stopping = true; await stopEngine(); stopping = false; restarts = 0;
  startEngine(); await waitForEngine();
}

/* ---------- window ---------- */
function createWindow() {
  win = new BrowserWindow({
    width: 1400, height: 950, minWidth: 380, title: 'W4NEM Logger', backgroundColor: '#0f1215',
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true },
  });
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
      dialog.showMessageBox(win, { type: 'info', message: 'No USB serial ports found.', detail: 'Plug in the radio\'s USB cable and turn the radio on, then try again.\n\nOn Ubuntu your user must be in the "dialout" group:\nsudo usermod -aG dialout $USER  (then log out and back in)' });
      return callback('');
    }
    const labels = ports.map((p) => `${p.displayName || p.portName}${p.displayName ? ` (${p.portName})` : ''}`);
    const pick = dialog.showMessageBoxSync(win, { type: 'question', title: 'Radio USB port', message: 'Choose the radio\'s USB port', buttons: [...labels, 'Cancel'], cancelId: labels.length, noLink: true });
    callback(pick < ports.length ? ports[pick].portId : '');
  });
}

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
    { label: 'View', submenu: [{ role: 'reload' }, { role: 'toggleDevTools' }, { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'togglefullscreen' }] },
    { label: 'Help', submenu: [
      { label: 'Project page', click: () => shell.openExternal('https://github.com/Dkill-max/ham-logger') },
      { label: `About W4NEM Logger ${app.getVersion()}`, click: () => dialog.showMessageBox(win, { message: `W4NEM Logger ${app.getVersion()}`, detail: 'Ham radio logger by W4NEM.\nhttps://github.com/Dkill-max/ham-logger\n\n73!' }) },
    ] },
  ]));
  setupPermissions();
  startEngine();
  try { await waitForEngine(); }
  catch (err) {
    dialog.showErrorBox('W4NEM Logger', `The logger engine did not start.\n\nIs another copy using port ${PORT}? Details are in:\n${logPath()}`);
    app.exit(1); return;
  }
  createWindow();
});
app.on('window-all-closed', () => app.quit());
app.on('before-quit', () => { stopping = true; if (engine) engine.kill(); });
