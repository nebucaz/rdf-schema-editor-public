import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import SignInRequired from './SignInRequired.svelte';

const ok = () => vi.fn(async () => ({ ok: true, status: 200, json: async () => ({}) }) as Response);

describe('SignInRequired', () => {
	it('says access needs a sign-in and offers no login button without dev login', () => {
		render(SignInRequired, { props: { devLoginEnabled: false, onSignedIn: vi.fn(), fetchFn: ok() } });
		expect(screen.getByRole('heading', { name: 'Sign in required' })).toBeTruthy();
		expect(screen.queryByRole('button', { name: 'Login with user role' })).toBeNull();
	});

	it('logs in through the backend and reports it when dev login is enabled', async () => {
		const fetchFn = ok();
		const onSignedIn = vi.fn();
		render(SignInRequired, { props: { devLoginEnabled: true, onSignedIn, fetchFn } });
		await fireEvent.click(screen.getByRole('button', { name: 'Login with user role' }));
		await waitFor(() => expect(onSignedIn).toHaveBeenCalledOnce());
		expect(fetchFn).toHaveBeenCalledWith('/api/auth/dev-login', expect.objectContaining({ method: 'POST' }));
	});

	it('shows an inline error and does not report a sign-in when login fails', async () => {
		const fetchFn = vi.fn(async () => ({ ok: false, status: 403, json: async () => ({ message: 'dev login disabled' }) }) as Response);
		const onSignedIn = vi.fn();
		render(SignInRequired, { props: { devLoginEnabled: true, onSignedIn, fetchFn } });
		await fireEvent.click(screen.getByRole('button', { name: 'Login with user role' }));
		expect((await screen.findByRole('alert')).textContent).toContain('dev login disabled');
		expect(onSignedIn).not.toHaveBeenCalled();
	});

	it('does not say "reload" in the non-dev-login fallback copy', () => {
		render(SignInRequired, { props: { devLoginEnabled: false, onSignedIn: vi.fn(), fetchFn: ok() } });
		expect(document.body.textContent).not.toMatch(/reload/i);
	});

	describe('reason prop', () => {
		it('shows no expiry notice by default, with dev login enabled', () => {
			render(SignInRequired, { props: { devLoginEnabled: true, onSignedIn: vi.fn(), fetchFn: ok() } });
			expect(screen.queryByRole('status')).toBeNull();
		});

		it('shows no expiry notice by default, with dev login disabled', () => {
			render(SignInRequired, { props: { devLoginEnabled: false, onSignedIn: vi.fn(), fetchFn: ok() } });
			expect(screen.queryByRole('status')).toBeNull();
		});

		it('shows no expiry notice when reason is explicitly "none"', () => {
			render(SignInRequired, { props: { devLoginEnabled: true, onSignedIn: vi.fn(), fetchFn: ok(), reason: 'none' } });
			expect(screen.queryByRole('status')).toBeNull();
		});

		it('shows a queryable expiry notice when reason is "expired", with dev login enabled', () => {
			render(SignInRequired, { props: { devLoginEnabled: true, onSignedIn: vi.fn(), fetchFn: ok(), reason: 'expired' } });
			const notice = screen.getByRole('status');
			expect(notice.textContent).toMatch(/session expired/i);
			expect(notice.className).not.toContain('login-error');
		});

		it('shows a queryable expiry notice when reason is "expired", with dev login disabled', () => {
			render(SignInRequired, { props: { devLoginEnabled: false, onSignedIn: vi.fn(), fetchFn: ok(), reason: 'expired' } });
			expect(screen.getByRole('status').textContent).toMatch(/session expired/i);
		});

		it('still shows the unrelated login-error alert on a failed login attempt, independent of reason', async () => {
			const fetchFn = vi.fn(async () => ({ ok: false, status: 403, json: async () => ({ message: 'dev login disabled' }) }) as Response);
			const onSignedIn = vi.fn();
			render(SignInRequired, { props: { devLoginEnabled: true, onSignedIn, fetchFn, reason: 'expired' } });
			await fireEvent.click(screen.getByRole('button', { name: 'Login with user role' }));
			expect((await screen.findByRole('alert')).textContent).toContain('dev login disabled');
			expect(screen.getByRole('status')).toBeTruthy();
		});
	});
});
