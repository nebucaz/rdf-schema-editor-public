/**
 * Thrown by a client module's existing `response.ok`/`failure()` check when the backend returns a
 * `401` — a distinct type so a session-expiry failure is never confused with the generic,
 * message-based `Error` built from the backend's `{message}` body (mirrors `SchemaValidationError`
 * in `./validation.ts`).
 */
export class SessionExpiredError extends Error {
	constructor() {
		super('Sign in required');
		this.name = 'SessionExpiredError';
	}
}

export function isSessionExpiredError(err: unknown): err is SessionExpiredError {
	return err instanceof SessionExpiredError;
}
