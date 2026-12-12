import { useState } from 'react';
import type { Account, JobRecord } from '../types';

export default function Activity({ jobs, accounts, showAccount }: { jobs: JobRecord[]; accounts: Account[]; showAccount: boolean }) {
  const [filter, setFilter] = useState<'all' | 'applied' | 'skipped' | 'failed'>('all');
  const [open, setOpen] = useState<string | null>(null);
  const [qa, setQa] = useState<{ question: string; answer: string | null; source: string | null }[]>([]);
  const shown = jobs.filter(j => filter === 'all' || j.status === filter);
  const name = (id: string) => { const a = accounts.find(x => x.id === id); return a?.profile.name ?? a?.label ?? ''; };
  const toggle = async (j: JobRecord) => {
    const key = j.accountId + j.jobId;
    if (open === key) { setOpen(null); return; }
    setQa(await window.api.jobAnswers(j.accountId, j.jobId)); setOpen(key);
  };
  const label = (s: string) => s === 'failed' ? 'not applied' : s;

  return (
    <section className="card">
      <div className="pagehead">
        <h2>Live activity</h2>
        <div className="seg">
          {(['all', 'applied', 'skipped', 'failed'] as const).map(f =>
            <button key={f} className={filter === f ? 'on' : ''} onClick={() => setFilter(f)}>{label(f)}</button>)}
        </div>
      </div>
      <table>
        <thead><tr><th>Job</th><th>Company</th>{showAccount && <th>Account</th>}<th>Match</th><th>Result</th><th>When</th></tr></thead>
        <tbody>
          {shown.map(j => {
            const key = j.accountId + j.jobId;
            return [
              <tr key={key} className="clickable" onClick={() => toggle(j)}>
                <td><span className="jt">{j.title}</span><div className="muted">{j.location} · {j.experience}{j.source === 'recommended' ? ' · recommended' : ''}</div></td>
                <td>{j.company}</td>
                {showAccount && <td>{name(j.accountId)}</td>}
                <td>{j.score}</td>
                <td><span className={`pill ${j.status}`}>{label(j.status)}</span>{j.reason && <div className="muted">{j.reason}</div>}</td>
                <td className="muted">{new Date(j.appliedAt ?? j.seenAt).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</td>
              </tr>,
              open === key && (
                <tr key={key + '-qa'} className="qa"><td colSpan={showAccount ? 6 : 5}>
                  <a href={j.url} target="_blank" rel="noreferrer">Open on Naukri ↗</a>
                  {qa.length ? <ul>{qa.map((x, i) => <li key={i}><b>{x.question}</b> → {x.answer ?? <i>needs your answer</i>} {x.source && <span className="muted">({x.source})</span>}</li>)}</ul>
                    : <p className="muted">No recruiter questions for this job.</p>}
                </td></tr>
              )
            ];
          })}
        </tbody>
      </table>
      {shown.length === 0 && <p className="muted">No activity yet.</p>}
    </section>
  );
}
