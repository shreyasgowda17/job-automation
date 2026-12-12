import { autoUpdater } from 'electron-updater';
import { BrowserWindow, app } from 'electron';

/**
 * Checks the GitHub Releases feed (configured in package.json > build.publish).
 * Downloads silently; installs on next quit, or immediately if the user clicks "Restart".
 */
export function initUpdater(win: () => BrowserWindow | null) {
  if (!app.isPackaged) return;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  const send = (state: string, info?: unknown) => win()?.webContents.send('update', { state, info });
  autoUpdater.on('checking-for-update', () => send('checking'));
  autoUpdater.on('update-available', i => send('downloading', i.version));
  autoUpdater.on('update-not-available', () => send('latest'));
  autoUpdater.on('download-progress', p => send('progress', Math.round(p.percent)));
  autoUpdater.on('update-downloaded', i => send('ready', i.version));
  autoUpdater.on('error', e => send('error', e.message));
  const check = () => autoUpdater.checkForUpdates().catch(() => {});
  check();
  setInterval(check, 3 * 60 * 60 * 1000);
}

export const installUpdateNow = () => autoUpdater.quitAndInstall();
