import { describe, it, expect } from 'vitest';
import { pollSessionExpired } from './session-heartbeat';

describe('pollSessionExpired (session-heartbeat STORY-003)', () => {
	const respond = (body: unknown, status = 200) =>
		(async () => ({ ok: status === 200, status, json: async () => body })) as unknown as typeof fetch;

	it('returns true only on a 200 with {"user": null}', async () => {
		expect(await pollSessionExpired(respond({ user: null }))).toBe(true);
	});

	it('returns false on a 200 with a present user', async () => {
		expect(await pollSessionExpired(respond({ user: { sub: 'x' } }))).toBe(false);
	});

	it('returns false on a non-200 status, whatever the body', async () => {
		expect(await pollSessionExpired(respond({ user: null }, 401))).toBe(false);
		expect(await pollSessionExpired(respond({ user: null }, 502))).toBe(false);
	});

	it('returns false on a rejected/thrown fetch (network error), never throwing', async () => {
		const down = (async () => {
			throw new TypeError('offline');
		}) as unknown as typeof fetch;
		await expect(pollSessionExpired(down)).resolves.toBe(false);
	});

	it('returns false when the body fails to parse as JSON', async () => {
		const malformed = (async () => ({
			ok: true,
			status: 200,
			json: async () => {
				throw new SyntaxError('Unexpected token');
			}
		})) as unknown as typeof fetch;
		expect(await pollSessionExpired(malformed)).toBe(false);
	});
});
