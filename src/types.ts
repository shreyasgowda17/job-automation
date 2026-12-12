export type { Account, JobRecord, AccountStatus, RunnerState, SavedAnswer, NaukriProfile, Preferences } from '../electron/engine/types';
import type { Account, JobRecord, AccountStatus, SavedAnswer } from '../electron/engine/types';

export interface Stats {
  applied: number; skipped: number; failed: number;
  daily: { d: string; c: number }[]; skipReasons: { reason: string; c: number }[];
  appliedToday: number; spamToday: number; skippedToday: number; seenToday: number; questionsAnswered: number;
}
export interface Settings { maxParallel: number; minGapSec: number; maxGapSec: number; pollEveryMin: number; startOnBoot: boolean; demo: boolean }
type R = { ok: boolean; error?: string; account?: Account };

declare global {
  interface Window {
    api: {
      accounts: {
        list(): Promise<Account[]>; link(): Promise<R & { id: string }>; connect(id: string): Promise<R>; sync(id: string): Promise<R>;
        update(id: string, patch: Partial<Account>): Promise<Account>; remove(id: string): Promise<void>; pickResume(): Promise<string | null>;
      };
      run: { start(id: string): Promise<void>; stop(id: string): Promise<void>; status(): Promise<AccountStatus[]> };
      jobs(accountId: string | null): Promise<JobRecord[]>;
      jobAnswers(accountId: string, jobId: string): Promise<{ question: string; answer: string | null; source: string | null }[]>;
      stats(accountId: string | null): Promise<Stats>;
      answers: { list(): Promise<SavedAnswer[]>; set(q: string, a: string | null): Promise<void>; remove(q: string): Promise<void> };
      settings: { get(): Promise<Settings>; save(s: Settings): Promise<void> };
      relaunch(): Promise<void>;
      version(): Promise<string>;
      installUpdate(): Promise<void>;
      onStatus(cb: (s: AccountStatus) => void): () => void;
      onJobsChanged(cb: () => void): () => void;
      onAccountsChanged(cb: () => void): () => void;
      onQuestionsChanged(cb: () => void): () => void;
      onUpdate(cb: (u: { state: string; info?: unknown }) => void): () => void;
    };
  }
}
