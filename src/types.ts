export type { Account, JobRecord, AccountStatus, RunnerState } from '../electron/engine/types';
import type { Account, JobRecord, AccountStatus } from '../electron/engine/types';

export interface Stats { applied: number; skipped: number; failed: number; daily: { d: string; c: number }[]; skipReasons: { reason: string; c: number }[] }
export interface Settings { maxParallel: number; minGapSec: number; maxGapSec: number; pollEveryMin: number; startOnBoot: boolean; demo: boolean }

declare global {
  interface Window {
    api: {
      accounts: { list(): Promise<Account[]>; save(a: Partial<Account>): Promise<Account>; remove(id: string): Promise<void>; login(id: string): Promise<{ ok: boolean; error?: string }>; pickResume(): Promise<string | null> };
      run: { start(id: string): Promise<void>; stop(id: string): Promise<void>; status(): Promise<AccountStatus[]> };
      jobs(accountId: string | null): Promise<JobRecord[]>;
      stats(accountId: string | null): Promise<Stats>;
      settings: { get(): Promise<Settings>; save(s: Settings): Promise<void> };
      resetDemo(): Promise<void>;
      relaunch(): Promise<void>;
      version(): Promise<string>;
      installUpdate(): Promise<void>;
      onStatus(cb: (s: AccountStatus) => void): () => void;
      onJobsChanged(cb: () => void): () => void;
      onUpdate(cb: (u: { state: string; info?: unknown }) => void): () => void;
    };
  }
}
