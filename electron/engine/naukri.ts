import path from 'node:path';
import type { BrowserContext } from 'playwright-core';
import { Account, JobListing } from './types';

export interface NaukriClient {
  /** Returns false if the saved session is gone and the user must log in again. */
  isLoggedIn(): Promise<boolean>;
  search(acc: Account, page: number): Promise<JobListing[]>;
  apply(job: JobListing, acc: Account): Promise<{ ok: boolean; reason?: string }>;
  close(): Promise<void>;
}

/**
 * Real client. Each account gets its own persistent browser profile under
 * userData/profiles/<id>, driven headless with the Microsoft Edge that ships with Windows.
 *
 * Login is done ONCE in a visible window (openLoginWindow) so the user can solve OTP/captcha
 * themselves; afterwards the session cookies are reused in the background.
 *
 * Search reads the JSON that Naukri's own results page loads (/jobapi/v3/search), so we get
 * structured data without scraping HTML. Apply opens the job page in the hidden browser and
 * presses the site's own Apply button. Nothing here bypasses captchas or OTP.
 */
const BASE = 'https://www.naukri.com';
const slug = (s: string) => s.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const stripHtml = (s = '') => s.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/[ \t]+/g, ' ').trim();

export function searchUrl(acc: Account, location: string | undefined, pageNo: number): string {
  const loc = location && location.toLowerCase() !== 'remote' ? location : undefined;
  const path = `${slug(acc.role)}-jobs${loc ? `-in-${slug(loc)}` : ''}${pageNo > 1 ? `-${pageNo}` : ''}`;
  const q = new URLSearchParams();
  if (location?.toLowerCase() === 'remote') q.set('wfhType', '2');
  q.set('experience', String(acc.minExperience));
  q.set('jobAge', '7');
  return `${BASE}/${path}?${q}`;
}

/** Map one entry of /jobapi/v3/search `jobDetails` to our model. */
export function mapJob(j: any): JobListing {
  const ph = (t: string) => (j.placeholders ?? []).find((p: any) => p.type === t)?.label as string | undefined;
  return {
    jobId: String(j.jobId),
    title: j.title ?? '',
    company: j.companyName ?? '',
    location: ph('location') ?? '',
    experience: j.experienceText ?? ph('experience') ?? '',
    salary: ph('salary'),
    skills: String(j.tagsAndSkills ?? '').split(',').map((x: string) => x.trim()).filter(Boolean),
    description: stripHtml(j.jobDescription),
    postedAt: new Date(Number(j.createdDate) || Date.now()).toISOString(),
    url: BASE + (j.jdURL ?? ''),
    applyType: j.companyApplyJob ? 'external' : j.questionnaireIdPresent ? 'questionnaire' : 'naukri',
    isConsultancy: j.consultant === true || j.isConsultant === true
  };
}

export class PlaywrightNaukriClient implements NaukriClient {
  private ctx?: BrowserContext;
  constructor(private profileRoot: string, private accountId: string) {}

  private async context(headless = true) {
    if (this.ctx) return this.ctx;
    const { chromium } = await import('playwright-core');
    this.ctx = await chromium.launchPersistentContext(path.join(this.profileRoot, this.accountId), {
      channel: 'msedge', headless, viewport: { width: 1366, height: 850 },
      args: ['--disable-blink-features=AutomationControlled']
    });
    return this.ctx;
  }

  static async openLoginWindow(profileRoot: string, accountId: string): Promise<void> {
    const c = new PlaywrightNaukriClient(profileRoot, accountId);
    const ctx = await c.context(false);
    const page = ctx.pages()[0] ?? (await ctx.newPage());
    await page.goto(`${BASE}/nlogin/login`);
    // Wait until the user closes the window after logging in.
    await new Promise<void>(res => ctx.on('close', () => res()));
  }

