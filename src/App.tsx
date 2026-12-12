import { useEffect, useState } from 'react';
import logo from './logo.png';
import Dashboard from './pages/Dashboard';
import Accounts from './pages/Accounts';
import SettingsPage from './pages/Settings';
import type { Account } from './types';

type Page = 'dashboard' | 'accounts' | 'settings';

export default function App() {
  const [page, setPage] = useState<Page>('dashboard');
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [current, setCurrent] = useState<string | null>(null);   // null = all accounts
  const [version, setVersion] = useState('');
  const [demo, setDemo] = useState(false);
  const [update, setUpdate] = useState<{ state: string; info?: unknown } | null>(null);

  const reload = () => window.api.accounts.list().then(setAccounts);
  useEffect(() => { reload(); window.api.version().then(setVersion); window.api.settings.get().then(st => setDemo(st.demo)); return window.api.onUpdate(setUpdate); }, []);

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand"><img src={logo} alt="" /><span>Job Automation</span></div>
        <nav>
          {(['dashboard', 'accounts', 'settings'] as Page[]).map(p => (
            <button key={p} className={page === p ? 'nav active' : 'nav'} onClick={() => setPage(p)}>{p[0].toUpperCase() + p.slice(1)}</button>
          ))}
        </nav>
        <div className="switcher">
          <label>Account</label>
          <select value={current ?? ''} onChange={e => setCurrent(e.target.value || null)}>
            <option value="">All accounts</option>
            {accounts.map(a => <option key={a.id} value={a.id}>{a.label}</option>)}
          </select>
        </div>
        <div className="foot">
          {update?.state === 'ready'
            ? <button className="btn small" onClick={() => window.api.installUpdate()}>Restart to update</button>
            : <span className="muted">v{version}{update?.state === 'progress' ? ` · updating ${update.info}%` : ''}</span>}
        </div>
      </aside>
      <main>
        {page === 'dashboard' && <Dashboard accounts={accounts} current={current} demo={demo} onGoAccounts={() => setPage('accounts')} />}
        {page === 'accounts' && <Accounts accounts={accounts} onChange={reload} />}
        {page === 'settings' && <SettingsPage />}
      </main>
    </div>
  );
}
