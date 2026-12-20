import { SessionExpiredError } from '#lib/services/session-expiry.js';

/**
 * Reactive flag flipped by any API client module the moment it sees a `401`, so `+layout.svelte`
 * can swap to `SignInRequired` without a navigation or a `refreshAll()` round-trip. In-memory
 * reactive singleton, not persisted (mirrors `request-activity.svelte.ts`'s factory shape).
 */
function createSessionStore() {
	let expired = $state(false);

	return {
		get expired() {
			return expired;
		},
		/** Flips `expired` and returns a fresh error for the caller to `throw`. */
		markExpired(): SessionExpiredError {
			expired = true;
			return new SessionExpiredError();
		},
		clear() {
			expired = false;
		},
		/** Test hook: identical to `clear()`, named for parity with `requestActivity.reset()`. */
		reset() {
			expired = false;
		}
	};
}

export const sessionStore = createSessionStore();
