import { useEffect, useState } from 'react';
import type { JobRecord, Stats } from '../types';

/** Stats + activity for one account (or all), refreshed whenever the engine records a job and every 15 s. */
export function useLive(accountId: string | null) {
  const [stats, setStats] = useState<Stats | null>(null);
  const [jobs, setJobs] = useState<JobRecord[]>([]);
  useEffect(() => {
    const refresh = () => { window.api.stats(accountId).then(setStats); window.api.jobs(accountId).then(setJobs); };
    refresh();
    const off = window.api.onJobsChanged(refresh);
    const t = setInterval(refresh, 15_000);
    return () => { off(); clearInterval(t); };
  }, [accountId]);
  return { stats, jobs };
}
