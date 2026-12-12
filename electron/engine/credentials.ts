import { safeStorage, app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

/** Passwords are encrypted with Windows DPAPI (via Electron safeStorage) and stored only on this PC. */
const file = () => path.join(app.getPath('userData'), 'credentials.bin');

function readAll(): Record<string, string> {
  try {
    const buf = fs.readFileSync(file());
    return JSON.parse(safeStorage.decryptString(buf));
  } catch { return {}; }
}
function writeAll(data: Record<string, string>) {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('OS encryption unavailable; refusing to store password');
  fs.writeFileSync(file(), safeStorage.encryptString(JSON.stringify(data)));
}

export const credentials = {
  get: (accountId: string): string | undefined => readAll()[accountId],
  set: (accountId: string, password: string) => { const d = readAll(); d[accountId] = password; writeAll(d); },
  remove: (accountId: string) => { const d = readAll(); delete d[accountId]; writeAll(d); }
};
