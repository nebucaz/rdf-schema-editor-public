import { flushSync } from 'svelte';
import { beforeEach, describe, expect, it } from 'vitest';
import { isSessionExpiredError } from '#lib/services/session-expiry.js';
import { sessionStore } from './session-store.svelte';

describe('sessionStore', () => {
	beforeEach(() => sessionStore.reset());

	it('starts with expired false', () => {
		expect(sessionStore.expired).toBe(false);
	});

	it('markExpired sets expired to true and returns a SessionExpiredError', () => {
		const err = sessionStore.markExpired();
		expect(sessionStore.expired).toBe(true);
		expect(isSessionExpiredError(err)).toBe(true);
	});

	it('clear sets expired back to false', () => {
		sessionStore.markExpired();
		sessionStore.clear();
		expect(sessionStore.expired).toBe(false);
	});

	it('reset sets expired back to false', () => {
		sessionStore.markExpired();
		sessionStore.reset();
		expect(sessionStore.expired).toBe(false);
	});

	it('a reader inside an $effect re-runs when expired toggles', () => {
		const seen: boolean[] = [];
		const dispose = $effect.root(() => {
			$effect(() => {
				seen.push(sessionStore.expired);
			});
		});
		flushSync();
		sessionStore.markExpired();
		flushSync();
		sessionStore.clear();
		flushSync();
		expect(seen).toEqual([false, true, false]);
		dispose();
	});

	it('does not re-run spuriously when nothing changes', () => {
		let runs = 0;
		const dispose = $effect.root(() => {
			$effect(() => {
				runs++;
				void sessionStore.expired;
			});
		});
		flushSync();
		expect(runs).toBe(1);
		// Reading expired again without a write must not trigger another run.
		void sessionStore.expired;
		flushSync();
		expect(runs).toBe(1);
		dispose();
	});
});