  async isLoggedIn() {
    const ctx = await this.context();
    const page = await ctx.newPage();
    try {
      await page.goto(`${BASE}/mnjuser/homepage`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
      await page.waitForTimeout(1500);
      return !/login/i.test(page.url());
    } finally { await page.close(); }
  }

  async search(acc: Account, pageNo: number): Promise<JobListing[]> {
    const ctx = await this.context();
    const locations = acc.locations.length ? acc.locations : [undefined];
    const out = new Map<string, JobListing>();
    for (const loc of locations) {
      for (let p = pageNo; p < pageNo + 2; p++) {
        const page = await ctx.newPage();
        try {
          const resp = page.waitForResponse(r => r.url().includes('/jobapi/v3/search') && r.url().includes(`pageNo=${p}&`) && r.status() === 200, { timeout: 45_000 });
          await page.goto(searchUrl(acc, loc, p), { waitUntil: 'domcontentloaded', timeout: 45_000 });
          const data = await (await resp.catch(() => null))?.json().catch(() => null);
          if (!data) break;   // no such page (fewer results than expected)
          const jobs: any[] = data?.jobDetails ?? [];
          for (const j of jobs) { const m = mapJob(j); out.set(m.jobId, m); }
          if (jobs.length < 20) break;
        } finally { await page.close(); }
        await new Promise(r => setTimeout(r, 2000 + Math.random() * 4000));
      }
    }
    return [...out.values()];
  }

  async apply(job: JobListing, _acc: Account): Promise<{ ok: boolean; reason?: string }> {
    const ctx = await this.context();
    const page = await ctx.newPage();
    try {
      await page.goto(job.url, { waitUntil: 'domcontentloaded', timeout: 45_000 });
      if (/login/i.test(page.url())) return { ok: false, reason: 'logged out' };
      const already = page.locator('#already-applied, button:has-text("Applied")');
      if (await already.first().isVisible({ timeout: 4000 }).catch(() => false)) return { ok: true, reason: 'already applied' };
      if (await page.locator('#company-site-button').isVisible().catch(() => false)) return { ok: false, reason: 'external company site' };
      const btn = page.locator('#apply-button');
      if (!(await btn.isVisible({ timeout: 10_000 }).catch(() => false))) return { ok: false, reason: 'apply button missing' };

      const applyResp = page.waitForResponse(r => /apply/i.test(r.url()) && r.request().method() === 'POST', { timeout: 20_000 }).catch(() => null);
      await btn.click();
      const r = await applyResp;

      // A recruiter questionnaire opens as a chat drawer instead of applying straight away.
      const chatbot = page.locator('[class*="chatbot_Drawer"], [class*="chatbot_MessageContainer"]');
      if (await chatbot.first().isVisible({ timeout: 3000 }).catch(() => false)) return { ok: false, reason: 'needs recruiter questions' };

      const done = page.locator('text=/successfully applied|applied to|application sent/i, #already-applied');
      if (await done.first().isVisible({ timeout: 8000 }).catch(() => false)) return { ok: true };
      if (r && r.ok()) {
        const body = await r.json().catch(() => null);
        const txt = JSON.stringify(body ?? {}).toLowerCase();
        if (/daily.?quota|limit/.test(txt)) return { ok: false, reason: 'Naukri daily apply limit reached' };
        if (!/error|fail/.test(txt)) return { ok: true };
      }
      return { ok: false, reason: 'could not confirm apply' };
    } finally { await page.close(); }
  }

  async close() { await this.ctx?.close(); this.ctx = undefined; }
}

/** Fake listings so the dashboard and filters can be exercised without touching Naukri. */
export class DemoNaukriClient implements NaukriClient {
  private n = 0;
  async isLoggedIn() { return true; }
  async search(acc: Account): Promise<JobListing[]> {
    const companies = ['Freshworks', 'Razorpay', 'Zoho', 'QuickHire Consultancy', 'Swiggy', 'CRED', 'Acme Staffing', 'Postman'];
    const titles = [acc.role, `Senior ${acc.role}`, `${acc.role} - Remote`, 'DATA ENTRY WORK FROM HOME', `Lead ${acc.role}`];
    const long = `We are looking for a ${acc.role} with ${acc.mustHave.join(', ')} experience to design, build and run production services. You will work with product and platform teams.`;
    return Array.from({ length: 6 }, () => {
      const i = this.n++;
      const title = titles[i % titles.length];
      return {
        jobId: `demo-${acc.id}-${i}`, title, company: companies[(i * 3) % companies.length],
        location: acc.locations[0] ?? 'Bengaluru', experience: `${1 + (i % 4)}-${4 + (i % 6)} Yrs`,
        skills: acc.mustHave, description: title.startsWith('DATA') ? 'Earn from home. Registration fee applies.' : long,
        postedAt: new Date(Date.now() - (i % 12) * 86_400_000).toISOString(), url: 'https://www.naukri.com/',
        applyType: i % 7 === 0 ? 'external' : 'naukri'
      } satisfies JobListing;
    });
  }
  async apply() { return Math.random() < 0.95 ? { ok: true } : { ok: false, reason: 'apply button missing' }; }
  async close() {}
}
