import { app, BrowserWindow, ipcMain, dialog, Notification } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { Store, normalizeAccount } from './engine/db';
import { Scheduler } from './engine/scheduler';
import { DemoNaukriClient, NaukriClient, PlaywrightNaukriClient } from './engine/naukri';
import { Account } from './engine/types';
import { initUpdater, installUpdateNow } from './updater';

let win: BrowserWindow | null = null;

if (!app.requestSingleInstanceLock()) app.quit();

const userData = () => app.getPath('userData');
const profiles = () => path.join(userData(), 'profiles');
const settingsFile = () => path.join(userData(), 'settings.json');
const defaults = { maxParallel: 2, minGapSec: 40, maxGapSec: 120, pollEveryMin: 10, startOnBoot: false, demo: false };
type Settings = typeof defaults;
const loadSettings = (): Settings => { try { return { ...defaults, ...JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) }; } catch { return defaults; } };

let store: Store;
let scheduler: Scheduler;
let settings: Settings;

const iconPath = () => app.isPackaged ? path.join(process.resourcesPath, 'icon.png') : path.join(__dirname, '..', 'build', 'icon.png');
const send = (ch: string, data?: unknown) => win?.webContents.send(ch, data);
const clientFor = (acc: Pick<Account, 'id'>): NaukriClient => settings.demo ? new DemoNaukriClient() : new PlaywrightNaukriClient(profiles(), acc.id);

function createWindow() {
  win = new BrowserWindow({
    width: 1320, height: 860, minWidth: 1020, minHeight: 660,
    title: 'Job Automation', icon: iconPath(), backgroundColor: '#F3F9F6', autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true }
  });
  const dev = process.env.VITE_DEV_SERVER_URL;
  dev ? win.loadURL(dev) : win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  win.on('closed', () => { win = null; });
}

function blankAccount(): Account {
  return normalizeAccount({ id: randomUUID(), label: 'New Naukri account', connected: false, profile: {} });
}

/** Pull role, skills, experience etc. from the logged-in Naukri profile and store them on the account. */
async function syncProfile(id: string): Promise<Account> {
  const acc = store.listAccounts().find(a => a.id === id);
  if (!acc) throw new Error('Account not found');
  const client = clientFor(acc);
  try {
    if (!(await client.isLoggedIn())) { store.saveAccount({ ...acc, connected: false }); throw new Error('Not logged in to Naukri yet'); }
    const { profile, raw, diagnostics } = await client.syncProfile();
    try {
      fs.mkdirSync(path.join(userData(), 'debug'), { recursive: true });
      fs.writeFileSync(path.join(userData(), 'debug', `profile-${id}.json`), JSON.stringify(raw, null, 1));
    } catch { /* debug only */ }
    const merged = { ...acc.profile, ...Object.fromEntries(Object.entries(profile).filter(([, v]) => v !== undefined && !(Array.isArray(v) && v.length === 0))) };
    const updated: Account = { ...acc, connected: true, profile: merged as Account['profile'], importInfo: diagnostics,
      label: profile.name ? `${profile.name}${profile.designation ? ' · ' + profile.designation : ''}` : acc.label };
    store.saveAccount(updated);
    return updated;
  } finally { await client.close().catch(() => {}); }
}

async function connect(id: string): Promise<{ ok: boolean; error?: string; account?: Account }> {
  scheduler.stop(id);
  try {
    if (!settings.demo) await PlaywrightNaukriClient.openLoginWindow(profiles(), id);
    const account = await syncProfile(id);
    send('accounts-changed');
    return { ok: true, account };
  } catch (e: any) {
    send('accounts-changed');
    return { ok: false, error: e?.message ?? String(e) };
  }
}

