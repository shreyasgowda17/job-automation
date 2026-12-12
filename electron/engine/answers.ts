import { NaukriProfile, Preferences } from './types';

/**
 * Answers recruiter questions from Naukri's apply chatbot.
 * Pure function, no browser: easy to test and to extend.
 * Returns null when it does not know; the question is then saved for the user to answer once.
 */
export interface Question {
  text: string;
  kind: 'text' | 'single' | 'multi';
  options: string[];
}
export interface AnswerContext {
  profile: NaukriProfile;
  prefs: Preferences;
  saved: { question: string; answer: string | null }[];
}
export type AnswerResult = { value: string; source: string } | null;

export const normQ = (s: string) => s.toLowerCase().replace(/[^a-z0-9+#. ]+/g, ' ').replace(/\s+/g, ' ').trim();

const YES = /^(yes|y|yeah|sure|ok)\b/i;
const NO = /^(no|n|not)\b/i;

function pick(options: string[], ...prefs: RegExp[]): string | undefined {
  for (const re of prefs) { const o = options.find(x => re.test(x)); if (o) return o; }
  return undefined;
}

/** Choose the option whose numeric range contains n, e.g. "2-4 years", "5+ years", "Less than 1 year". */
export function pickRange(options: string[], n: number): string | undefined {
  let best: string | undefined;
  for (const o of options) {
    const t = o.toLowerCase().replace(/,/g, '');
    const range = t.match(/(\d+(?:\.\d+)?)\s*(?:-|to)\s*(\d+(?:\.\d+)?)/);
    if (range && n >= +range[1] && n <= +range[2]) return o;
    const plus = t.match(/(\d+(?:\.\d+)?)\s*\+|(?:more than|above|over|greater than)\s*(\d+(?:\.\d+)?)/);
    if (plus && n >= +(plus[1] ?? plus[2])) best = o;
    const less = t.match(/(?:less than|below|under|upto|up to)\s*(\d+(?:\.\d+)?)/);
    if (less && n < +less[1]) return o;
    const exact = t.match(/^(\d+(?:\.\d+)?)\s*(?:years?|yrs?|lpa|lakhs?|days?)?$/);
    if (exact && +exact[1] === Math.round(n)) return o;
  }
  return best;
}

function yesNo(q: Question, yes: boolean): string {
  if (q.options.length) return pick(q.options, yes ? YES : NO) ?? (yes ? q.options[0] : q.options[q.options.length - 1]);
  return yes ? 'Yes' : 'No';
}

function numeric(q: Question, n: number, unit = ''): string {
  if (q.options.length) return pickRange(q.options, n) ?? '';
  return `${Number.isInteger(n) ? n : n.toFixed(1)}${unit}`;
}

function similar(a: string, b: string): boolean {
  if (a === b || a.includes(b) || b.includes(a)) return true;
  const wa = new Set(a.split(' ').filter(w => w.length > 2)), wb = new Set(b.split(' ').filter(w => w.length > 2));
  const inter = [...wa].filter(w => wb.has(w)).length;
  return inter / Math.max(1, Math.min(wa.size, wb.size)) >= 0.8 && inter >= 3;
}

export function answerQuestion(q: Question, ctx: AnswerContext): AnswerResult {
  const t = normQ(q.text);
  const { profile: p, prefs } = ctx;
  const ok = (value: string | undefined, source: string): AnswerResult => (value ? { value, source } : null);

  // 1. Answers the user saved before always win.
  const saved = ctx.saved.find(s => s.answer && similar(t, normQ(s.question)));
  if (saved?.answer) {
    if (!q.options.length) return { value: saved.answer, source: 'saved' };
    const o = q.options.find(x => normQ(x) === normQ(saved.answer!)) ?? q.options.find(x => normQ(x).includes(normQ(saved.answer!)));
    if (o) return { value: o, source: 'saved' };
  }

  // 2. Interview mode.
  if (/interview|round/.test(t)) {
    const asksVirtual = /virtual|online|video|telephonic|phone|remote|teams|zoom|google meet/.test(t);
    const asksInPerson = /f2f|face to face|in person|walk ?in|office|venue|onsite|on site|physical/.test(t);
    if (q.options.length) {
      const o = prefs.virtualInterviewOnly ? pick(q.options, /virtual|online|video|telephonic|remote/i) : undefined;
      if (o) return { value: o, source: 'preference: virtual interview' };
    }
    if (asksInPerson && !asksVirtual) return ok(yesNo(q, !prefs.virtualInterviewOnly), 'preference: virtual interview');
    if (asksVirtual) return ok(yesNo(q, true), 'preference: virtual interview');
  }

  // 3. Joining / notice period.
  if (/notice|join|joining|how soon|start date|available to start|availability/.test(t)) {
    if (/serving|currently on notice|last working/.test(t)) {
      if (q.options.length) return ok(pick(q.options, /immediate/i, YES) , 'preference: immediate joiner');
      return ok(prefs.immediateJoiner ? 'Immediately available' : (p.noticePeriod ?? ''), 'preference: immediate joiner');
    }
    if (prefs.immediateJoiner) {
      if (q.options.length) return ok(pick(q.options, /immediate/i, /^0\b|0 ?days/i, /15 days or less|less than 15|within 15|up ?to 15/i, /^yes/i), 'preference: immediate joiner');
      if (/days|how many|number/.test(t)) return { value: '0', source: 'preference: immediate joiner' };
      if (/^(are|can|will|would|do) you/.test(t)) return { value: 'Yes', source: 'preference: immediate joiner' };
      return { value: 'Immediate', source: 'preference: immediate joiner' };
    }
    if (p.noticePeriod) return ok(q.options.length ? pick(q.options, new RegExp(p.noticePeriod.split(' ')[0], 'i')) : p.noticePeriod, 'profile: notice period');
  }

  // 4. Salary.
  if (/ctc|salary|package|compensation|lpa|lakhs/.test(t)) {
    const expected = /expect|desired|looking for/.test(t);
    const lakhs = expected ? (prefs.expectedCtcLakhs ?? (p.currentCtcLakhs ? Math.round(p.currentCtcLakhs * 1.3 * 10) / 10 : undefined)) : p.currentCtcLakhs;
    if (lakhs !== undefined) {
      if (q.options.length) return ok(pickRange(q.options, lakhs), expected ? 'preference: expected CTC' : 'profile: current CTC');
      const absolute = /inr|rupees|per annum|absolute|in numbers/.test(t) && !/lakh|lpa|lac/.test(t);
      return { value: absolute ? String(Math.round(lakhs * 100000)) : String(lakhs), source: expected ? 'preference: expected CTC' : 'profile: current CTC' };
    }
    return null;
  }

  // 5. Years of experience (total or in a skill the profile lists).
  if (/experience|exp\b|years|yrs/.test(t) && p.totalExpYears !== undefined) {
    const skills = (p.skills ?? []).map(normQ);
    const mentioned = t.match(/(?:experience|exp|work(?:ed)?)\s+(?:do you have\s+)?(?:in|with|on)\s+([a-z0-9+#. ]{2,40}?)(?:\?|$| and | or |,)/)?.[1]?.trim();
    const total = !mentioned || /total|overall|relevant|it\b|software|industry/.test(mentioned);
    if (total) return ok(numeric(q, p.totalExpYears), 'profile: total experience');
    const has = skills.some(s => s && (mentioned.includes(s) || s.includes(mentioned)))
      || normQ(`${p.headline ?? ''} ${p.designation ?? ''}`).includes(mentioned);
    if (has) return ok(numeric(q, p.totalExpYears), `profile: skill ${mentioned}`);
    return null;   // a skill not on the profile: ask the user rather than guess
  }

  // 6. Location and relocation.
  if (/relocat|willing to (work|move)|comfortable (working|with|to work)|work from office|wfo|hybrid|onsite|on site|commute|shift|rotational|night/.test(t)) {
    if (/night|rotational/.test(t)) return null;  // personal call, ask once
    return ok(yesNo(q, prefs.willingToRelocate), 'preference: relocation/work mode');
  }
  if (/current(ly)? (location|city|based)|where are you (located|based)|your location|which city/.test(t)) {
    if (q.options.length && p.currentLocation) return ok(pick(q.options, new RegExp(p.currentLocation.split(/[ ,(]/)[0], 'i')), 'profile: location');
    return ok(p.currentLocation, 'profile: location');
  }

  // 7. Identity basics.
  if (/^(what is )?(your )?(full )?name\b/.test(t)) return ok(p.name, 'profile: name');
  if (/current (company|employer|organi[sz]ation)/.test(t)) return ok(p.company, 'profile: company');
  if (/current (designation|role|title)/.test(t)) return ok(p.designation, 'profile: designation');

  // 8. Plain yes/no questions about willingness or ability.
  if (/^(are|can|will|would|do|is it|have) you\b|^are you (ok|okay|comfortable|fine)/.test(t)) {
    if (/bond|agreement|contract|pay|fee|deposit|night|weekend/.test(t)) return null;
    if (q.options.length === 0 || q.options.some(o => YES.test(o))) return { value: yesNo(q, true), source: 'default: yes' };
  }
  return null;
}
