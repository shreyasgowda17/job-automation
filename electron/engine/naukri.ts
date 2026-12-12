import path from 'node:path';
import type { BrowserContext, Page } from 'playwright-core';
import { JobListing, NaukriProfile, SearchPlan } from './types';
import { AnswerContext, answerQuestion, Question } from './answers';
import { extractProfile } from './profile';

export interface ImportDiagnostics {
  pages: { url: string; status: number }[];
  api: { url: string; status: number; keys: string[] }[];
  found: string[];
}

const PROFILE_API = `https://www.naukri.com/cloudgateway-mynaukri/resman-aggregator-services/v2/users/self?expand_level=4`;
const DASHBOARD_API = `https://www.naukri.com/cloudgateway-mynaukri/resman-aggregator-services/v0/users/self/dashboard`;

export interface ApplyResult { ok: boolean; reason?: string; answered?: number; unanswered?: string }

export interface NaukriClient {
  /** Returns false if the saved session is gone and the user must log in again. */
  isLoggedIn(): Promise<boolean>;
  syncProfile(): Promise<{ profile: NaukriProfile; raw: unknown[]; diagnostics: ImportDiagnostics }>;
  search(plan: SearchPlan, freshnessDays: number): Promise<JobListing[]>;
  recommended(): Promise<JobListing[]>;
  apply(job: JobListing, ctx: AnswerContext, log: (q: string, a: string | null, source?: string) => void): Promise<ApplyResult>;
  close(): Promise<void>;
}

const BASE = 'https://www.naukri.com';
const slug = (s: string) => s.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const stripHtml = (s = '') => s.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/[ \t]+/g, ' ').trim();
const pause = (min: number, max: number) => new Promise(r => setTimeout(r, min + Math.random() * (max - min)));

