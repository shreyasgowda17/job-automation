import Database from 'better-sqlite3';
import { Account, JobRecord } from './types';
import { fingerprint } from './filters';

export class Store {
  private db: Database.Database;

  constructor(file: string) {
    this.db = new Database(file);
    this.db.pragma('journal_mode = WAL');
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS accounts (id TEXT PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS jobs (
        account_id TEXT NOT NULL, job_id TEXT NOT NULL, fingerprint TEXT NOT NULL,
        status TEXT NOT NULL, score INTEGER, reason TEXT,
        seen_at TEXT NOT NULL, applied_at TEXT, data TEXT NOT NULL,
        PRIMARY KEY (account_id, job_id)
      );
      CREATE INDEX IF NOT EXISTS jobs_fp ON jobs(fingerprint);
      CREATE INDEX IF NOT EXISTS jobs_applied ON jobs(applied_at);
    `);
  }

  listAccounts(): Account[] {
    return this.db.prepare('SELECT data FROM accounts').all().map((r: any) => JSON.parse(r.data));
  }
  saveAccount(a: Account) {
    this.db.prepare('INSERT INTO accounts(id,data) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data').run(a.id, JSON.stringify(a));
  }
  deleteAccount(id: string) { this.db.prepare('DELETE FROM accounts WHERE id=?').run(id); }

  /** True if any account already applied to this jobId, or to a re-post with the same fingerprint. */
  alreadyApplied(jobId: string, fp: string): boolean {
    return !!this.db.prepare(`SELECT 1 FROM jobs WHERE status='applied' AND (job_id=? OR fingerprint=?) LIMIT 1`).get(jobId, fp);
  }
  seenByAccount(accountId: string, jobId: string): boolean {
    return !!this.db.prepare('SELECT 1 FROM jobs WHERE account_id=? AND job_id=?').get(accountId, jobId);
  }

  upsertJob(j: JobRecord) {
    this.db.prepare(`INSERT INTO jobs(account_id,job_id,fingerprint,status,score,reason,seen_at,applied_at,data)
      VALUES(@accountId,@jobId,@fp,@status,@score,@reason,@seenAt,@appliedAt,@data)
      ON CONFLICT(account_id,job_id) DO UPDATE SET status=excluded.status, reason=excluded.reason, applied_at=excluded.applied_at`)
      .run({ ...j, reason: j.reason ?? null, appliedAt: j.appliedAt ?? null, fp: fingerprint(j), data: JSON.stringify(j) });
  }

  appliedToday(accountId: string): number {
    const start = new Date(); start.setHours(0, 0, 0, 0);
    return (this.db.prepare(`SELECT COUNT(*) c FROM jobs WHERE account_id=? AND status='applied' AND applied_at>=?`)
      .get(accountId, start.toISOString()) as any).c;
  }

  recentJobs(accountId: string | null, limit = 200): JobRecord[] {
    const rows = accountId
      ? this.db.prepare('SELECT data,status,reason,applied_at FROM jobs WHERE account_id=? ORDER BY seen_at DESC LIMIT ?').all(accountId, limit)
      : this.db.prepare('SELECT data,status,reason,applied_at FROM jobs ORDER BY seen_at DESC LIMIT ?').all(limit);
    return rows.map((r: any) => ({ ...JSON.parse(r.data), status: r.status, reason: r.reason ?? undefined, appliedAt: r.applied_at ?? undefined }));
  }

  stats(accountId: string | null) {
    const where = accountId ? 'WHERE account_id=?' : '';
    const args = accountId ? [accountId] : [];
    const byStatus = this.db.prepare(`SELECT status, COUNT(*) c FROM jobs ${where} GROUP BY status`).all(...args) as any[];
    const daily = this.db.prepare(`SELECT substr(applied_at,1,10) d, COUNT(*) c FROM jobs ${where ? where + ' AND' : 'WHERE'} status='applied'
      AND applied_at >= date('now','-13 day') GROUP BY d ORDER BY d`).all(...args) as any[];
    const reasons = this.db.prepare(`SELECT reason, COUNT(*) c FROM jobs ${where ? where + ' AND' : 'WHERE'} status='skipped'
      GROUP BY reason ORDER BY c DESC LIMIT 6`).all(...args) as any[];
    const count = (s: string) => byStatus.find(r => r.status === s)?.c ?? 0;
    return { applied: count('applied'), skipped: count('skipped'), failed: count('failed'), daily, skipReasons: reasons };
  }
}
