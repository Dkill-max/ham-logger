// NEM Logger - Copyright (C) 2026 Nemury Valladares, W4NEM
// Free software under the GNU GPL v3 or later; see LICENSE. No warranty.
// Update prompts for NEM Logger: checks GitHub Releases at start-up, every 6 hours and from Help → Check for updates.
// Installer (Windows), AppImage and .deb copies download and install the update; portable copies open the download page.
'use strict';
const { app, dialog, shell, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const RELEASES = 'https://github.com/Dkill-max/ham-logger/releases/latest';
let autoUpdater = null, win = () => BrowserWindow.getAllWindows()[0], busy = false, manual = false, log = () => {};
const prefsFile = () => path.join(app.getPath('userData'), 'updates.json');
const prefs = () => { try { return JSON.parse(fs.readFileSync(prefsFile(), 'utf8')); } catch (_) { return {}; } };
// test hook: NEM_UPDATE_ANSWERS="0,0" answers the dialogs in order (automated tests only)
const answers = (process.env.NEM_UPDATE_ANSWERS || '').split(',').filter(Boolean).map(Number);
const ask = (opts) => (answers.length ? Promise.resolve({ response: answers.shift() }) : dialog.showMessageBox(win(), opts));
const savePrefs = (p) => { try { fs.writeFileSync(prefsFile(), JSON.stringify(p)); } catch (_) {} };

// Which kind of copy is this? Only installed copies can replace themselves.
function installKind() {
  if (process.platform === 'win32') {
    if (process.env.PORTABLE_EXECUTABLE_DIR) return 'portable';
    return fs.existsSync(path.join(path.dirname(process.execPath), 'Uninstall NEM Logger.exe')) ? 'nsis' : 'zip';
  }
  if (process.platform === 'linux') {
    if (process.env.APPIMAGE) return 'appimage';
    try { if (fs.readFileSync(path.join(process.resourcesPath, 'package-type'), 'utf8').trim() === 'deb') return 'deb'; } catch (_) {}
    return 'other';
  }
  return 'other';
}
const canInstall = () => ['nsis', 'appimage', 'deb'].includes(installKind());

const plainNotes = (n) => {
  const t = Array.isArray(n) ? n.map((x) => x.note).join('\n') : String(n || '');
  return t.replace(/<\/(p|li|h\d)>/gi, '\n').replace(/<li>/gi, '• ').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\n{3,}/g, '\n\n').trim().slice(0, 1200);
};

async function onAvailable(info) {
  log(`update: ${info.version} is available (have ${app.getVersion()})`);
  const p = prefs();
  if (!manual && p.skip === info.version) { log(`update ${info.version} skipped by user`); return; }
  const installable = canInstall();
  const { response } = await ask({
    type: 'info', title: 'Update available', noLink: true, cancelId: 1, defaultId: 0,
    message: `NEM Logger ${info.version} is available`,
    detail: `You have ${app.getVersion()}.\n\n${plainNotes(info.releaseNotes) || 'See the release page for what\'s new.'}` +
      (installable ? (installKind() === 'deb' ? '\n\nInstalling asks for your password (it updates the system package).' : '')
        : process.platform === 'darwin' ? `\n\nThe download page will open: download NEM-Logger-${info.version}-mac.dmg, open it and drag NEM Logger into Applications (choose Replace). Your log and settings are kept.`
        : '\n\nThis copy can\'t update itself, so the download page will open.'),
    buttons: [installable ? 'Download and install' : 'Open download page', 'Later', 'Skip this version'],
  });
  if (response === 2) { savePrefs({ ...p, skip: info.version }); return; }
  if (response !== 0) return;
  if (!installable) { shell.openExternal(RELEASES); return; }
  if (!autoUpdater) return;
  win() && win().setProgressBar(0.01);
  autoUpdater.downloadUpdate().catch((e) => failed(e));
}

