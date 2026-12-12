import { contextBridge, ipcRenderer } from 'electron';

const on = (ch: string) => (cb: (data: any) => void) => {
  const h = (_e: unknown, d: any) => cb(d);
  ipcRenderer.on(ch, h);
  return () => { ipcRenderer.removeListener(ch, h); };
};

contextBridge.exposeInMainWorld('api', {
  accounts: {
    list: () => ipcRenderer.invoke('accounts:list'),
    save: (a: unknown) => ipcRenderer.invoke('accounts:save', a),
    remove: (id: string) => ipcRenderer.invoke('accounts:delete', id),
    login: (id: string) => ipcRenderer.invoke('accounts:login', id),
    pickResume: () => ipcRenderer.invoke('accounts:pickResume')
  },
  run: {
    start: (id: string) => ipcRenderer.invoke('run:start', id),
    stop: (id: string) => ipcRenderer.invoke('run:stop', id),
    status: () => ipcRenderer.invoke('run:status')
  },
  jobs: (accountId: string | null) => ipcRenderer.invoke('jobs:list', accountId),
  stats: (accountId: string | null) => ipcRenderer.invoke('stats', accountId),
  settings: { get: () => ipcRenderer.invoke('settings:get'), save: (s: unknown) => ipcRenderer.invoke('settings:save', s) },
  resetDemo: () => ipcRenderer.invoke('demo:reset'),
  relaunch: () => ipcRenderer.invoke('app:relaunch'),
  version: () => ipcRenderer.invoke('app:version'),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  onStatus: on('status'),
  onJobsChanged: on('jobs-changed'),
  onUpdate: on('update')
});
