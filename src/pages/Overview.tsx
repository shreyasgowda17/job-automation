import DailyChart from '../components/DailyChart';
import Tiles from '../components/Tiles';
import Activity from '../components/Activity';
import { useLive } from '../components/useLive';
import { STATE_LABEL } from './AccountPage';
import type { Account, AccountStatus } from '../types';

export default function Overview({ accounts, status, onOpen, onLink }: { accounts: Account[]; status: Record<string, AccountStatus>; onOpen: (id: string) => void; onLink: () => void }) {
  const { stats, jobs } = useLive(null);
  const connected = accounts.filter(a => a.connected);
  return (
    <div className="page">
      <header className="pagehead">
        <h1>Overview</h1>
        <div className="row">
          <button className="btn" disabled={!connected.length} onClick={() => connected.forEach(a => window.api.run.start(a.id))}>Start all</button>
          <button className="btn ghost" onClick={() => accounts.forEach(a => window.api.run.stop(a.id))}>Stop all</button>
        </div>
      </header>

      {accounts.length === 0 && (
        <div className="hero card">
          <h2>Link your first Naukri account</h2>
          <p>Just log in. Your role, skills, experience and locations come from your Naukri profile, and the app starts applying in the background.</p>
          <button className="btn" onClick={onLink}>+ Link Naukri account</button>
        </div>
      )}

      <Tiles s={stats} />

      {accounts.length > 0 && (
        <section className="acctcards">
          {accounts.map(a => {
            const s = status[a.id]; const st = s?.state ?? 'idle';
            const running = st === 'running' || st === 'paused';
            return (
              <div key={a.id} className="card acctcard" onClick={() => onOpen(a.id)}>
                <div className="acctname">{a.profile.name ?? a.label} <span className={`pill ${a.connected ? st : 'needs-login'}`}>{a.connected ? STATE_LABEL[st] : 'Not connected'}</span></div>
                <div className="muted">{a.profile.designation ?? '—'} · {a.profile.totalExpYears ?? '?'} yrs</div>
                <div className="big">{s?.appliedToday ?? 0}<small> applied today</small></div>
                <div className="muted ellipsis">{s?.message ?? ' '}</div>
                <div className="row" onClick={e => e.stopPropagation()}>
                  {running ? <button className="btn ghost small" onClick={() => window.api.run.stop(a.id)}>Stop</button>
                    : <button className="btn small" disabled={!a.connected} onClick={() => window.api.run.start(a.id)}>Start</button>}
                </div>
              </div>
            );
          })}
        </section>
      )}

      <section className="grid2">
        <div className="card"><h2>Applied per day, all accounts</h2><DailyChart data={stats?.daily ?? []} /></div>
        <div className="card">
          <h2>Why jobs were skipped</h2>
          {stats?.skipReasons.length ? <ul className="reasons">{stats.skipReasons.map(r => <li key={r.reason}><span>{r.reason}</span><b>{r.c}</b></li>)}</ul>
            : <p className="muted">Nothing skipped yet.</p>}
        </div>
      </section>
      <Activity jobs={jobs} accounts={accounts} showAccount />
    </div>
  );
}
