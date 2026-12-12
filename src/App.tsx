import { useEffect, useState } from 'react';
import logo from './logo.png';
import Overview from './pages/Overview';
import AccountPage from './pages/AccountPage';
import Answers from './pages/Answers';
import SettingsPage from './pages/Settings';
import type { Account, AccountStatus, SavedAnswer } from './types';

type View = { kind: 'overview' } | { kind: 'account'; id: string } | { kind: 'answers' } | { kind: 'settings' };

export default function App() {
  const [view, setView] = useState<View>({ kind: 'overview' });
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [status, setStatus] = useState<Record<string, AccountStatus>>({});
  const [answers, setAnswers] = useState<SavedAnswer[]>([]);
  const [version, setVersion] = useState('');
  const [update, setUpdate] = useState<{ state: string; info?: unknown } | null>(null);
  const [linking, setLinking] = useState<null | 'waiting' | string>(null);

  const loadAccounts = () => window.api.accounts.list().then(setAccounts);
  const loadAnswers = () => window.api.answers.list().then(setAnswers);
  useEffect(() => {
    loadAccounts(); loadAnswers();
    window.api.version().then(setVersion);
    window.api.run.status().then(l => setStatus(Object.fromEntries(l.map(s => [s.accountId, s]))));
    const offs = [
      window.api.onUpdate(setUpdate),
      window.api.onAccountsChanged(loadAccounts),
      window.api.onQuestionsChanged(loadAnswers),
      window.api.onStatus(s => setStatus(p => ({ ...p, [s.accountId]: s })))
    ];
    return () => offs.forEach(o => o());
  }, []);

  const link = async () => {
    setLinking('waiting');
    const r = await window.api.accounts.link();
    await loadAccounts();
    if (r.ok) { setLinking(null); setView({ kind: 'account', id: r.id }); }
    else setLinking(r.error ?? 'Could not link the account');
  };

  const pending = answers.filter(a => a.answer === null).length;
  const isOn = (v: View) => JSON.stringify(v) === JSON.stringify(view);

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand"><img src={logo} alt="" /><span>Job Automation</span></div>
        <button className={isOn({ kind: 'overview' }) ? 'nav active' : 'nav'} onClick={() => setView({ kind: 'overview' })}>Overview</button>
        <div className="navhead">Naukri accounts</div>
        <div className="acctnav">
          {accounts.map(a => {
            const s = status[a.id];
            const running = s?.state === 'running' || s?.state === 'paused';
            return (
              <button key={a.id} className={isOn({ kind: 'account', id: a.id }) ? 'nav acc active' : 'nav acc'} onClick={() => setView({ kind: 'account', id: a.id })}>
                <span className={`dot ${!a.connected ? 'off' : running ? 'run' : 'on'}`} />
                <span className="accname">{a.profile.name ?? a.label}<small>{a.profile.designation ?? (a.connected ? 'Connected' : 'Not connected')}</small></span>
                <span className="count" title="Applied today">{s?.appliedToday ?? 0}</span>
              </button>
            );
          })}
          <button className="nav link" onClick={link}>+ Link Naukri account</button>
        </div>
        <button className={isOn({ kind: 'answers' }) ? 'nav active' : 'nav'} onClick={() => setView({ kind: 'answers' })}>
          Recruiter answers {pending > 0 && <span className="badge">{pending}</span>}
        </button>
        <button className={isOn({ kind: 'settings' }) ? 'nav active' : 'nav'} onClick={() => setView({ kind: 'settings' })}>Settings</button>
        <div className="foot">
          {update?.state === 'ready'
            ? <button className="btn small" onClick={() => window.api.installUpdate()}>Restart to update</button>
            : <span className="muted">v{version}{update?.state === 'progress' ? ` · downloading update ${update.info}%` : update?.state === 'downloading' ? ' · update found' : ''}</span>}
        </div>
      </aside>
      <main>
        {view.kind === 'overview' && <Overview accounts={accounts} status={status} onOpen={id => setView({ kind: 'account', id })} onLink={link} />}
        {view.kind === 'account' && accounts.find(a => a.id === view.id) &&
          <AccountPage key={view.id} account={accounts.find(a => a.id === view.id)!} status={status[view.id]} onDeleted={() => setView({ kind: 'overview' })} />}
        {view.kind === 'answers' && <Answers answers={answers} reload={loadAnswers} />}
        {view.kind === 'settings' && <SettingsPage />}
      </main>
      {linking && (
        <div className="modal">
          <div className="card">
            {linking === 'waiting' ? (<>
              <h2>Log in to Naukri</h2>
              <p>A Microsoft Edge window has opened on the Naukri login page. Log in as you normally do, including OTP if asked.</p>
              <p className="muted">The window closes by itself once you're in, then your role, skills and experience are read from your Naukri profile.</p>
              <div className="spinner" />
            </>) : (<>
              <h2>Not linked yet</h2>
              <p>{linking}</p>
              <div className="row"><button className="btn" onClick={link}>Try again</button><button className="btn ghost" onClick={() => setLinking(null)}>Close</button></div>
            </>)}
          </div>
        </div>
      )}
    </div>
  );
}
