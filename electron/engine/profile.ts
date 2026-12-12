import { Account, NaukriProfile, SearchPlan } from './types';

/**
 * Best-effort extraction of profile facts from the JSON Naukri's own profile page loads.
 * We walk every captured response and pick values by key name, because the exact
 * response shapes are not documented and change over time.
 */
type Json = any;

function walk(node: Json, visit: (key: string, value: Json, parent: Json) => void, depth = 0) {
  if (!node || typeof node !== 'object' || depth > 12) return;
  for (const [k, v] of Object.entries(node)) {
    visit(k, v, node);
    if (v && typeof v === 'object') walk(v, visit, depth + 1);
  }
}

const str = (v: Json): string | undefined => {
  if (typeof v === 'string' && v.trim() && v.length < 300) return v.trim();
  if (v && typeof v === 'object' && typeof (v.label ?? v.value ?? v.name) === 'string') return String(v.label ?? v.value ?? v.name).trim();
  return undefined;
};

const list = (v: Json): string[] => {
  if (typeof v === 'string') return v.split(/[,|]/).map(s => s.trim()).filter(Boolean);
  if (Array.isArray(v)) return v.map(x => str(x)).filter((x): x is string => !!x);
  const one = str(v);
  return one ? [one] : [];
};

function years(v: Json): number | undefined {
  if (typeof v === 'number' && v >= 0 && v < 60) return v;
  if (typeof v === 'string') {
    const m = v.match(/(\d+(?:\.\d+)?)\s*(?:year|yr)/i) ?? v.match(/^(\d+(?:\.\d+)?)$/);
    if (m) return Number(m[1]);
  }
  if (v && typeof v === 'object') {
    const y = Number(v.year ?? v.years ?? v.Year ?? v.value);
    const mo = Number(v.month ?? v.months ?? v.Month ?? 0);
    if (!Number.isNaN(y) && y >= 0 && y < 60) return Math.round((y + (Number.isNaN(mo) ? 0 : mo / 12)) * 10) / 10;
  }
  return undefined;
}

function lakhs(v: Json): number | undefined {
  if (typeof v === 'number' && v > 0) return v > 1000 ? Math.round(v / 1000) / 100 : v;   // absolute INR -> lakhs
  if (typeof v === 'string') {
    const m = v.replace(/,/g, '').match(/(\d+(?:\.\d+)?)/);
    if (!m) return undefined;
    const n = Number(m[1]);
    if (/lac|lakh|lpa/i.test(v)) return n;
    return n > 1000 ? Math.round(n / 1000) / 100 : n;
  }
  if (v && typeof v === 'object') return lakhs(v.absoluteValue ?? v.value ?? v.amount);
  return undefined;
}

/** Pull facts out of the visible profile page text when the JSON did not have them. */
export function profileFromText(text: string): Partial<NaukriProfile> {
  const out: Partial<NaukriProfile> = {};
  const exp = text.match(/(\d{1,2})\s*Years?\s*(?:(\d{1,2})\s*Months?)?/i);
  if (exp) out.totalExpYears = Math.round((+exp[1] + (exp[2] ? +exp[2] / 12 : 0)) * 10) / 10;
  else if (/\bfresher\b/i.test(text)) out.totalExpYears = 0;
  const ctc = text.match(/₹\s*([\d,]+(?:\.\d+)?)\s*(lakh|lacs?|lpa)?/i);
  if (ctc) { const n = +ctc[1].replace(/,/g, ''); out.currentCtcLakhs = ctc[2] ? n : n > 1000 ? Math.round(n / 1000) / 100 : n; }
  const skills = text.match(/Key skills\s*\n([\s\S]{0,1500}?)\n\s*(?:Employment|Education|IT skills|Projects|Profile summary|Accomplishments)/i);
  if (skills) out.skills = skills[1].split('\n').map(s => s.trim()).filter(s => s && s.length < 40 && !/^(add|edit)/i.test(s)).slice(0, 40);
  const headline = text.match(/Resume headline\s*\n\s*(.{5,250})/i);
  if (headline && !/^add/i.test(headline[1])) out.headline = headline[1].trim();
  return out;
}

