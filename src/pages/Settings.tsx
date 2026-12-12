import { useEffect, useState } from 'react';
import type { Settings } from '../types';

export default function SettingsPage() {
  const [s, setS] = useState<Settings | null>(null);
  const [saved, setSaved] = useState(false);
  useEffect(() => { window.api.settings.get().then(setS); }, []);
  if (!s) return null;
  const set = (k: keyof Settings, v: unknown) => { setSaved(false); setS({ ...s, [k]: v }); };

  return (
    <div className="page">
      <header className="pagehead"><h1>Settings</h1></header>
      <div className="card form">
        <div className="fields">
          <label>Accounts running at the same time
            <input type="number" min={1} max={4} value={s.maxParallel} onChange={e => set('maxParallel', +e.target.value)} />
            <small className="muted">2 is recommended. More raises the chance Naukri flags the accounts.</small>
          </label>
          <label>Re-check for new jobs every (minutes)<input type="number" min={5} value={s.pollEveryMin} onChange={e => set('pollEveryMin', +e.target.value)} /></label>
          <label>Gap between applies, min (seconds)<input type="number" min={10} value={s.minGapSec} onChange={e => set('minGapSec', +e.target.value)} /></label>
          <label>Gap between applies, max (seconds)<input type="number" min={s.minGapSec} value={s.maxGapSec} onChange={e => set('maxGapSec', +e.target.value)} /></label>
          <label className="check"><input type="checkbox" checked={s.startOnBoot} onChange={e => set('startOnBoot', e.target.checked)} /> Start with Windows (in the tray)</label>
          <label className="check"><input type="checkbox" checked={s.demo} onChange={e => set('demo', e.target.checked)} /> Demo mode (sample jobs, never touches Naukri). Turn off to apply for real.</label>
        </div>
        <div className="row">
          <button className="btn" onClick={async () => { await window.api.settings.save(s); setSaved(true); }}>Save</button>
          {saved && <><span className="muted">Saved.</span><button className="btn ghost small" onClick={() => window.api.relaunch()}>Restart app to apply</button></>}
        </div>
      </div>
    </div>
  );
}
