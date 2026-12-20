import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { translateTexts } from './translation';
import { isSessionExpiredError } from './session-expiry';
import { sessionStore } from '#lib/stores/session-store.svelte.js';

beforeEach(() => sessionStore.reset());
afterEach(() => sessionStore.reset());

const res = (status: number, body: unknown) =>
	new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('translateTexts (STORY-669)', () => {
	it('posts through apiUrl and returns the translated items', async () => {
		const fetchFn = vi.fn(async () => res(200, { items: [{ id: 'prefLabel', text: 'Hallo' }] }));
		const result = await translateTexts(
			fetchFn as unknown as typeof fetch,
			[{ id: 'prefLabel', text: 'Hello' }],
			'en',
			'de'
		);
		expect(result).toEqual([{ id: 'prefLabel', text: 'Hallo' }]);
		const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
		expect(url).toBe('/api/translation/translate');
		expect(init.method).toBe('POST');
		expect(JSON.parse(String(init.body))).toEqual({
			sourceLang: 'en',
			targetLang: 'de',
			items: [{ id: 'prefLabel', text: 'Hello' }]
		});
	});

	it('surfaces the backend message field on a non-2xx response', async () => {
		const fetchFn = vi.fn(async () => res(502, { message: 'Translation provider error: boom' }));
		await expect(
			translateTexts(fetchFn as unknown as typeof fetch, [{ id: 'a', text: 'x' }], 'en', 'de')
		).rejects.toThrow('Translation provider error: boom');
	});

	it('falls back to a status message when the error body is not JSON', async () => {
		const fetchFn = vi.fn(async () => new Response('<html>', { status: 500 }));
		await expect(
			translateTexts(fetchFn as unknown as typeof fetch, [{ id: 'a', text: 'x' }], 'en', 'de')
		).rejects.toThrow(/500/);
	});

	it('short-circuits without a network call for an empty items array', async () => {
		const fetchFn = vi.fn();
		const result = await translateTexts(fetchFn as unknown as typeof fetch, [], 'en', 'de');
		expect(result).toEqual([]);
		expect(fetchFn).not.toHaveBeenCalled();
	});

	it('throws a SessionExpiredError on a 401 response', async () => {
		const fetchFn = vi.fn(async () => res(401, { message: 'Sign in required' }));
		const err = await translateTexts(fetchFn as unknown as typeof fetch, [{ id: 'a', text: 'x' }], 'en', 'de').catch(
			(e) => e
		);
		expect(isSessionExpiredError(err)).toBe(true);
		expect(sessionStore.expired).toBe(true);
	});
});
