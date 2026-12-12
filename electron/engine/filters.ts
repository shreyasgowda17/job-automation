import { Account, JobListing, SearchPlan } from './types';

const SPAM_PHRASES = [
  'registration fee', 'security deposit', 'pay to apply', 'earn from home',
  'work from home earn', 'data entry typing', 'no interview direct joining',
  'whatsapp your resume', 'part time online', 'investment required'
];

const CONSULTANCY_HINTS = ['consultancy', 'consultants', 'placement', 'manpower', 'staffing', 'hr services', 'recruitment services'];

export const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Key used to spot the same post re-listed under a new jobId. */
export function fingerprint(job: Pick<JobListing, 'company' | 'title' | 'location'>): string {
  return [norm(job.company), norm(job.title), norm(job.location.split(',')[0] ?? '')].join('|');
}

export function parseExperience(exp: string): [number, number] | null {
  const m = exp.match(/(\d+)\s*-\s*(\d+)/);
  if (m) return [Number(m[1]), Number(m[2])];
  const single = exp.match(/(\d+)/);
  return single ? [Number(single[1]), Number(single[1])] : null;
}

export interface SpamVerdict { spam: boolean; reasons: string[] }

export function spamCheck(job: JobListing): SpamVerdict {
  const reasons: string[] = [];
  const text = norm(`${job.title} ${job.description}`);
  for (const p of SPAM_PHRASES) if (text.includes(norm(p))) reasons.push(`spam phrase: "${p}"`);
  if (job.description.trim().length < 60) reasons.push('description too short / vague');
  if (job.isConsultancy || CONSULTANCY_HINTS.some(h => norm(job.company).includes(h))) reasons.push('consultancy / staffing agency');
  if (/(\$|₹)\s?\d+.*per (day|hour)/i.test(job.description)) reasons.push('pay-per-task language');
  if ((job.title.match(/[A-Z]/g)?.length ?? 0) > job.title.length * 0.7 && job.title.length > 12) reasons.push('all-caps title');
  return { spam: reasons.length > 0, reasons };
}

/** 0-100 relevance score of a listing for an account's search plan. */
export function matchScore(job: JobListing, plan: SearchPlan): number {
  const hay = norm(`${job.title} ${job.skills.join(' ')} ${job.description}`);
  const titleN = norm(job.title);
  const roleWords = [...new Set(plan.roles.flatMap(r => norm(r).split(' ')).filter(w => w.length > 2 && !['senior', 'junior', 'lead', 'engineer', 'developer'].includes(w)))];
  const roleHit = roleWords.length ? roleWords.filter(w => titleN.includes(w) || hay.includes(w)).length / roleWords.length : 1;
  const skillHits = plan.skills.map(norm).filter(s => s && hay.includes(s)).length;
  const skillFit = plan.skills.length ? Math.min(1, skillHits / 3) : 1;

  let expFit = 1;
  const exp = parseExperience(job.experience);
  if (exp) {
    const [lo, hi] = exp;
    if (plan.years >= lo && plan.years <= hi) expFit = 1;
    else if (plan.years + 1 >= lo && plan.years <= hi + 2) expFit = 0.5;
    else expFit = 0;
  }

  let locFit = 1;
  if (plan.locations.length) {
    const jl = norm(job.location);
    locFit = plan.locations.some(l => jl.includes(norm(l).split(' ')[0])) || /remote|hybrid/.test(jl) ? 1 : 0.4;
  }

  const ageDays = (Date.now() - new Date(job.postedAt).getTime()) / 86_400_000;
  const fresh = ageDays <= 1.5 ? 1 : ageDays <= 7 ? 0.8 : 0.5;

  return Math.round(100 * (0.3 * roleHit + 0.3 * skillFit + 0.2 * expFit + 0.1 * locFit + 0.1 * fresh));
}

export interface Decision { apply: boolean; score: number; reason?: string }

/**
 * Decide whether to apply. `alreadySeen` returns true if the jobId or fingerprint
 * was applied by ANY account, so two accounts never hit the same post.
 */
export function decide(job: JobListing, acc: Account, plan: SearchPlan, alreadySeen: (jobId: string, fp: string) => boolean): Decision {
  const score = matchScore(job, plan);
  if (alreadySeen(job.jobId, fingerprint(job))) return { apply: false, score, reason: 'duplicate' };
  if (job.applyType === 'external') return { apply: false, score, reason: 'external company site' };
  const company = norm(job.company);
  if (acc.blockedCompanies.some(c => c.trim() && company.includes(norm(c)))) return { apply: false, score, reason: 'blocked company' };
  const text = norm(`${job.title} ${job.description}`);
  const kw = acc.blockedKeywords.find(k => k.trim() && text.includes(norm(k)));
  if (kw) return { apply: false, score, reason: `blocked keyword: ${kw}` };
  const spam = spamCheck(job);
  if (spam.spam) return { apply: false, score, reason: `spam: ${spam.reasons[0]}` };
  const exp = parseExperience(job.experience);
  if (exp && (plan.years + 1 < exp[0] || plan.years > exp[1] + 2)) return { apply: false, score, reason: `experience mismatch (${job.experience})` };
  if (score < acc.minMatchScore) return { apply: false, score, reason: `low match (${score})` };
  return { apply: true, score };
}