export function extractProfile(responses: Json[], pageText = ''): NaukriProfile {
  const p: NaukriProfile = { skills: [], preferredLocations: [], desiredRoles: [] };
  const skills = new Set<string>();
  const roles = new Set<string>();
  const prefLocs = new Set<string>();
  for (const r of responses) {
    walk(r, (key, value) => {
      const k = key.toLowerCase();
      if (!p.name && /^(name|fullname|username)$/.test(k)) p.name = str(value);
      else if (!p.headline && /resumeheadline|^headline$|profileheadline/.test(k)) p.headline = str(value);
      else if (!p.designation && /^(currentdesignation|designation|jobtitle)$/.test(k)) p.designation = str(value);
      else if (!p.company && /^(currentcompany|currentorganization|organization|employername)$/.test(k)) p.company = str(value);
      else if (p.totalExpYears === undefined && /^(totalexperience|experience|workexperience|exp|totalexp|yearsofexperience)$/.test(k)) p.totalExpYears = years(value);
      else if (/^(keyskills|skills|itskills|skillset)$/.test(k)) list(value).forEach(s => s.length < 40 && skills.add(s));
      else if (!p.currentLocation && /^(currentlocation|location|city|currentcity)$/.test(k)) p.currentLocation = str(value);
      else if (/^(preferredlocations?|desiredlocations?|preferredworklocations?)$/.test(k)) list(value).forEach(l => prefLocs.add(l));
      else if (/^(desiredroles?|preferredroles?|desiredjobroles?|role)$/.test(k)) list(value).forEach(x => x.length < 60 && roles.add(x));
      else if (p.currentCtcLakhs === undefined && /^(absolutectc|currentctc|ctc|currentsalary|annualsalary)$/.test(k)) p.currentCtcLakhs = lakhs(value);
      else if (!p.noticePeriod && /^noticeperiod$/.test(k)) p.noticePeriod = str(value);
    });
  }
  const fromText = pageText ? profileFromText(pageText) : {};
  if (p.totalExpYears === undefined) p.totalExpYears = fromText.totalExpYears;
  if (p.currentCtcLakhs === undefined) p.currentCtcLakhs = fromText.currentCtcLakhs;
  if (!p.headline) p.headline = fromText.headline;
  if (!skills.size) (fromText.skills ?? []).forEach(s => skills.add(s));
  p.skills = [...skills].slice(0, 40);
  p.desiredRoles = [...roles].slice(0, 5);
  p.preferredLocations = [...prefLocs].slice(0, 8);
  p.syncedAt = new Date().toISOString();
  return p;
}

/** "Python Developer | Django | AWS" -> "Python Developer". */
export function headlineRole(h?: string): string | undefined {
  if (!h) return undefined;
  const first = h.split(/\||,| with | - | – | at |\. /i)[0].replace(/^(experienced|passionate|skilled|aspiring|certified)\s+/i, '').trim();
  return first.length >= 3 && first.length <= 50 ? first : undefined;
}

/** What to search for: overrides first, then the Naukri profile. */
export function searchPlan(acc: Account): SearchPlan {
  const p = acc.profile;
  const roles: string[] = acc.roleOverride?.trim()
    ? acc.roleOverride.split(',').map(s => s.trim()).filter(Boolean)
    : [...new Set([...(p.desiredRoles ?? []), p.designation, headlineRole(p.headline)]
        .filter((x): x is string => !!x))].slice(0, 2);
  if (!roles.length && p.skills?.length) roles.push(p.skills[0]);   // last resort: top skill as keyword
  const locations = acc.locationsOverride?.length
    ? acc.locationsOverride
    : [...new Set([...(p.preferredLocations ?? []), p.currentLocation].filter((x): x is string => !!x))].slice(0, 3);
  return { roles, locations, years: Math.floor(p.totalExpYears ?? 0), skills: p.skills ?? [] };
}