function wireIpc() {
  ipcMain.handle('accounts:list', () => store.listAccounts());
  ipcMain.handle('accounts:link', async () => {
    const acc = blankAccount();
    store.saveAccount(acc);
    const r = await connect(acc.id);
    if (!r.ok && !store.listAccounts().find(a => a.id === acc.id)?.connected) {
      // Keep the placeholder so the user can retry "Connect Naukri" without losing it.
    }
    return { ...r, id: acc.id };
  });
  ipcMain.handle('accounts:connect', (_e, id: string) => connect(id));
  ipcMain.handle('accounts:sync', async (_e, id: string) => {
    try { const a = await syncProfile(id); send('accounts-changed'); return { ok: true, account: a }; }
    catch (e: any) { return { ok: false, error: e?.message ?? String(e) }; }
  });
  ipcMain.handle('accounts:update', (_e, id: string, patch: Partial<Account>) => {
    const acc = store.listAccounts().find(a => a.id === id);
    if (!acc) return null;
    const next = normalizeAccount({ ...acc, ...patch, id, profile: { ...acc.profile, ...(patch.profile ?? {}) }, prefs: { ...acc.prefs, ...(patch.prefs ?? {}) } });
    store.saveAccount(next);
    send('accounts-changed');
    return next;
  });
  ipcMain.handle('accounts:delete', (_e, id: string) => {
    scheduler.stop(id); store.deleteAccount(id);
    fs.rm(path.join(profiles(), id), { recursive: true, force: true }, () => {});
    send('accounts-changed');
  });
  ipcMain.handle('accounts:pickResume', async () => {
    const r = await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: 'Resume', extensions: ['pdf', 'doc', 'docx'] }] });
    return r.canceled ? null : r.filePaths[0];
  });
  ipcMain.handle('run:start', (_e, id: string) => { void scheduler.start(id); });
  ipcMain.handle('run:stop', (_e, id: string) => scheduler.stop(id));
  ipcMain.handle('run:status', () => scheduler.getStatus());
  ipcMain.handle('jobs:list', (_e, accountId: string | null) => store.recentJobs(accountId));
  ipcMain.handle('jobs:answers', (_e, accountId: string, jobId: string) => store.answersFor(accountId, jobId));
  ipcMain.handle('stats', (_e, accountId: string | null) => store.stats(accountId));
  ipcMain.handle('answers:list', () => store.savedAnswers());
  ipcMain.handle('answers:set', (_e, q: string, a: string | null) => { store.setAnswer(q, a?.trim() ? a.trim() : null); store.retryNeedsAnswer(); });
  ipcMain.handle('answers:delete', (_e, q: string) => store.deleteQuestion(q));
  ipcMain.handle('settings:get', () => settings);
  ipcMain.handle('settings:save', (_e, s: Settings) => {
    const demoChanged = s.demo !== settings.demo;
    settings = { ...settings, ...s };
    fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2));
    Object.assign(scheduler.opts, runOpts());
    app.setLoginItemSettings({ openAtLogin: settings.startOnBoot });
    if (demoChanged) { scheduler.stopAll(); if (settings.demo && store.listAccounts().length === 0) seedDemo(); send('accounts-changed'); }
  });
  ipcMain.handle('app:version', () => app.getVersion());
  ipcMain.handle('app:relaunch', () => { app.relaunch(); app.quit(); });
  ipcMain.handle('update:install', () => installUpdateNow());

  scheduler.on('status', s => {
    send('status', s);
    if (s.state === 'needs-login' && Notification.isSupported())
      new Notification({ title: 'Job Automation', body: 'A Naukri account needs you to log in again.' }).show();
  });
  scheduler.on('job', () => send('jobs-changed'));
  scheduler.on('accounts', () => send('accounts-changed'));
  scheduler.on('questions', () => send('questions-changed'));
}

const runOpts = () => settings.demo ? { ...settings, minGapSec: 2, maxGapSec: 6, pollEveryMin: 1 } : settings;

async function seedDemo() {
  const acc = { ...blankAccount(), label: 'Demo User · Python Backend Developer', connected: true };
  acc.profile = (await new DemoNaukriClient().syncProfile()).profile;
  store.saveAccount(acc);
  send('accounts-changed');
}

app.whenReady().then(() => {
  app.setAppUserModelId('com.saltyyy.jobautomation');
  settings = loadSettings();
  store = new Store(path.join(userData(), 'jobs.db'));
  scheduler = new Scheduler(store, clientFor, runOpts());
  // Accounts created by 0.1/0.2 (manual form, demo samples) are replaced by Naukri-linked accounts.
  for (const a of store.listAccounts()) if (!a.profile.syncedAt && !a.connected) store.deleteAccount(a.id);
  wireIpc();
  createWindow();
  if (settings.demo && store.listAccounts().length === 0) void seedDemo();
  initUpdater(() => win);
});

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.on('before-quit', () => scheduler?.stopAll());
// Closing the window quits the app. Automation runs while the app is open.
app.on('window-all-closed', () => app.quit());
