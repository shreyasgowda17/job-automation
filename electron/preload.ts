import { contextBridge, ipcRenderer } from 'electron';

const on = (ch: string) => (cb: (data: any) => void) => {
  const h = (_e: unknown, d: any) => cb(d);
  ipcRenderer.on(ch, h);
  return () => { ipcRenderer.removeListener(ch, h); };
};
const inv = (ch: string) => (...a: unknown[]) => ipcRenderer.invoke(ch, ...a);

contextBridge.exposeInMainWorld('api', {
  accounts: {
    list: inv('accounts:list'), link: inv('accounts:link'), connect: inv('accounts:connect'), sync: inv('accounts:sync'),
    update: inv('accounts:update'), remove: inv('accounts:delete'), pickResume: inv('accounts:pickResume')
  },
  run: { start: inv('run:start'), stop: inv('run:stop'), status: inv('run:status') },
  jobs: inv('jobs:list'),
  jobAnswers: inv('jobs:answers'),
  stats: inv('stats'),
  answers: { list: inv('answers:list'), set: inv('answers:set'), remove: inv('answers:delete') },
  settings: { get: inv('settings:get'), save: inv('settings:save') },
  relaunch: inv('app:relaunch'),
  version: inv('app:version'),
  installUpdate: inv('update:install'),
  onStatus: on('status'),
  onJobsChanged: on('jobs-changed'),
  onAccountsChanged: on('accounts-changed'),
  onQuestionsChanged: on('questions-changed'),
  onUpdate: on('update')
});
