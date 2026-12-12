import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decide, fingerprint, spamCheck, matchScore } from './filters';
import { mapJob, searchUrl } from './naukri';
import { extractProfile, searchPlan } from './profile';
import { Account, JobListing, SearchPlan } from './types';

const acc: Account = {
  id: 'a1', label: 'Py', connected: true, enabled: true, freshnessDays: 1, useRecommended: true, dailyCap: 0, minMatchScore: 50,
  profile: { skills: ['python', 'django'], preferredLocations: ['Bengaluru'], desiredRoles: ['Python Backend Developer'], totalExpYears: 3 },
  prefs: { virtualInterviewOnly: true, immediateJoiner: true, willingToRelocate: true },
  blockedCompanies: ['Acme Staffing'], blockedKeywords: ['night shift']
};
const plan: SearchPlan = searchPlan(acc);
const desc = 'We are hiring a Python backend developer to build REST APIs with Django, PostgreSQL and AWS. You will own services end to end.';
const job = (o: Partial<JobListing> = {}): JobListing => ({
  jobId: '1', title: 'Python Backend Developer', company: 'Good Co', location: 'Bengaluru',
  experience: '2-5 Yrs', skills: ['python', 'django'], description: desc,
  postedAt: new Date().toISOString(), url: '', applyType: 'naukri', ...o
});
const none = () => false;

test('plan comes from profile', () => { assert.deepEqual(plan.roles, ['Python Backend Developer']); assert.equal(plan.years, 3); });
test('applies to a good match', () => assert.equal(decide(job(), acc, plan, none).apply, true));
test('applies to questionnaire jobs too', () => assert.equal(decide(job({ applyType: 'questionnaire' }), acc, plan, none).apply, true));
test('skips duplicates', () => assert.equal(decide(job(), acc, plan, () => true).reason, 'duplicate'));
test('skips external apply', () => assert.equal(decide(job({ applyType: 'external' }), acc, plan, none).apply, false));
test('skips blocked company', () => assert.equal(decide(job({ company: 'ACME Staffing Pvt Ltd' }), acc, plan, none).reason, 'blocked company'));
test('skips experience mismatch', () => assert.match(decide(job({ experience: '8-12 Yrs' }), acc, plan, none).reason ?? '', /experience/));
test('flags spam phrase', () => assert.equal(spamCheck(job({ description: desc + ' Registration fee of 500 required.' })).spam, true));
test('flags empty description', () => assert.equal(spamCheck(job({ description: 'Urgent hiring' })).spam, true));
test('experience mismatch lowers score', () => assert.ok(matchScore(job({ experience: '10-15 Yrs' }), plan) < matchScore(job(), plan)));
test('fingerprint ignores case/punctuation', () =>
  assert.equal(fingerprint({ company: 'Good Co.', title: 'Python  Developer', location: 'Bengaluru, KA' }),
               fingerprint({ company: 'good co', title: 'python developer', location: 'bengaluru' })));

test('maps a Naukri search result', () => {
  const m = mapJob({ jobId: '021226046968', title: 'Backend Python Developer', companyName: 'Izmo Ltd', tagsAndSkills: 'AWS,Backend',
    placeholders: [{ type: 'experience', label: '3-5 Yrs' }, { type: 'location', label: 'Bengaluru' }], jobDescription: 'Python<br><br>FastAPI',
    createdDate: 1796212317815, jdURL: '/job-listings-x-021226046968', experienceText: '3-5 Yrs', companyApplyJob: false, questionnaireIdPresent: true });
  assert.equal(m.applyType, 'questionnaire');
  assert.equal(m.location, 'Bengaluru');
  assert.deepEqual(m.skills, ['AWS', 'Backend']);
  assert.equal(m.url, 'https://www.naukri.com/job-listings-x-021226046968');
});
test('builds search url', () => {
  assert.equal(searchUrl('Python Backend Developer', 'Bengaluru', 3, 1, 2),
    'https://www.naukri.com/python-backend-developer-jobs-in-bengaluru-2?experience=3&jobAge=1');
});
test('extracts profile from nested JSON', () => {
  const p = extractProfile([{ profile: [{ name: 'Test User', resumeHeadline: 'Python developer', keySkills: 'Python, Django ,AWS',
    totalExperience: { year: 3, month: 6 }, currentLocation: { label: 'Bengaluru' }, absoluteCtc: 800000, noticePeriod: '15 Days or less',
    desiredRole: ['Backend Developer'], preferredLocation: ['Pune', 'Bengaluru'] }] }]);
  assert.equal(p.name, 'Test User');
  assert.equal(p.totalExpYears, 3.5);
  assert.deepEqual(p.skills, ['Python', 'Django', 'AWS']);
  assert.equal(p.currentLocation, 'Bengaluru');
  assert.equal(p.currentCtcLakhs, 8);
  assert.deepEqual(p.desiredRoles, ['Backend Developer']);
  assert.deepEqual(p.preferredLocations, ['Pune', 'Bengaluru']);
});
import { profileFromText, headlineRole } from './profile';
test('reads experience and skills from profile page text', () => {
  const t = profileFromText('Deepu\nBackend Developer\n3 Years 6 Months\n₹ 8,00,000\nResume headline\nPython Developer | Django | AWS\nKey skills\nPython\nDjango\nAWS\nEmployment\n...');
  assert.equal(t.totalExpYears, 3.5);
  assert.equal(t.currentCtcLakhs, 8);
  assert.deepEqual(t.skills, ['Python', 'Django', 'AWS']);
  assert.equal(t.headline, 'Python Developer | Django | AWS');
});
test('role from headline', () => assert.equal(headlineRole('Experienced Python Backend Developer with 3 years in Django'), 'Python Backend Developer'));
test('role falls back to headline then top skill', () => {
  assert.deepEqual(searchPlan({ ...acc, profile: { skills: ['Python'], preferredLocations: [], desiredRoles: [], headline: 'Python Developer | AWS' } }).roles, ['Python Developer']);
  assert.deepEqual(searchPlan({ ...acc, profile: { skills: ['Python'], preferredLocations: [], desiredRoles: [] } }).roles, ['Python']);
});
test('extracts from full profile API shape', () => {
  const p = extractProfile([{ profile: [{ profileId: 'x', resumeHeadline: 'Backend Developer', keySkills: 'Python,Django' }] }], '4 Years 0 Months');
  assert.deepEqual(p.skills, ['Python', 'Django']);
  assert.equal(p.totalExpYears, 4);
});
