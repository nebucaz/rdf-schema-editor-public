import { describe, expect, it } from 'vitest';
import { isSessionExpiredError, SessionExpiredError } from './session-expiry';

describe('isSessionExpiredError', () => {
	it('is true for a SessionExpiredError instance', () => {
		expect(isSessionExpiredError(new SessionExpiredError())).toBe(true);
	});

	it('is false for a plain Error', () => {
		expect(isSessionExpiredError(new Error('Sign in required'))).toBe(false);
	});

	it('is false for a plain object', () => {
		expect(isSessionExpiredError({ message: 'Sign in required' })).toBe(false);
	});

	it('is false for undefined', () => {
		expect(isSessionExpiredError(undefined)).toBe(false);
	});
});

describe('SessionExpiredError', () => {
	it('has a fixed message and name', () => {
		const err = new SessionExpiredError();
		expect(err.message).toBe('Sign in required');
		expect(err.name).toBe('SessionExpiredError');
		expect(err).toBeInstanceOf(Error);
	});
});
