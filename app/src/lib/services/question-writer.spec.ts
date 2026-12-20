import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { generateCompetencyQuestions, generateCompetencyQuestionQuery } from './question-writer';
import { isSessionExpiredError } from './session-expiry';
import { sessionStore } from '#lib/stores/session-store.svelte.js';

beforeEach(() => sessionStore.reset());
afterEach(() => sessionStore.reset());

const res = (status: number, body: unknown) =>
	new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('generateCompetencyQuestions (competency-question-assistant STORY-009)', () => {
	it('posts through apiUrl and returns the alternatives', async () => {
		const fetchFn = vi.fn(async () => res(200, { alternatives: ['Q1?', 'Q2?', 'Q3?'] }));
		const result = await generateCompetencyQuestions(fetchFn as unknown as typeof fetch, 'Classes: Person', 'Find employees');
		expect(result).toEqual(['Q1?', 'Q2?', 'Q3?']);
		const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
		expect(url).toBe('/api/questionwriter/generate-questions');
		expect(init.method).toBe('POST');
		expect(JSON.parse(String(init.body))).toEqual({ context: 'Classes: Person', instructions: 'Find employees' });
	});

	it('produces a generic network-error message on a thrown fetch error', async () => {
		const fetchFn = vi.fn(async () => {
			throw new TypeError('offline');
		});
		await expect(
			generateCompetencyQuestions(fetchFn as unknown as typeof fetch, 'Classes: Person', '')
		).rejects.toThrow(/network/i);
	});

	it('surfaces the backend message field on a non-2xx response', async () => {
		const fetchFn = vi.fn(async () => res(502, { message: 'Question writer provider error: boom' }));
		await expect(
			generateCompetencyQuestions(fetchFn as unknown as typeof fetch, 'Classes: Person', '')
		).rejects.toThrow('Question writer provider error: boom');
	});

	it('falls back to a status message when the error body is not JSON', async () => {
		const fetchFn = vi.fn(async () => new Response('<html>', { status: 500 }));
		await expect(
			generateCompetencyQuestions(fetchFn as unknown as typeof fetch, 'Classes: Person', '')
		).rejects.toThrow(/500/);
	});

	it('rejects an empty context without calling fetchFn', async () => {
		const fetchFn = vi.fn();
		await expect(generateCompetencyQuestions(fetchFn as unknown as typeof fetch, '', 'anything')).rejects.toThrow();
		expect(fetchFn).not.toHaveBeenCalled();
	});

	it('throws a SessionExpiredError on a 401 response', async () => {
		const fetchFn = vi.fn(async () => res(401, { message: 'Sign in required' }));
		const err = await generateCompetencyQuestions(fetchFn as unknown as typeof fetch, 'Classes: Person', '').catch(
			(e) => e
		);
		expect(isSessionExpiredError(err)).toBe(true);
		expect(sessionStore.expired).toBe(true);
	});
});

describe('generateCompetencyQuestionQuery (competency-question-assistant STORY-009)', () => {
	it('posts through apiUrl and returns the query', async () => {
		const fetchFn = vi.fn(async () => res(200, { query: 'SELECT * WHERE { ?s ?p ?o }' }));
		const result = await generateCompetencyQuestionQuery(fetchFn as unknown as typeof fetch, 'Question: ...');
		expect(result).toBe('SELECT * WHERE { ?s ?p ?o }');
		const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
		expect(url).toBe('/api/questionwriter/generate-query');
		expect(init.method).toBe('POST');
		expect(JSON.parse(String(init.body))).toEqual({ context: 'Question: ...' });
	});

	it('produces a generic network-error message on a thrown fetch error', async () => {
		const fetchFn = vi.fn(async () => {
			throw new TypeError('offline');
		});
		await expect(generateCompetencyQuestionQuery(fetchFn as unknown as typeof fetch, 'Question: ...')).rejects.toThrow(
			/network/i
		);
	});

	it('surfaces the backend message field on a non-2xx response', async () => {
		const fetchFn = vi.fn(async () => res(502, { message: 'Question writer provider error: boom' }));
		await expect(generateCompetencyQuestionQuery(fetchFn as unknown as typeof fetch, 'Question: ...')).rejects.toThrow(
			'Question writer provider error: boom'
		);
	});

	it('falls back to a status message when the error body is not JSON', async () => {
		const fetchFn = vi.fn(async () => new Response('<html>', { status: 500 }));
		await expect(generateCompetencyQuestionQuery(fetchFn as unknown as typeof fetch, 'Question: ...')).rejects.toThrow(
			/500/
		);
	});

	it('rejects an empty context without calling fetchFn', async () => {
		const fetchFn = vi.fn();
		await expect(generateCompetencyQuestionQuery(fetchFn as unknown as typeof fetch, '')).rejects.toThrow();
		expect(fetchFn).not.toHaveBeenCalled();
	});

	it('throws a SessionExpiredError on a 401 response', async () => {
		const fetchFn = vi.fn(async () => res(401, { message: 'Sign in required' }));
		const err = await generateCompetencyQuestionQuery(fetchFn as unknown as typeof fetch, 'Question: ...').catch(
			(e) => e
		);
		expect(isSessionExpiredError(err)).toBe(true);
		expect(sessionStore.expired).toBe(true);
	});
});
