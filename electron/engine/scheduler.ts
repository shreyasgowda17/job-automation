import { EventEmitter } from 'node:events';
import { Store } from './db';
import { decide } from './filters';
import { NaukriClient } from './naukri';
import { Account, AccountStatus, RunnerState } from './types';

export interface SchedulerOptions {
  maxParallel: number;          // recommended: 2
  minGapSec: number;            // random gap between applies
  maxGapSec: number;
  pollEveryMin: number;         // how often to re-search for new listings
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const jitter = (a: number, b: number) => (a + Math.random() * (b - a)) * 1000;

/**
 * Runs each enabled account in its own loop, at most `maxParallel` at once,
 * staggered, with random gaps and a per-account daily cap.
 */
export class Scheduler extends EventEmitter {
  private status = new Map<string, AccountStatus>();
  private stopFlags = new Map<string, boolean>();
  private active = 0;
  private waiting: (() => void)[] = [];

  constructor(private store: Store, private clientFor: (acc: Account) => NaukriClient, public opts: SchedulerOptions) { super(); }

  getStatus(): AccountStatus[] {
    return this.store.listAccounts().map(a => this.status.get(a.id) ?? { accountId: a.id, state: 'idle', appliedToday: this.store.appliedToday(a.id) });
  }

  private set(id: string, state: RunnerState, message?: string) {
    const s: AccountStatus = { accountId: id, state, message, appliedToday: this.store.appliedToday(id), lastRunAt: new Date().toISOString() };
    this.status.set(id, s);
    this.emit('status', s);
  }

  private async slot() {
    if (this.active < this.opts.maxParallel) { this.active++; return; }
    await new Promise<void>(r => this.waiting.push(r));
    this.active++;
  }
  private release() { this.active--; this.waiting.shift()?.(); }

  isRunning(id: string) { return this.stopFlags.get(id) === false; }

  async start(accountId: string) {
    if (this.isRunning(accountId)) return;
    const acc = this.store.listAccounts().find(a => a.id === accountId);
    if (!acc) return;
    this.stopFlags.set(accountId, false);
    this.set(accountId, 'paused', 'Waiting for a free slot');
    await sleep(jitter(0, Math.min(20, this.opts.maxGapSec)));      // stagger starts
    await this.slot();
    const client = this.clientFor(acc);
    try {
      if (!(await client.isLoggedIn())) { this.set(accountId, 'needs-login', 'Log in once from the Accounts page'); return; }
      while (!this.stopFlags.get(accountId)) {
        if (this.store.appliedToday(accountId) >= acc.dailyCap) { this.set(accountId, 'cap-reached', `Daily cap of ${acc.dailyCap} reached`); break; }
        this.set(accountId, 'running', 'Searching new listings');
        const listings = await client.search(acc, 1);
        for (const job of listings) {
          if (this.stopFlags.get(accountId)) break;
          if (this.store.seenByAccount(accountId, job.jobId)) continue;
          const d = decide(job, acc, (id, fp) => this.store.alreadyApplied(id, fp));
          const base = { ...job, accountId, score: d.score, seenAt: new Date().toISOString() };
          if (!d.apply) { this.store.upsertJob({ ...base, status: 'skipped', reason: d.reason }); this.emit('job'); continue; }
          if (this.store.appliedToday(accountId) >= acc.dailyCap) break;
          const r = await client.apply(job, acc);
          this.store.upsertJob({ ...base, status: r.ok ? 'applied' : 'failed', reason: r.reason, appliedAt: r.ok ? new Date().toISOString() : undefined });
          this.set(accountId, 'running', r.ok ? `Applied: ${job.title} @ ${job.company}` : `Failed: ${r.reason}`);
          if (r.reason === 'logged out') { this.set(accountId, 'needs-login', 'Naukri logged this account out. Log in again from Accounts.'); this.stopFlags.set(accountId, true); break; }
          if (r.reason?.includes('daily apply limit')) { this.set(accountId, 'cap-reached', 'Naukri says the daily apply limit is reached'); this.stopFlags.set(accountId, true); break; }
          this.emit('job');
          await sleep(jitter(this.opts.minGapSec, this.opts.maxGapSec));
        }
        await this.waitOrStop(accountId, this.opts.pollEveryMin * 60_000);
      }
      if (this.status.get(accountId)?.state === 'running') this.set(accountId, 'idle', 'Stopped');
    } catch (e: any) {
      this.set(accountId, 'error', e?.message ?? String(e));
    } finally {
      this.stopFlags.delete(accountId);
      await client.close().catch(() => {});
      this.release();
    }
  }

  private async waitOrStop(id: string, ms: number) {
    const end = Date.now() + ms;
    while (Date.now() < end && !this.stopFlags.get(id)) await sleep(1000);
  }

  stop(accountId: string) { if (this.stopFlags.has(accountId)) this.stopFlags.set(accountId, true); this.set(accountId, 'idle', 'Stopping…'); }
  stopAll() { for (const id of this.stopFlags.keys()) this.stop(id); }
}
