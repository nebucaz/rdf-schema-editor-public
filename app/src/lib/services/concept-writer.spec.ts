import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { generateConceptDefinitions } from './concept-writer';
import { isSessionExpiredError } from './session-expiry';
import { sessionStore } from '#lib/stores/session-store.svelte.js';

beforeEach(() => sessionStore.reset());
afterEach(() => sessionStore.reset());

const res = (status: number, body: unknown) =>
	new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('generateConceptDefinitions (ai-writer STORY-007)', () => {
	it('posts through apiUrl and returns the alternatives', async () => {
		const fetchFn = vi.fn(async () => res(200, { alternatives: ['A def.', 'B def.', 'C def.'] }));
		const result = await generateConceptDefinitions(fetchFn as unknown as typeof fetch, 'Title: Bank', 'Make it shorter');
		expect(result).toEqual(['A def.', 'B def.', 'C def.']);
		const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
		expect(url).toBe('/api/conceptwriter/generate');
		expect(init.method).toBe('POST');
		expect(JSON.parse(String(init.body))).toEqual({ context: 'Title: Bank', instructions: 'Make it shorter' });
	});

	it('produces a generic network-error message on a thrown fetch error', async () => {
		const fetchFn = vi.fn(async () => {
			throw new TypeError('offline');
		});
		await expect(
			generateConceptDefinitions(fetchFn as unknown as typeof fetch, 'Title: Bank', '')
		).rejects.toThrow(/network/i);
	});

	it('surfaces the backend message field on a non-2xx response', async () => {
		const fetchFn = vi.fn(async () => res(502, { message: 'Concept writer provider error: boom' }));
		await expect(
			generateConceptDefinitions(fetchFn as unknown as typeof fetch, 'Title: Bank', '')
		).rejects.toThrow('Concept writer provider error: boom');
	});

	it('falls back to a status message when the error body is not JSON', async () => {
		const fetchFn = vi.fn(async () => new Response('<html>', { status: 500 }));
		await expect(
			generateConceptDefinitions(fetchFn as unknown as typeof fetch, 'Title: Bank', '')
		).rejects.toThrow(/500/);
	});

	it('rejects an empty context without calling fetchFn', async () => {
		const fetchFn = vi.fn();
		await expect(generateConceptDefinitions(fetchFn as unknown as typeof fetch, '', 'anything')).rejects.toThrow();
		expect(fetchFn).not.toHaveBeenCalled();
	});

	it('throws a SessionExpiredError on a 401 response', async () => {
		const fetchFn = vi.fn(async () => res(401, { message: 'Sign in required' }));
		const err = await generateConceptDefinitions(fetchFn as unknown as typeof fetch, 'Title: Bank', '').catch(
			(e) => e
		);
		expect(isSessionExpiredError(err)).toBe(true);
		expect(sessionStore.expired).toBe(true);
	});
});
