/** What we read from the user's own Naukri profile after they log in. Every field is optional: parsing is best-effort. */
export interface NaukriProfile {
  name?: string;
  headline?: string;
  designation?: string;
  company?: string;
  totalExpYears?: number;
  skills: string[];
  currentLocation?: string;
  preferredLocations: string[];
  desiredRoles: string[];
  currentCtcLakhs?: number;
  noticePeriod?: string;
  syncedAt?: string;
}

export interface Preferences {
  virtualInterviewOnly: boolean;
  immediateJoiner: boolean;
  expectedCtcLakhs?: number;
  willingToRelocate: boolean;
}

export interface Account {
  id: string;
  label: string;
  connected: boolean;          // last known Naukri login state
  profile: NaukriProfile;
  prefs: Preferences;
  // Optional overrides; empty means "use the Naukri profile"
  roleOverride?: string;
  locationsOverride?: string[];
  freshnessDays: number;       // search jobs posted in the last N days
  useRecommended: boolean;     // also pull Naukri's recommended jobs for this profile
  dailyCap: number;            // 0 = keep going until Naukri's own daily limit
  minMatchScore: number;       // 0-100
  blockedCompanies: string[];
  blockedKeywords: string[];
  resumePath?: string;
  enabled: boolean;
  importInfo?: { pages: { url: string; status: number }[]; api: { url: string; status: number; keys: string[] }[]; found: string[] };
}

/** Search parameters derived from profile + overrides. */
export interface SearchPlan {
  roles: string[];
  locations: string[];
  years: number;
  skills: string[];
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
  source?: 'search' | 'recommended';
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

export interface SavedAnswer {
  question: string;          // normalized question text
  answer: string | null;     // null = still needs the user's answer
  seen: number;
  lastSeen: string;
}
