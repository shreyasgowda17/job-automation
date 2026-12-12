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
 * userData/profiles/<id>, driven headless with the Microsoft Edge that ships with Windows,
 * so no extra browser download is needed.
 *
 * Login is done ONCE in a visible window (openLoginWindow) so the user can solve OTP/captcha
 * themselves; afterwards the session cookies are reused in the background.
 *
 * NOTE: search/apply selectors are placeholders until verified against the live site
 * with a real account. Nothing here bypasses captchas or OTP.
 */
export class PlaywrightNaukriClient implements NaukriClient {
  private ctx?: BrowserContext;
  constructor(private profileRoot: string, private accountId: string) {}

  private async context(headless = true) {
    if (this.ctx) return this.ctx;
    const { chromium } = await import('playwright-core');
    this.ctx = await chromium.launchPersistentContext(path.join(this.profileRoot, this.accountId), {
      channel: 'msedge', headless, viewport: { width: 1280, height: 800 }
    });
    return this.ctx;
  }

  static async openLoginWindow(profileRoot: string, accountId: string): Promise<void> {
    const c = new PlaywrightNaukriClient(profileRoot, accountId);
    const ctx = await c.context(false);
    const page = ctx.pages()[0] ?? (await ctx.newPage());
    await page.goto('https://www.naukri.com/nlogin/login');
    // Wait until the user closes the window after logging in.
    await new Promise<void>(res => ctx.on('close', () => res()));
  }

  async isLoggedIn() {
    const ctx = await this.context();
    const page = await ctx.newPage();
    try {
      await page.goto('https://www.naukri.com/mnjuser/homepage', { waitUntil: 'domcontentloaded' });
      return !page.url().includes('login');
    } finally { await page.close(); }
  }

  async search(acc: Account, pageNo: number): Promise<JobListing[]> {
    // TODO(verify live): build the search URL from role/location/experience, read job cards.
    void acc; void pageNo;
    throw new Error('Naukri search not wired yet: needs a live session to verify selectors');
  }

  async apply(job: JobListing, acc: Account) {
    // TODO(verify live): open job page in background tab, click Apply, handle questionnaire from saved answers.
    void job; void acc;
    return { ok: false, reason: 'not implemented' };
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