/** Naukri's SEO results URL, e.g. /python-developer-jobs-in-bengaluru-2?experience=3&jobAge=1 (verified live). */
export function searchUrl(role: string, location: string | undefined, years: number, freshnessDays: number, pageNo: number): string {
  const remote = location?.toLowerCase() === 'remote';
  const loc = location && !remote ? location.split(/[(,]/)[0].trim() : undefined;
  const p = `${slug(role)}-jobs${loc ? `-in-${slug(loc)}` : ''}${pageNo > 1 ? `-${pageNo}` : ''}`;
  const q = new URLSearchParams();
  if (remote) q.set('wfhType', '2');
  q.set('experience', String(years));
  q.set('jobAge', String(freshnessDays));
  return `${BASE}/${p}?${q}`;
}

/** Map one job object from Naukri's JSON (search or recommended) to our model. */
export function mapJob(j: any): JobListing {
  const ph = (t: string) => (j.placeholders ?? []).find((p: any) => p.type === t)?.label as string | undefined;
  const url = String(j.jdURL ?? j.jdUrl ?? j.jobUrl ?? '');
  return {
    jobId: String(j.jobId),
    title: j.title ?? j.jobTitle ?? '',
    company: j.companyName ?? j.company ?? '',
    location: ph('location') ?? (Array.isArray(j.locations) ? j.locations.map((l: any) => l.label ?? l).join(', ') : j.location ?? ''),
    experience: j.experienceText ?? ph('experience') ?? (j.minimumExperience != null ? `${j.minimumExperience}-${j.maximumExperience} Yrs` : ''),
    salary: ph('salary'),
    skills: (Array.isArray(j.tagsAndSkills) ? j.tagsAndSkills : String(j.tagsAndSkills ?? j.keySkills ?? '').split(','))
      .map((x: any) => String(x?.label ?? x).trim()).filter(Boolean),
    description: stripHtml(j.jobDescription ?? j.description ?? ''),
    postedAt: new Date(Number(j.createdDate ?? j.addDate) || Date.now()).toISOString(),
    url: url.startsWith('http') ? url : BASE + url,
    applyType: j.companyApplyJob || j.applyRedirectUrl ? 'external' : j.questionnaireIdPresent ? 'questionnaire' : 'naukri',
    isConsultancy: j.consultant === true || j.isConsultant === true
  };
}

/** Find every object that looks like a job (has jobId + title) anywhere in a JSON payload. */
export function findJobs(node: any, out: any[] = [], depth = 0): any[] {
  if (!node || typeof node !== 'object' || depth > 10) return out;
  if (Array.isArray(node)) { node.forEach(n => findJobs(n, out, depth + 1)); return out; }
  if (node.jobId && (node.title || node.jobTitle)) { out.push(node); return out; }
  for (const v of Object.values(node)) findJobs(v, out, depth + 1);
  return out;
}

const CHAT = {
  drawer: '.chatbot_Drawer, [id*="ChatbotContainer"]',
  botMsg: 'li.botItem, .chatbot_ListItem.botItem',
  options: '.ssrc__radio-btn-container, .mcc__checkbox-container, .multicheckboxes-container label, .chatbot_Chip',
  multi: '.mcc__checkbox-container, .multicheckboxes-container label',
  text: 'div.textArea[contenteditable="true"], .chatbot_InputContainer [contenteditable="true"], .chatbot_InputContainer input[type="text"], .chatbot_InputContainer textarea',
  save: '.sendMsg, .sendMsgbtn_container button, button:text-is("Save"), button:text-is("Submit")'
};

/**
 * Real client. Each account gets its own persistent browser profile under
 * userData/profiles/<id>, driven headless with the Microsoft Edge that ships with Windows.
 * Login is done once in a visible window so the user handles OTP/captcha themselves.
 */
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
    this.ctx.setDefaultTimeout(30_000);
    return this.ctx;
  }

  static async openLoginWindow(profileRoot: string, accountId: string): Promise<void> {
    const c = new PlaywrightNaukriClient(profileRoot, accountId);
    const ctx = await c.context(false);
    const page = ctx.pages()[0] ?? (await ctx.newPage());
    await page.goto(`${BASE}/nlogin/login`);
    // Close the window automatically once the user lands on their logged-in home page.
    const done = new Promise<void>(res => ctx.on('close', () => res()));
    page.on('framenavigated', f => {
      if (f === page.mainFrame() && /mnjuser\/homepage|naukri\.com\/?$/.test(f.url()) && !/login/.test(f.url()))
        setTimeout(() => ctx.close().catch(() => {}), 2500);
    });
    await done;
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

  /** Open pages and keep every JSON body Naukri loads while they render. */
  private async captureJson(urls: string[], settleMs = 6000): Promise<{ url: string; status: number; body: any }[]> {
    const ctx = await this.context();
    const page = await ctx.newPage();
    const got: { url: string; status: number; body: any }[] = [];
    page.on('response', async r => {
      try {
        if (!r.url().includes('naukri.com') || !(r.headers()['content-type'] ?? '').includes('json')) return;
        got.push({ url: r.url().split('?')[0], status: r.status(), body: await r.json().catch(() => null) });
      } catch { /* body not available */ }
    });
    try {
      for (const u of urls) {
        await page.goto(u, { waitUntil: 'domcontentloaded', timeout: 45_000 });
        if (/login/i.test(page.url())) throw new Error('logged out');
        await page.waitForTimeout(settleMs);
      }
    } finally { await page.close(); }
    return got;
  }

  /**
   * Read the profile three ways and merge: (1) JSON the profile page loads by itself,
   * (2) a direct call to Naukri's own profile API from inside the logged-in page,
   * (3) the visible text of the profile page as a last resort.
   */
  async syncProfile() {
    const captured = await this.captureJson([`${BASE}/mnjuser/profile`, `${BASE}/mnjuser/homepage`], 7000);
    const ctx = await this.context();
    const page = await ctx.newPage();
    let api: { url: string; status: number; body: any }[] = [];
    let text = '';
    try {
      await page.goto(`${BASE}/mnjuser/profile`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
      await page.waitForTimeout(4000);
      const token = (await ctx.cookies(BASE)).find(c => c.name === 'nauk_at')?.value;
      api = await page.evaluate(async ({ urls, token }) => Promise.all(urls.map(async (u: string) => {
        try {
          const r = await fetch(u, { credentials: 'include', headers: {
            accept: 'application/json', 'content-type': 'application/json', appid: '105', systemid: 'Naukri', clientid: 'd3skt0p',
            'x-requested-with': 'XMLHttpRequest', ...(token ? { authorization: `Bearer ${token}` } : {}) } });
          return { url: u, status: r.status, body: r.ok ? await r.json().catch(() => null) : null };
        } catch { return { url: u, status: 0, body: null }; }
      })), { urls: [PROFILE_API, DASHBOARD_API], token });
      text = (await page.locator('body').innerText().catch(() => '')).slice(0, 30000);
    } finally { await page.close(); }

    const bodies = [...api.map(a => a.body), ...captured.map(c => c.body)].filter(Boolean);
    const profile = extractProfile(bodies, text);
    const keysOf = (b: any) => { const p = Array.isArray(b?.profile) ? b.profile[0] : b?.profile ?? b; return p && typeof p === 'object' ? Object.keys(p).slice(0, 60) : []; };
    const diagnostics: ImportDiagnostics = {
      pages: captured.map(c => ({ url: c.url.replace(BASE, ''), status: c.status })).slice(0, 40),
      api: api.map(a => ({ url: a.url.replace(BASE, '').split('?')[0], status: a.status, keys: keysOf(a.body) })),
      found: Object.entries(profile).filter(([k, v]) => k !== 'syncedAt' && v !== undefined && !(Array.isArray(v) && !v.length)).map(([k]) => k)
    };
    return { profile, raw: [...api, ...captured], diagnostics };
  }

  async recommended(): Promise<JobListing[]> {
    const raw = await this.captureJson([`${BASE}/mnjuser/recommendedjobs`], 7000);
    const jobs = new Map<string, JobListing>();
    for (const r of raw) for (const j of findJobs(r.body)) {
      const m = mapJob(j);
      if (m.jobId && m.title) jobs.set(m.jobId, { ...m, source: 'recommended' });
    }
    return [...jobs.values()];
  }

  async search(plan: SearchPlan, freshnessDays: number): Promise<JobListing[]> {
    const ctx = await this.context();
    const locations: (string | undefined)[] = plan.locations.length ? plan.locations : [undefined];
    const out = new Map<string, JobListing>();
    for (const role of plan.roles) for (const loc of locations) {
      for (let p = 1; p <= 3; p++) {
        const page = await ctx.newPage();
        let count = 0;
        try {
          const resp = page.waitForResponse(r => r.url().includes('/jobapi/v3/search') && r.url().includes(`pageNo=${p}&`) && r.status() === 200, { timeout: 30_000 });
          await page.goto(searchUrl(role, loc, plan.years, freshnessDays, p), { waitUntil: 'domcontentloaded', timeout: 45_000 });
          const data = await (await resp.catch(() => null))?.json().catch(() => null);
          const jobs: any[] = data?.jobDetails ?? [];
          count = jobs.length;
          for (const j of jobs) { const m = mapJob(j); out.set(m.jobId, { ...m, source: 'search' }); }
        } finally { await page.close(); }
        if (count < 20) break;
        await pause(2000, 5000);
      }
    }
    return [...out.values()];
  }

  async apply(job: JobListing, ctx: AnswerContext, log: (q: string, a: string | null, source?: string) => void): Promise<ApplyResult> {
    const bctx = await this.context();
    const page = await bctx.newPage();
    try {
      await page.goto(job.url, { waitUntil: 'domcontentloaded', timeout: 45_000 });
      if (/login/i.test(page.url())) return { ok: false, reason: 'logged out' };
      await page.waitForTimeout(1500);
      const body = (await page.locator('body').innerText().catch(() => '')).slice(0, 20000);
      if (/daily quota has been (expired|exhausted|exceeded)|daily apply limit/i.test(body)) return { ok: false, reason: 'Naukri daily apply limit reached' };
      if (/job (has )?expired|no longer (available|accepting)/i.test(body)) return { ok: false, reason: 'job expired' };
      if (await page.locator('#already-applied').isVisible().catch(() => false)) return { ok: true, reason: 'already applied' };
      if (await page.locator('#company-site-button').isVisible().catch(() => false)) return { ok: false, reason: 'external company site' };
      const btn = page.locator('#apply-button');
      if (!(await btn.isVisible({ timeout: 10_000 }).catch(() => false))) return { ok: false, reason: 'apply button missing' };

      const posts: { ok: boolean; body: string }[] = [];
      page.on('response', async r => {
        if (r.request().method() === 'POST' && /apply/i.test(r.url()))
          posts.push({ ok: r.ok(), body: (await r.text().catch(() => '')).slice(0, 4000) });
      });
      await pause(800, 2000);
      await btn.click();
      await page.waitForTimeout(3000);

      let answered = 0;
      if (await page.locator(CHAT.drawer).first().isVisible().catch(() => false)) {
        const r = await this.answerChatbot(page, ctx, log);
        answered = r.answered;
        if (r.unanswered) return { ok: false, reason: 'needs your answer', answered, unanswered: r.unanswered };
      }

      const done = page.locator('text=/successfully applied|you have applied|application sent/i');
      if (await done.first().isVisible({ timeout: 8000 }).catch(() => false)) return { ok: true, answered };
      if (await page.locator('#already-applied').isVisible().catch(() => false)) return { ok: true, answered };
      const last = posts[posts.length - 1];
      if (last) {
        const t = last.body.toLowerCase();
        if (/quota|limit/.test(t)) return { ok: false, reason: 'Naukri daily apply limit reached', answered };
        if (last.ok && !/"error|fail|questionnaire/.test(t)) return { ok: true, answered };
      }
      return { ok: false, reason: 'could not confirm apply', answered };
    } finally { await page.close(); }
  }

  /** Read each recruiter question in the chat drawer, answer it, press Save, repeat. */
  private async answerChatbot(page: Page, ctx: AnswerContext, log: (q: string, a: string | null, source?: string) => void) {
    let answered = 0;
    for (let i = 0; i < 25; i++) {
      const drawer = page.locator(CHAT.drawer).first();
      if (!(await drawer.isVisible().catch(() => false))) break;
      const msgs = page.locator(CHAT.botMsg);
      const before = await msgs.count();
      if (before === 0) { await page.waitForTimeout(1500); continue; }
      const text = (await msgs.nth(before - 1).innerText().catch(() => '')).trim();
      const optEls = page.locator(CHAT.options.split(', ').map(x => `${x}:visible`).join(', '));
      const options = (await optEls.allInnerTexts().catch(() => [])).map(s => s.trim()).filter(Boolean);
      const multi = (await page.locator(CHAT.multi).count().catch(() => 0)) > 0;
      const textBox = page.locator(CHAT.text).last();
      const hasText = await textBox.isVisible().catch(() => false);
      if (!options.length && !hasText) { await page.waitForTimeout(1500); if (i > 3 && (await msgs.count()) === before) break; continue; }

      const q: Question = { text, kind: options.length ? (multi ? 'multi' : 'single') : 'text', options };
      const a = answerQuestion(q, ctx);
      log(text, a?.value ?? null, a?.source);
      if (!a) { await page.locator('.crossIcon, .chatBot-ic-cross').first().click().catch(() => {}); return { answered, unanswered: text }; }

      if (options.length) {
        const opt = optEls.filter({ hasText: a.value }).first();
        await (await opt.locator('label').count() ? opt.locator('label').first() : opt).click();
      } else {
        await textBox.click();
        await page.keyboard.type(a.value, { delay: 40 + Math.random() * 60 });
      }
      await pause(500, 1200);
      const save = page.locator(CHAT.save).last();
      if (await save.isVisible().catch(() => false)) await save.click().catch(() => {});
      answered++;
      // Wait for the next question or for the drawer to close.
      for (let w = 0; w < 20; w++) {
        await page.waitForTimeout(500);
        if (!(await drawer.isVisible().catch(() => false)) || (await msgs.count()) > before) break;
      }
    }
    return { answered, unanswered: undefined as string | undefined };
  }

  async close() { await this.ctx?.close(); this.ctx = undefined; }
}

/** Fake data so the dashboard and filters can be exercised without touching Naukri. */
export class DemoNaukriClient implements NaukriClient {
  private n = 0;
  async isLoggedIn() { return true; }
  async syncProfile() {
    return { raw: [], diagnostics: { pages: [], api: [], found: ['demo'] }, profile: { name: 'Demo User', designation: 'Python Backend Developer', headline: 'Python | Django | AWS', totalExpYears: 3,
      skills: ['Python', 'Django', 'FastAPI', 'AWS', 'PostgreSQL'], currentLocation: 'Bengaluru', preferredLocations: ['Bengaluru', 'Remote'],
      desiredRoles: ['Python Backend Developer'], currentCtcLakhs: 8, noticePeriod: '15 Days or less', syncedAt: new Date().toISOString() } };
  }
  async recommended() { return this.search({ roles: ['Python Backend Developer'], locations: ['Bengaluru'], years: 3, skills: ['python', 'django'] }); }
  async search(plan: SearchPlan): Promise<JobListing[]> {
    const role = plan.roles[0] ?? 'Developer';
    const companies = ['Freshworks', 'Razorpay', 'Zoho', 'QuickHire Consultancy', 'Swiggy', 'CRED', 'Acme Staffing', 'Postman'];
    const titles = [role, `Senior ${role}`, `${role} - Remote`, 'DATA ENTRY WORK FROM HOME', `Lead ${role}`];
    const long = `We are looking for a ${role} with ${plan.skills.slice(0, 3).join(', ')} experience to design, build and run production services.`;
    return Array.from({ length: 6 }, () => {
      const i = this.n++;
      const title = titles[i % titles.length];
      return {
        jobId: `demo-${i}-${Math.random().toString(36).slice(2, 7)}`, title, company: companies[(i * 3) % companies.length],
        location: plan.locations[0] ?? 'Bengaluru', experience: `${1 + (i % 4)}-${4 + (i % 6)} Yrs`,
        skills: plan.skills.slice(0, 4), description: title.startsWith('DATA') ? 'Earn from home. Registration fee applies.' : long,
        postedAt: new Date(Date.now() - (i % 3) * 86_400_000).toISOString(), url: 'https://www.naukri.com/',
        applyType: i % 7 === 0 ? 'external' : i % 3 === 0 ? 'questionnaire' : 'naukri', source: 'search'
      } satisfies JobListing;
    });
  }
  async apply(job: JobListing, ctx: AnswerContext, log: (q: string, a: string | null, source?: string) => void): Promise<ApplyResult> {
    if (job.applyType === 'questionnaire') {
      const qs: Question[] = [
        { text: 'What is your notice period?', kind: 'single', options: ['Immediate', '15 Days', '1 Month', '2 Months'] },
        { text: 'Preferred mode of interview?', kind: 'single', options: ['Face to Face', 'Virtual'] },
        { text: Math.random() < 0.3 ? 'Are you comfortable working in night shifts?' : 'How many years of experience do you have in Python?', kind: 'text', options: [] }
      ];
      let answered = 0;
      for (const q of qs) {
        const a = answerQuestion(q, ctx);
        log(q.text, a?.value ?? null, a?.source);
        if (!a) return { ok: false, reason: 'needs your answer', answered, unanswered: q.text };
        answered++;
      }
      return { ok: true, answered };
    }
    return Math.random() < 0.95 ? { ok: true } : { ok: false, reason: 'apply button missing' };
  }
  async close() {}
}
