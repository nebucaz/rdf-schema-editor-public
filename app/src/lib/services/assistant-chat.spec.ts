import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { askAssistant } from './assistant-chat';
import { isSessionExpiredError } from './session-expiry';
import { sessionStore } from '#lib/stores/session-store.svelte.js';

beforeEach(() => sessionStore.reset());
afterEach(() => sessionStore.reset());

const res = (status: number, body: unknown) =>
	new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('askAssistant (graph-assistant STORY-005)', () => {
	it('posts through apiUrl and returns the assistant reply', async () => {
		const fetchFn = vi.fn(async () => res(200, { message: { role: 'assistant', content: 'Hello back' } }));
		const result = await askAssistant(fetchFn as unknown as typeof fetch, 'some context', [
			{ role: 'user', content: 'Hi' }
		]);
		expect(result).toEqual({ role: 'assistant', content: 'Hello back' });
		const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
		expect(url).toBe('/api/assistant/chat');
		expect(init.method).toBe('POST');
		expect((init.headers as Record<string, string>)['content-type']).toBe('application/json');
		expect(JSON.parse(String(init.body))).toEqual({
			context: 'some context',
			messages: [{ role: 'user', content: 'Hi' }]
		});
	});

	it('surfaces a network failure as a clear error', async () => {
		const fetchFn = vi.fn(async () => {
			throw new TypeError('offline');
		});
		await expect(
			askAssistant(fetchFn as unknown as typeof fetch, 'ctx', [{ role: 'user', content: 'Hi' }])
		).rejects.toThrow('Network error — the assistant was not reached.');
	});

	it('surfaces the backend message field on a non-2xx response', async () => {
		const fetchFn = vi.fn(async () => res(502, { message: 'Assistant provider error: boom' }));
		await expect(
			askAssistant(fetchFn as unknown as typeof fetch, 'ctx', [{ role: 'user', content: 'Hi' }])
		).rejects.toThrow('Assistant provider error: boom');
	});

	it('falls back to a status message when the error body is not JSON', async () => {
		const fetchFn = vi.fn(async () => new Response('<html>', { status: 500 }));
		await expect(
			askAssistant(fetchFn as unknown as typeof fetch, 'ctx', [{ role: 'user', content: 'Hi' }])
		).rejects.toThrow(/500/);
	});

	it('throws a SessionExpiredError on a 401 response', async () => {
		const fetchFn = vi.fn(async () => res(401, { message: 'Sign in required' }));
		const err = await askAssistant(fetchFn as unknown as typeof fetch, 'ctx', [
			{ role: 'user', content: 'Hi' }
		]).catch((e) => e);
		expect(isSessionExpiredError(err)).toBe(true);
		expect(sessionStore.expired).toBe(true);
	});
});
