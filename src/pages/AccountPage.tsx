import { useState } from 'react';
import DailyChart from '../components/DailyChart';
import Tiles from '../components/Tiles';
import Activity from '../components/Activity';
import { useLive } from '../components/useLive';
import type { Account, AccountStatus } from '../types';

export const STATE_LABEL: Record<string, string> = {
  idle: 'Idle', running: 'Running', paused: 'Waiting for a slot', 'needs-login': 'Needs login', 'cap-reached': 'Paused for today', error: 'Error'
};
const csv = (s: string) => s.split(',').map(x => x.trim()).filter(Boolean);

export default function AccountPage({ account: a, status, onDeleted }: { account: Account; status?: AccountStatus; onDeleted: () => void }) {
  const { stats, jobs } = useLive(a.id);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  const [edit, setEdit] = useState(false);
  const [draft, setDraft] = useState<Account>(a);
  const st = status?.state ?? 'idle';
  const running = st === 'running' || st === 'paused';
  const p = a.profile;

  const act = async (label: string, fn: () => Promise<{ ok: boolean; error?: string }>) => {
    setBusy(label); setMsg('');
    const r = await fn();
    setBusy(null);
    setMsg(r.ok ? (label === 'connect' ? 'Connected. Profile read from Naukri.' : 'Profile refreshed from Naukri.') : r.error ?? 'Something went wrong');
  };
  const save = async () => { await window.api.accounts.update(a.id, draft); setEdit(false); setMsg('Saved. Running automation picks this up on its next round.'); };
  const set = <K extends keyof Account>(k: K, v: Account[K]) => setDraft(d => ({ ...d, [k]: v }));
  const setPref = (k: keyof Account['prefs'], v: unknown) => setDraft(d => ({ ...d, prefs: { ...d.prefs, [k]: v } }));

  return (
    <div className="page">
      <header className="pagehead">
        <div>
          <h1>{p.name ?? a.label}</h1>
          <div className="row conn">
            <span className={`pill ${a.connected ? 'applied' : 'needs-login'}`}>{a.connected ? 'Connected to Naukri' : 'Not connected'}</span>
            <span className={`pill ${st}`}>{STATE_LABEL[st]}</span>
            {status?.message && <span className="muted">{status.message}</span>}
          </div>
        </div>
        <div className="row">
          {!a.connected
            ? <button className="btn" disabled={!!busy} onClick={() => act('connect', () => window.api.accounts.connect(a.id))}>{busy === 'connect' ? 'Waiting for login…' : 'Connect Naukri'}</button>
            : running ? <button className="btn ghost" onClick={() => window.api.run.stop(a.id)}>Stop</button>
            : <button className="btn" onClick={() => window.api.run.start(a.id)}>Start automation</button>}
        </div>
      </header>
      {busy === 'connect' && <div className="banner">Log in to Naukri in the Edge window that opened. It closes by itself once you're in.</div>}
      {msg && <div className="banner">{msg}</div>}

      <Tiles s={stats} />

      <section className="grid2">
        <div className="card">
          <div className="pagehead">
            <h2>From your Naukri profile</h2>
            <div className="row">
              <button className="btn ghost small" disabled={!!busy || !a.connected} onClick={() => act('sync', () => window.api.accounts.sync(a.id))}>{busy === 'sync' ? 'Reading…' : 'Refresh from Naukri'}</button>
              <button className="btn ghost small" onClick={() => { setDraft(a); setEdit(!edit); }}>{edit ? 'Close' : 'Preferences'}</button>
            </div>
          </div>
          {!p.syncedAt && <p className="muted">Connect this account to read your profile.</p>}
          {p.syncedAt && (
            <dl className="profile">
              <dt>Searching for</dt><dd>{a.roleOverride || [...p.desiredRoles, p.designation].filter(Boolean).slice(0, 2).join(', ') || <i>no role found, set one in Preferences</i>}</dd>
              <dt>Experience</dt><dd>{p.totalExpYears ?? '?'} years</dd>
              <dt>Locations</dt><dd>{(a.locationsOverride?.length ? a.locationsOverride : [...p.preferredLocations, p.currentLocation].filter(Boolean)).join(', ') || 'Any'}</dd>
              <dt>Skills</dt><dd className="chips">{p.skills.slice(0, 18).map(s => <span key={s} className="chip">{s}</span>)}</dd>
              <dt>Current CTC</dt><dd>{p.currentCtcLakhs ? `${p.currentCtcLakhs} LPA` : '—'}</dd>
              <dt>Answers use</dt><dd>{a.prefs.virtualInterviewOnly ? 'Virtual interviews only' : 'Any interview mode'} · {a.prefs.immediateJoiner ? 'Immediate joiner' : p.noticePeriod ?? 'Notice per profile'} · jobs from last {a.freshnessDays === 1 ? '24 hours' : `${a.freshnessDays} days`}</dd>
              <dt>Last read</dt><dd className="muted">{new Date(p.syncedAt).toLocaleString()}</dd>
            </dl>
          )}
          {a.importInfo && (!p.skills.length || p.totalExpYears === undefined) && (
            <details className="diag">
              <summary>Import details (send me a screenshot of this)</summary>
              <div>Found: {a.importInfo.found.join(', ') || 'nothing'}</div>
              {a.importInfo.api.map(x => <div key={x.url}>API {x.url} → {x.status} · keys: {x.keys.slice(0, 30).join(', ') || '—'}</div>)}
              <div>Pages: {a.importInfo.pages.map(x => `${x.url.split('/').slice(-2).join('/')} ${x.status}`).join(' · ') || 'none captured'}</div>
            </details>
          )}
        </div>
        <div className="card">
          <h2>Applied per day</h2>
          <DailyChart data={stats?.daily ?? []} />
          <h2 style={{ marginTop: 14 }}>Why jobs were skipped</h2>
          {stats?.skipReasons.length ? <ul className="reasons">{stats.skipReasons.slice(0, 4).map(r => <li key={r.reason}><span>{r.reason}</span><b>{r.c}</b></li>)}</ul>
            : <p className="muted">Nothing skipped yet.</p>}
        </div>
      </section>

      {edit && (
        <section className="card form">
          <h2>Preferences for this account</h2>
          <div className="fields">
            <label className="check"><input type="checkbox" checked={draft.prefs.virtualInterviewOnly} onChange={e => setPref('virtualInterviewOnly', e.target.checked)} /> Virtual interviews only</label>
            <label className="check"><input type="checkbox" checked={draft.prefs.immediateJoiner} onChange={e => setPref('immediateJoiner', e.target.checked)} /> Immediate joiner</label>
            <label className="check"><input type="checkbox" checked={draft.prefs.willingToRelocate} onChange={e => setPref('willingToRelocate', e.target.checked)} /> Open to relocation / office work</label>
            <label className="check"><input type="checkbox" checked={draft.useRecommended} onChange={e => set('useRecommended', e.target.checked)} /> Also apply to Naukri's recommended jobs</label>
            <label>Expected CTC (LPA)<input type="number" step="0.5" value={draft.prefs.expectedCtcLakhs ?? ''} placeholder={p.currentCtcLakhs ? `auto: ${Math.round(p.currentCtcLakhs * 13) / 10}` : ''} onChange={e => setPref('expectedCtcLakhs', e.target.value ? +e.target.value : undefined)} /></label>
            <label>Jobs posted in the last
              <select value={draft.freshnessDays} onChange={e => set('freshnessDays', +e.target.value)}>
                <option value={1}>24 hours</option><option value={3}>3 days</option><option value={7}>7 days</option><option value={15}>15 days</option>
              </select>
            </label>
            <label>Daily limit (0 = until Naukri's own limit)<input type="number" min={0} value={draft.dailyCap} onChange={e => set('dailyCap', +e.target.value)} /></label>
            <label>Minimum match score (0-100)<input type="number" min={0} max={100} value={draft.minMatchScore} onChange={e => set('minMatchScore', +e.target.value)} /></label>
            <label>Roles to search (blank = from Naukri profile)<input value={draft.roleOverride ?? ''} placeholder={[...p.desiredRoles, p.designation].filter(Boolean).slice(0, 2).join(', ')} onChange={e => set('roleOverride', e.target.value)} /></label>
            <label>Locations (blank = from Naukri profile)<input value={draft.locationsOverride?.join(', ') ?? ''} placeholder={[...p.preferredLocations, p.currentLocation].filter(Boolean).join(', ')} onChange={e => set('locationsOverride', csv(e.target.value))} /></label>
            <label>Never apply to these companies<input value={draft.blockedCompanies.join(', ')} onChange={e => set('blockedCompanies', csv(e.target.value))} /></label>
            <label>Skip jobs mentioning<input value={draft.blockedKeywords.join(', ')} placeholder="bond, night shift" onChange={e => set('blockedKeywords', csv(e.target.value))} /></label>
          </div>
          <div className="row">
            <button className="btn" onClick={save}>Save preferences</button>
            <button className="btn ghost" onClick={() => setEdit(false)}>Cancel</button>
            <span style={{ flex: 1 }} />
            <button className="btn ghost danger small" onClick={async () => { await window.api.accounts.remove(a.id); onDeleted(); }}>Unlink account</button>
          </div>
        </section>
      )}

      <Activity jobs={jobs} accounts={[a]} showAccount={false} />
    </div>
  );
}
