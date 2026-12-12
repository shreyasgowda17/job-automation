import { useEffect, useState } from 'react';
import DailyChart from '../components/DailyChart';
import type { Account, AccountStatus, JobRecord, Stats } from '../types';

const STATE_LABEL: Record<string, string> = {
  idle: 'Idle', running: 'Running', paused: 'Waiting', 'needs-login': 'Needs login', 'cap-reached': 'Daily cap reached', error: 'Error'
};

export default function Dashboard({ accounts, current, demo, onGoAccounts }: { accounts: Account[]; current: string | null; demo: boolean; onGoAccounts: () => void }) {
  const [stats, setStats] = useState<Stats | null>(null);
  const [jobs, setJobs] = useState<JobRecord[]>([]);
  const [status, setStatus] = useState<Record<string, AccountStatus>>({});
  const [filter, setFilter] = useState<'all' | 'applied' | 'skipped' | 'failed'>('all');

  const refresh = () => {
    window.api.stats(current).then(setStats);
    window.api.jobs(current).then(setJobs);
  };
  useEffect(() => {
    refresh();
    window.api.run.status().then(list => setStatus(Object.fromEntries(list.map(s => [s.accountId, s]))));
    const offJobs = window.api.onJobsChanged(refresh);
    const offStatus = window.api.onStatus(s => setStatus(prev => ({ ...prev, [s.accountId]: s })));
    const t = setInterval(refresh, 15_000);
    return () => { offJobs(); offStatus(); clearInterval(t); };
  }, [current]);

  const shown = accounts.filter(a => !current || a.id === current);
  const visibleJobs = jobs.filter(j => filter === 'all' || j.status === filter);
  const today = shown.reduce((n, a) => n + (status[a.id]?.appliedToday ?? 0), 0);
  const name = (id: string) => accounts.find(a => a.id === id)?.label ?? '';

  return (
    <div className="page">
      <header className="pagehead">
        <h1>{current ? name(current) : 'All accounts'}</h1>
        <div className="row">
          <button className="btn" disabled={shown.length === 0} onClick={() => shown.forEach(a => window.api.run.start(a.id))}>Start {current ? '' : 'all'}</button>
          <button className="btn ghost" onClick={() => shown.forEach(a => window.api.run.stop(a.id))}>Stop</button>
        </div>
      </header>

      {demo && (
        <div className="banner">
          <b>Demo mode.</b> Jobs here are sample data and nothing is sent to Naukri. Press <b>Start all</b> to watch the automation fill this page.
        </div>
      )}
      {accounts.length === 0 && (
        <div className="banner">No accounts yet. <button className="btn small" onClick={onGoAccounts}>Add your first account</button></div>
      )}

      <section className="tiles">
        <div className="tile"><span>Applied today</span><strong>{today}</strong></div>
        <div className="tile"><span>Applied total</span><strong>{stats?.applied ?? 0}</strong></div>
        <div className="tile"><span>Filtered out</span><strong>{stats?.skipped ?? 0}</strong></div>
        <div className="tile"><span>Failed</span><strong>{stats?.failed ?? 0}</strong></div>
      </section>

      <section className="grid2">
        <div className="card">
          <h2>Applications, last 14 days</h2>
          <DailyChart data={stats?.daily ?? []} />
        </div>
        <div className="card">
          <h2>Why jobs were skipped</h2>
          {stats?.skipReasons.length ? (
            <ul className="reasons">
              {stats.skipReasons.map(r => <li key={r.reason}><span>{r.reason}</span><b>{r.c}</b></li>)}
            </ul>
          ) : <p className="muted">Nothing skipped yet.</p>}
        </div>
      </section>

      <section className="card">
        <h2>Accounts</h2>
        {shown.length === 0 && <p className="muted">Add a Naukri account on the Accounts page to begin.</p>}
        <div className="acctlist">
          {shown.map(a => {
            const s = status[a.id];
            const state = s?.state ?? 'idle';
            return (
              <div key={a.id} className="acct">
                <div>
                  <div className="acctname">{a.label} <span className={`pill ${state}`}>{STATE_LABEL[state]}</span></div>
                  <div className="muted">{a.role} · {s?.appliedToday ?? 0}/{a.dailyCap} today{s?.message ? ` · ${s.message}` : ''}</div>
                </div>
                {state === 'running' || state === 'paused'
                  ? <button className="btn ghost small" onClick={() => window.api.run.stop(a.id)}>Stop</button>
                  : <button className="btn small" onClick={() => window.api.run.start(a.id)}>Start</button>}
              </div>
            );
          })}
        </div>
      </section>

      <section className="card">
        <div className="pagehead">
          <h2>Live activity</h2>
          <div className="seg">
            {(['all', 'applied', 'skipped', 'failed'] as const).map(f =>
              <button key={f} className={filter === f ? 'on' : ''} onClick={() => setFilter(f)}>{f}</button>)}
          </div>
        </div>
        <table>
          <thead><tr><th>Job</th><th>Company</th>{!current && <th>Account</th>}<th>Match</th><th>Status</th><th>When</th></tr></thead>
          <tbody>
            {visibleJobs.map(j => (
              <tr key={j.accountId + j.jobId}>
                <td><a href={j.url} target="_blank" rel="noreferrer">{j.title}</a><div className="muted">{j.location} · {j.experience}</div></td>
                <td>{j.company}</td>
                {!current && <td>{name(j.accountId)}</td>}
                <td>{j.score}</td>
                <td><span className={`pill ${j.status}`}>{j.status}</span>{j.reason && <div className="muted">{j.reason}</div>}</td>
                <td className="muted">{new Date(j.appliedAt ?? j.seenAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {visibleJobs.length === 0 && <p className="muted">No activity yet.</p>}
      </section>
    </div>
  );
}
