import { useState } from 'react';
import type { Account } from '../types';

const list = (s: string) => s.split(',').map(x => x.trim()).filter(Boolean);
const blank: Partial<Account> = { label: '', email: '', role: '', locations: [], minExperience: 0, maxExperience: 5, dailyCap: 40, minMatchScore: 55, mustHave: [], blockedCompanies: [], blockedKeywords: [] };

export default function Accounts({ accounts, onChange }: { accounts: Account[]; onChange: () => void }) {
  const [edit, setEdit] = useState<Partial<Account> | null>(null);
  const [note, setNote] = useState('');
  const login = async (id: string) => {
    setNote('A Naukri login window is opening in Microsoft Edge. Log in, then close that window.');
    const r = await window.api.accounts.login(id);
    setNote(r.ok ? 'Login saved for this account.' : `Could not open the login window: ${r.error}`);
  };
  const set = (k: keyof Account, v: unknown) => setEdit(e => ({ ...e, [k]: v }));

  const save = async () => { if (!edit) return; await window.api.accounts.save(edit); setEdit(null); onChange(); };

  return (
    <div className="page">
      <header className="pagehead">
        <h1>Naukri accounts</h1>
        <button className="btn" onClick={() => setEdit({ ...blank })}>Add account</button>
      </header>

      {note && <div className="banner">{note}</div>}
      <div className="acctlist">
        {accounts.map(a => (
          <div key={a.id} className="card acct">
            <div>
              <div className="acctname">{a.label}</div>
              <div className="muted">{a.email} · {a.role} · {a.locations.join(', ') || 'any location'} · cap {a.dailyCap}/day</div>
              <div className="muted">Resume: {a.resumePath ? a.resumePath.split(/[\\/]/).pop() : 'Naukri profile resume'}</div>
            </div>
            <div className="row">
              <button className="btn ghost small" onClick={() => login(a.id)}>Log in to Naukri</button>
              <button className="btn ghost small" onClick={() => setEdit(a)}>Edit</button>
              <button className="btn ghost small danger" onClick={async () => { await window.api.accounts.remove(a.id); onChange(); }}>Remove</button>
            </div>
          </div>
        ))}
        {accounts.length === 0 && !edit && <p className="muted">No accounts yet. Each account gets its own role, filters and resume.</p>}
      </div>

      {edit && (
        <div className="card form">
          <h2>{edit.id ? 'Edit account' : 'New account'}</h2>
          <div className="fields">
            <label>Name<input value={edit.label} onChange={e => set('label', e.target.value)} placeholder="Python Backend" /></label>
            <label>Naukri email<input value={edit.email} onChange={e => set('email', e.target.value)} /></label>
            <label>Role / keywords<input value={edit.role} onChange={e => set('role', e.target.value)} placeholder="python backend developer" /></label>
            <label>Locations (comma separated)<input value={edit.locations?.join(', ')} onChange={e => set('locations', list(e.target.value))} placeholder="Bengaluru, Remote" /></label>
            <label>Experience from<input type="number" value={edit.minExperience} onChange={e => set('minExperience', +e.target.value)} /></label>
            <label>Experience to<input type="number" value={edit.maxExperience} onChange={e => set('maxExperience', +e.target.value)} /></label>
            <label>Must-have skills<input value={edit.mustHave?.join(', ')} onChange={e => set('mustHave', list(e.target.value))} placeholder="python, django, fastapi" /></label>
            <label>Minimum match score<input type="number" min={0} max={100} value={edit.minMatchScore} onChange={e => set('minMatchScore', +e.target.value)} /></label>
            <label>Daily apply cap<input type="number" value={edit.dailyCap} onChange={e => set('dailyCap', +e.target.value)} /></label>
            <label>Blocked companies<input value={edit.blockedCompanies?.join(', ')} onChange={e => set('blockedCompanies', list(e.target.value))} /></label>
            <label>Blocked keywords<input value={edit.blockedKeywords?.join(', ')} onChange={e => set('blockedKeywords', list(e.target.value))} placeholder="night shift, bond" /></label>
            <label>Resume (optional)
              <div className="row">
                <input readOnly value={edit.resumePath?.split(/[\\/]/).pop() ?? 'Use Naukri profile resume'} />
                <button className="btn ghost small" onClick={async () => { const p = await window.api.accounts.pickResume(); if (p) set('resumePath', p); }}>Choose…</button>
              </div>
            </label>
          </div>
          <p className="muted">You log in to Naukri yourself in a normal window (OTP and captcha included). The app keeps only that session on this PC, not your password.</p>
          <div className="row">
            <button className="btn" onClick={save} disabled={!edit.label || !edit.role}>Save</button>
            <button className="btn ghost" onClick={() => setEdit(null)}>Cancel</button>
          </div>
        </div>
      )}
    </div>
  );
}
