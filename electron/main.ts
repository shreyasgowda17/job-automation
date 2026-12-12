import { app, BrowserWindow, ipcMain, Tray, Menu, nativeImage, dialog, Notification } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { Store } from './engine/db';
import { Scheduler } from './engine/scheduler';
import { DemoNaukriClient, PlaywrightNaukriClient } from './engine/naukri';
import { Account } from './engine/types';
import { initUpdater, installUpdateNow } from './updater';

const DEMO = process.env.JOBAUTO_DEMO !== '0';   // demo data until the Naukri engine is verified live
let win: BrowserWindow | null = null;
let tray: Tray | null = null;
let quitting = false;

if (!app.requestSingleInstanceLock()) app.quit();

const userData = () => app.getPath('userData');
const settingsFile = () => path.join(userData(), 'settings.json');
const defaults = { maxParallel: 2, minGapSec: 45, maxGapSec: 150, pollEveryMin: 20, startOnBoot: false, demo: DEMO };
type Settings = typeof defaults;
const loadSettings = (): Settings => { try { return { ...defaults, ...JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) }; } catch { return defaults; } };

let store: Store;
let scheduler: Scheduler;

function iconPath() {
  return app.isPackaged ? path.join(process.resourcesPath, 'icon.png') : path.join(__dirname, '..', 'build', 'icon.png');
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 820, minWidth: 980, minHeight: 640,
    title: 'Job Automation', icon: iconPath(), backgroundColor: '#F3F9F6', autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true }
  });
  const dev = process.env.VITE_DEV_SERVER_URL;
  dev ? win.loadURL(dev) : win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  // Closing the window keeps automation running in the tray.
  win.on('close', e => { if (!quitting) { e.preventDefault(); win?.hide(); } });
}

function createTray() {
  tray = new Tray(nativeImage.createFromPath(iconPath()).resize({ width: 16, height: 16 }));
  tray.setToolTip('Job Automation');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open Job Automation', click: () => { win?.show(); win?.focus(); } },
    { label: 'Stop all accounts', click: () => scheduler.stopAll() },
    { type: 'separator' },
    { label: 'Quit', click: () => { quitting = true; app.quit(); } }
  ]));
  tray.on('click', () => { win?.show(); win?.focus(); });
}

function seedDemo() {
  const base = { enabled: true, dailyCap: 40, minMatchScore: 55, blockedCompanies: ['Acme Staffing'], blockedKeywords: ['night shift'] };
  store.saveAccount({ ...base, id: randomUUID(), label: 'Python Backend (sample)', email: '', role: 'python backend developer',
    locations: ['Bengaluru', 'Remote'], minExperience: 2, maxExperience: 5, mustHave: ['python', 'django'] });
  store.saveAccount({ ...base, id: randomUUID(), label: 'Data Engineer (sample)', email: '', role: 'data engineer',
    locations: ['Pune', 'Remote'], minExperience: 1, maxExperience: 4, mustHave: ['spark', 'sql'] });
}

function wireIpc() {
  const profiles = path.join(userData(), 'profiles');
  ipcMain.handle('accounts:list', () => store.listAccounts());
  ipcMain.handle('accounts:save', (_e, a: Partial<Account>) => {
    const acc = { id: a.id ?? randomUUID(), enabled: true, dailyCap: 40, minMatchScore: 55, locations: [], mustHave: [],
      blockedCompanies: [], blockedKeywords: [], minExperience: 0, maxExperience: 30, ...a } as Account;
    store.saveAccount(acc); return acc;
  });
  ipcMain.handle('accounts:delete', (_e, id: string) => { scheduler.stop(id); store.deleteAccount(id); });
  ipcMain.handle('accounts:login', async (_e, id: string) => {
    try { await PlaywrightNaukriClient.openLoginWindow(profiles, id); return { ok: true }; }
    catch (e: any) { return { ok: false, error: e?.message ?? String(e) }; }
  });
  ipcMain.handle('accounts:pickResume', async () => {
    const r = await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: 'Resume', extensions: ['pdf', 'doc', 'docx'] }] });
    return r.canceled ? null : r.filePaths[0];
  });
  ipcMain.handle('run:start', (_e, id: string) => { void scheduler.start(id); });
  ipcMain.handle('demo:reset', () => { scheduler.stopAll(); store.listAccounts().forEach(a => store.deleteAccount(a.id)); seedDemo(); });
  ipcMain.handle('run:stop', (_e, id: string) => scheduler.stop(id));
  ipcMain.handle('run:status', () => scheduler.getStatus());
  ipcMain.handle('jobs:list', (_e, accountId: string | null) => store.recentJobs(accountId));
  ipcMain.handle('stats', (_e, accountId: string | null) => store.stats(accountId));
  ipcMain.handle('settings:get', () => loadSettings());
  ipcMain.handle('settings:save', (_e, s: Settings) => {
    fs.writeFileSync(settingsFile(), JSON.stringify(s, null, 2));
    if (!s.demo) Object.assign(scheduler.opts, s);
    app.setLoginItemSettings({ openAtLogin: s.startOnBoot, args: ['--hidden'] });
  });
  ipcMain.handle('app:version', () => app.getVersion());
  ipcMain.handle('app:relaunch', () => { quitting = true; app.relaunch(); app.quit(); });
  ipcMain.handle('update:install', () => { quitting = true; installUpdateNow(); });

  scheduler.on('status', s => {
    win?.webContents.send('status', s);
    if (s.state === 'needs-login' && Notification.isSupported())
      new Notification({ title: 'Job Automation', body: 'A Naukri account needs you to log in again.' }).show();
  });
  scheduler.on('job', () => win?.webContents.send('jobs-changed'));
}

app.whenReady().then(() => {
  app.setAppUserModelId('com.saltyyy.jobautomation');
  store = new Store(path.join(userData(), 'jobs.db'));
  const s = loadSettings();
  // Demo mode runs fast so the dashboard visibly fills up within seconds.
  const opts = s.demo ? { ...s, minGapSec: 3, maxGapSec: 8, pollEveryMin: 1, maxParallel: Math.max(2, s.maxParallel) } : s;
  scheduler = new Scheduler(store, acc => s.demo ? new DemoNaukriClient() : new PlaywrightNaukriClient(path.join(userData(), 'profiles'), acc.id), opts);
  if (s.demo && store.listAccounts().length === 0) seedDemo();
  wireIpc();
  createWindow();
  createTray();
  if (process.argv.includes('--hidden')) win?.hide();
  initUpdater(() => win);
});

app.on('second-instance', () => { win?.show(); win?.focus(); });
app.on('before-quit', () => { quitting = true; scheduler?.stopAll(); });
app.on('window-all-closed', () => { /* stay in tray */ });
