import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answerQuestion, pickRange, Question, AnswerContext } from './answers';

const ctx: AnswerContext = {
  profile: { name: 'Test User', totalExpYears: 3.5, skills: ['Python', 'Django', 'FastAPI', 'AWS'], preferredLocations: [], desiredRoles: [],
    currentLocation: 'Bengaluru', currentCtcLakhs: 8, designation: 'Backend Developer', company: 'Acme' },
  prefs: { virtualInterviewOnly: true, immediateJoiner: true, willingToRelocate: true },
  saved: [{ question: 'Do you have a valid passport', answer: 'Yes' }]
};
const q = (text: string, options: string[] = []): Question => ({ text, kind: options.length ? 'single' : 'text', options });
const a = (text: string, options?: string[]) => answerQuestion(q(text, options), ctx)?.value;

test('notice period picks immediate', () => assert.equal(a('What is your notice period?', ['Immediate', '15 Days', '1 Month', '3 Months']), 'Immediate'));
test('notice period in days', () => assert.equal(a('What is your notice period in days?'), '0'));
test('can you join immediately', () => assert.equal(a('Can you join immediately?', ['Yes', 'No']), 'Yes'));
test('virtual interview preferred', () => assert.equal(a('Preferred mode of interview?', ['Face to Face', 'Virtual']), 'Virtual'));
test('declines in-person interview', () => assert.equal(a('Are you available for a face to face interview at our office?', ['Yes', 'No']), 'No'));
test('total experience number', () => assert.equal(a('How many years of total experience do you have?'), '3.5'));
test('experience in listed skill', () => assert.equal(a('How many years of experience do you have in Django?'), '3.5'));
test('experience in unknown skill asks user', () => assert.equal(a('How many years of experience do you have in Golang?'), undefined));
test('experience range option', () => assert.equal(a('Total experience?', ['0-1 years', '1-3 years', '3-5 years', '5+ years']), '3-5 years'));
test('current ctc in lakhs', () => assert.equal(a('What is your current CTC in lakhs?'), '8'));
test('expected ctc derives from current', () => assert.equal(a('What is your expected CTC (LPA)?'), '10.4'));
test('current location', () => assert.equal(a('What is your current location?'), 'Bengaluru'));
test('relocation yes', () => assert.equal(a('Are you willing to relocate to Pune?', ['Yes', 'No']), 'Yes'));
test('saved answer wins', () => assert.equal(a('Do you have a valid passport?', ['Yes', 'No']), 'Yes'));
test('bond question is left to user', () => assert.equal(a('Are you okay with signing a 2 year bond?', ['Yes', 'No']), undefined));
test('night shift left to user', () => assert.equal(a('Are you comfortable working in night shifts?', ['Yes', 'No']), undefined));
test('pickRange plus', () => assert.equal(pickRange(['0-2', '2-5', '5+'], 7), '5+'));
