import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decide, fingerprint, spamCheck, matchScore } from './filters';
import { Account, JobListing } from './types';

const acc: Account = {
  id: 'a1', label: 'Py', email: 'x', role: 'python backend developer', locations: ['Bengaluru'],
  minExperience: 2, maxExperience: 5, dailyCap: 40, minMatchScore: 55, mustHave: ['python', 'django'],
  blockedCompanies: ['Acme Staffing'], blockedKeywords: ['night shift'], enabled: true
};
const desc = 'We are hiring a Python backend developer to build REST APIs with Django, PostgreSQL and AWS. You will own services end to end and work with a small product team.';
const job = (o: Partial<JobListing> = {}): JobListing => ({
  jobId: '1', title: 'Python Backend Developer', company: 'Good Co', location: 'Bengaluru',
  experience: '2-5 Yrs', skills: ['python', 'django'], description: desc,
  postedAt: new Date().toISOString(), url: '', applyType: 'naukri', ...o
});
const none = () => false;

test('applies to a good match', () => assert.equal(decide(job(), acc, none).apply, true));
test('skips duplicates', () => assert.equal(decide(job(), acc, () => true).reason, 'duplicate'));
test('skips external apply', () => assert.equal(decide(job({ applyType: 'external' }), acc, none).apply, false));
test('skips blocked company', () => assert.equal(decide(job({ company: 'ACME Staffing Pvt Ltd' }), acc, none).reason, 'blocked company'));
test('flags spam phrase', () => assert.equal(spamCheck(job({ description: desc + ' Registration fee of 500 required.' })).spam, true));
test('flags short description', () => assert.equal(spamCheck(job({ description: 'Urgent hiring' })).spam, true));
test('experience mismatch lowers score', () => assert.ok(matchScore(job({ experience: '10-15 Yrs' }), acc) < matchScore(job(), acc)));
test('fingerprint ignores case/punctuation', () =>
  assert.equal(fingerprint({ company: 'Good Co.', title: 'Python  Developer', location: 'Bengaluru, KA' }),
               fingerprint({ company: 'good co', title: 'python developer', location: 'bengaluru' })));

import { mapJob, searchUrl } from './naukri';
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
  assert.equal(searchUrl({ ...acc, role: 'Python Backend Developer', minExperience: 3 }, 'Bengaluru', 2),
    'https://www.naukri.com/python-backend-developer-jobs-in-bengaluru-2?experience=3&jobAge=7');
});