async function onDownloaded(info) {
  win() && win().setProgressBar(-1);
  const { response } = await ask({
    type: 'info', title: 'Update ready', noLink: true, cancelId: 1, defaultId: 0,
    message: `NEM Logger ${info.version} is ready to install`,
    detail: 'NEM Logger will close, install the update and start again. Your log and settings are kept.',
    buttons: ['Restart and install', 'Install when I close NEM Logger'],
  });
  if (response === 0) setImmediate(() => autoUpdater.quitAndInstall(false, true));
  else autoUpdater.autoInstallOnAppQuit = true;
}

function failed(e) {
  busy = false; win() && win().setProgressBar(-1);
  log('update error: ' + (e && e.message));
  if (manual) {
    dialog.showMessageBox(win(), { type: 'warning', message: 'Could not check for updates', detail: `${(e && e.message || '').split('\n')[0]}\n\nYou can always download the latest version from the release page.`,
      buttons: ['Open release page', 'OK'], cancelId: 1 }).then(({ response }) => response === 0 && shell.openExternal(RELEASES));
  }
}

function setup({ logger } = {}) {
  if (logger) log = logger;
  if (!canInstall() && (app.isPackaged || process.env.NEM_UPDATE_API)) {   // portable / zip copies
    setTimeout(() => check(false), 8000); setInterval(() => check(false), 6 * 3600e3); return;
  }
  if (!app.isPackaged && !process.env.NEM_UPDATE_TEST) return;
  try { ({ autoUpdater } = require('electron-updater')); } catch (e) { log('updater unavailable: ' + e.message); return; }
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.allowPrerelease = false;
  autoUpdater.logger = { info: (m) => log('update: ' + m), warn: (m) => log('update warn: ' + m), error: (m) => log('update error: ' + m), debug: () => {} };
  if (process.env.NEM_UPDATE_TEST) { autoUpdater.forceDevUpdateConfig = true; autoUpdater.setFeedURL({ provider: 'generic', url: process.env.NEM_UPDATE_TEST }); }
  autoUpdater.on('update-available', (info) => { busy = false; onAvailable(info); });
  autoUpdater.on('update-not-available', () => {
    busy = false;
    if (manual) dialog.showMessageBox(win(), { type: 'info', message: 'NEM Logger is up to date', detail: `You have the latest version, ${app.getVersion()}.`, buttons: ['OK'] });
  });
  autoUpdater.on('download-progress', (p) => win() && win().setProgressBar(Math.max(0.01, p.percent / 100)));
  autoUpdater.on('update-downloaded', onDownloaded);
  autoUpdater.on('error', failed);
  setTimeout(() => check(false), 8000);
  setInterval(() => check(false), 6 * 3600e3);
}

// Copies that can't update themselves (portable, zip) just ask GitHub for the latest release.
const newer = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };
async function simpleCheck() {
  try {
    const r = await fetch(process.env.NEM_UPDATE_API || 'https://api.github.com/repos/Dkill-max/ham-logger/releases/latest',
      { headers: { 'User-Agent': `NEMLogger/${app.getVersion()}`, Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error(`GitHub answered ${r.status}`);
    const rel = await r.json(), v = String(rel.tag_name || '').replace(/^v/, '');
    busy = false;
    if (v && newer(v, app.getVersion())) return onAvailable({ version: v, releaseNotes: rel.body || '' });
    log(`update: ${app.getVersion()} is the latest (${v})`);
    if (manual) dialog.showMessageBox(win(), { type: 'info', message: 'NEM Logger is up to date', detail: `You have the latest version, ${app.getVersion()}.`, buttons: ['OK'] });
  } catch (e) { failed(e); }
}

function check(isManual) {
  if (!canInstall() && (app.isPackaged || process.env.NEM_UPDATE_API)) {
    if (busy) return;
    busy = true; manual = isManual; return simpleCheck();
  }
  if (!autoUpdater) {
    if (isManual) dialog.showMessageBox(win(), { type: 'info', message: 'Updates are checked in the installed program', detail: `This is a development copy (${app.getVersion()}).`, buttons: ['OK'] });
    return;
  }
  if (busy) return;
  busy = true; manual = isManual;
  autoUpdater.checkForUpdates().catch((e) => failed(e));
}

module.exports = { setup, check, installKind };
