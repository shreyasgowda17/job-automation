export interface Account {
  id: string;
  label: string;            // e.g. "Python Backend"
  email: string;
  role: string;             // search keywords, e.g. "python backend developer"
  locations: string[];
  minExperience: number;
  maxExperience: number;
  resumePath?: string;      // optional manual resume, else Naukri profile resume
  dailyCap: number;         // max applies per day
  minMatchScore: number;    // 0-100
  mustHave: string[];       // skills that must appear in the listing
  blockedCompanies: string[];
  blockedKeywords: string[];
  enabled: boolean;
}

export interface JobListing {
  jobId: string;
  title: string;
  company: string;
  location: string;
  experience: string;       // e.g. "2-5 Yrs"
  salary?: string;
  skills: string[];
  description: string;
  postedAt: string;         // ISO
  url: string;
  applyType: 'naukri' | 'external' | 'questionnaire';
  isConsultancy?: boolean;
}

export type JobStatus = 'queued' | 'applied' | 'skipped' | 'failed';

export interface JobRecord extends JobListing {
  accountId: string;
  status: JobStatus;
  reason?: string;
  score: number;
  seenAt: string;
  appliedAt?: string;
}

export type RunnerState = 'idle' | 'running' | 'paused' | 'needs-login' | 'cap-reached' | 'error';

export interface AccountStatus {
  accountId: string;
  state: RunnerState;
  appliedToday: number;
  message?: string;
  lastRunAt?: string;
}
