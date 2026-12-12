import { EventEmitter } from 'node:events';
import { Store } from './db';
import { decide } from './filters';
import { NaukriClient } from './naukri';
import { searchPlan } from './profile';
import { Account, AccountStatus, RunnerState } from './types';

export interface SchedulerOptions {
  maxParallel: number;          // accounts running at the same time (recommended 2)
  minGapSec: number;            // random gap between applies
  maxGapSec: number;
  pollEveryMin: number;         // pause between search rounds
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const jitter = (a: number, b: number) => (a + Math.random() * (b - a)) * 1000;

/**
 * Runs each started account in its own loop: search (recommended + last-N-days search),
 * filter, apply with recruiter answers, wait, repeat. At most `maxParallel` accounts at once.
 * Which account is shown in the UI never affects what is running.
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

  private async slot(id: string) {
    while (this.active >= this.opts.maxParallel) {
      await new Promise<void>(r => this.waiting.push(r));
      if (this.stopFlags.get(id)) return false;
    }
    this.active++;
    return true;
  }
  private release() { this.active--; this.waiting.shift()?.(); }

  isRunning(id: string) { return this.stopFlags.get(id) === false; }

  private setConnected(acc: Account, connected: boolean) {
    if (acc.connected !== connected) { this.store.saveAccount({ ...acc, connected }); this.emit('accounts'); }
  }

  async start(accountId: string) {
    if (this.stopFlags.has(accountId)) return;
    if (!this.store.listAccounts().some(a => a.id === accountId)) return;
    this.stopFlags.set(accountId, false);
    this.set(accountId, 'paused', 'Waiting for a free slot');
    if (!(await this.slot(accountId))) { this.stopFlags.delete(accountId); this.set(accountId, 'idle', 'Stopped'); return; }
    let acc = this.store.listAccounts().find(a => a.id === accountId)!;
    const client = this.clientFor(acc);
    try {
      this.set(accountId, 'running', 'Checking Naukri login');
      const loggedIn = await client.isLoggedIn();
      this.setConnected(acc, loggedIn);
      if (!loggedIn) { this.set(accountId, 'needs-login', 'Not connected. Click "Connect Naukri" to log in.'); return; }

      if (!searchPlan(acc).roles.length || acc.profile.totalExpYears === undefined) {
        this.set(accountId, 'running', 'Reading your Naukri profile');
        const { profile, diagnostics } = await client.syncProfile();
        const merged = { ...acc.profile, ...Object.fromEntries(Object.entries(profile).filter(([, v]) => v !== undefined && !(Array.isArray(v) && !v.length))) };
        acc = { ...acc, profile: merged as Account['profile'], importInfo: diagnostics,
          label: profile.name ? `${profile.name}${profile.designation ? ' · ' + profile.designation : ''}` : acc.label };
        this.store.saveAccount(acc); this.emit('accounts');
      }

      while (!this.stopFlags.get(accountId)) {
        acc = this.store.listAccounts().find(a => a.id === accountId) ?? acc;   // pick up edits made while running
        if (acc.dailyCap > 0 && this.store.appliedToday(accountId) >= acc.dailyCap) {
          this.set(accountId, 'cap-reached', `Your daily limit of ${acc.dailyCap} is reached. Resumes tomorrow.`);
          await this.waitOrStop(accountId, 30 * 60_000);
          continue;
        }
        const plan = searchPlan(acc);
        if (!plan.roles.length) { this.set(accountId, 'error', 'Could not read a role from your Naukri profile. Open Preferences and type the roles to search, e.g. Python Developer.'); break; }

        this.set(accountId, 'running', `Searching: ${plan.roles.join(', ')} · last ${acc.freshnessDays} day(s) · ${plan.years} yrs`);
        const listings = [
          ...(acc.useRecommended ? await client.recommended().catch(() => []) : []),
          ...(await client.search(plan, acc.freshnessDays))
        ];
        const fresh = listings.filter(j => !this.store.seenByAccount(accountId, j.jobId));
        this.set(accountId, 'running', `Found ${listings.length} jobs, ${fresh.length} new`);

        for (const job of fresh) {
          if (this.stopFlags.get(accountId)) break;
          if (this.store.seenByAccount(accountId, job.jobId)) continue;
          const d = decide(job, acc, plan, (id, fp) => this.store.alreadyApplied(id, fp));
          const base = { ...job, accountId, score: d.score, seenAt: new Date().toISOString() };
          if (!d.apply) { this.store.upsertJob({ ...base, status: 'skipped', reason: d.reason }); this.emit('job'); continue; }
          if (acc.dailyCap > 0 && this.store.appliedToday(accountId) >= acc.dailyCap) break;

          this.set(accountId, 'running', `Applying: ${job.title} @ ${job.company}`);
          const ctx = { profile: acc.profile, prefs: acc.prefs, saved: this.store.savedAnswers() };
          const r = await client.apply(job, ctx, (q, a, source) => {
            this.store.noteQuestion(q, null);
            this.store.logAnswer(accountId, job.jobId, q, a, source);
          });
          const reason = r.unanswered ? `needs your answer: ${r.unanswered}` : r.ok && r.answered ? `answered ${r.answered} question(s)` : r.reason;
          this.store.upsertJob({ ...base, status: r.ok ? 'applied' : 'failed', reason, appliedAt: r.ok ? new Date().toISOString() : undefined });
          if (r.unanswered) this.emit('questions');
          this.set(accountId, 'running', r.ok ? `Applied: ${job.title} @ ${job.company}` : `Not applied: ${reason}`);
          this.emit('job');
          if (r.reason === 'logged out') { this.setConnected(acc, false); this.set(accountId, 'needs-login', 'Naukri logged this account out. Click "Connect Naukri".'); this.stopFlags.set(accountId, true); break; }
          if (r.reason?.includes('daily apply limit')) {
            this.set(accountId, 'cap-reached', "Naukri's daily apply limit reached. Resumes tomorrow.");
            await this.waitOrStop(accountId, 60 * 60_000);
            break;
          }
          await sleep(jitter(this.opts.minGapSec, this.opts.maxGapSec));
        }
        if (this.stopFlags.get(accountId)) break;
        this.set(accountId, 'running', `Waiting ${this.opts.pollEveryMin} min for new listings`);
        await this.waitOrStop(accountId, this.opts.pollEveryMin * 60_000);
      }
      const st = this.status.get(accountId)?.state;
      if (st === 'running' || st === 'cap-reached') this.set(accountId, 'idle', 'Stopped');
    } catch (e: any) {
      const msg = e?.message ?? String(e);
      if (/logged out/.test(msg)) { this.setConnected(acc, false); this.set(accountId, 'needs-login', 'Naukri logged this account out. Click "Connect Naukri".'); }
      else this.set(accountId, 'error', msg.split('\n')[0]);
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

  stop(accountId: string) {
    if (!this.stopFlags.has(accountId)) return;
    this.stopFlags.set(accountId, true);
    this.waiting.forEach(w => w()); this.waiting = [];
    this.set(accountId, 'idle', 'Stopping…');
  }
  stopAll() { for (const id of [...this.stopFlags.keys()]) this.stop(id); }
}
