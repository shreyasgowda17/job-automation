import { useState } from 'react';
import type { SavedAnswer } from '../types';

export default function Answers({ answers, reload }: { answers: SavedAnswer[]; reload: () => void }) {
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [newQ, setNewQ] = useState(''); const [newA, setNewA] = useState('');
  const pending = answers.filter(a => a.answer === null);
  const saved = answers.filter(a => a.answer !== null);
  const save = async (q: string) => { await window.api.answers.set(q, draft[q] ?? ''); reload(); };

  return (
    <div className="page">
      <header className="pagehead"><h1>Recruiter answers</h1></header>
      <p className="muted">Most questions (notice period, interview mode, experience, CTC, location) are answered automatically from your Naukri profile and preferences.
        Anything it can't answer safely shows up here. Answer once and every account reuses it; jobs that were waiting on it are retried.</p>

      <section className="card">
        <h2>Waiting for your answer ({pending.length})</h2>
        {pending.length === 0 && <p className="muted">Nothing waiting.</p>}
        {pending.map(a => (
          <div key={a.question} className="qrow">
            <div><b>{a.question}</b><div className="muted">asked {a.seen}× · last {new Date(a.lastSeen).toLocaleString()}</div></div>
            <div className="row">
              <input value={draft[a.question] ?? ''} placeholder="Your answer" onChange={e => setDraft({ ...draft, [a.question]: e.target.value })} onKeyDown={e => e.key === 'Enter' && save(a.question)} />
              <button className="btn small" onClick={() => save(a.question)}>Save</button>
              <button className="btn ghost small" onClick={async () => { await window.api.answers.remove(a.question); reload(); }}>Dismiss</button>
            </div>
          </div>
        ))}
      </section>

      <section className="card">
        <h2>Saved answers ({saved.length})</h2>
        {saved.map(a => (
          <div key={a.question} className="qrow">
            <div><b>{a.question}</b></div>
            <div className="row">
              <input defaultValue={a.answer ?? ''} onBlur={async e => { if (e.target.value !== a.answer) { await window.api.answers.set(a.question, e.target.value); reload(); } }} />
              <button className="btn ghost small" onClick={async () => { await window.api.answers.remove(a.question); reload(); }}>Delete</button>
            </div>
          </div>
        ))}
        <div className="qrow">
          <input value={newQ} placeholder="Add a question, e.g. Do you have a valid passport?" onChange={e => setNewQ(e.target.value)} />
          <div className="row">
            <input value={newA} placeholder="Answer" onChange={e => setNewA(e.target.value)} />
            <button className="btn small" disabled={!newQ || !newA} onClick={async () => { await window.api.answers.set(newQ, newA); setNewQ(''); setNewA(''); reload(); }}>Add</button>
          </div>
        </div>
      </section>
    </div>
  );
}
