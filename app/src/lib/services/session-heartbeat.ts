import { apiUrl } from '#lib/utils/urls.js';

/**
 * Polls `GET /me` once and reports whether the session looks expired right now.
 *
 * `GET /me` always answers `200` — `{"user": null}` once the `Oglala` cookie is gone, never a
 * `401` — so this cannot reuse the 401-based `SessionExpiredError` detection path; it inspects the
 * body directly. The one invariant that matters: a network error, a non-200 status, or a body that
 * fails to parse must NEVER be read as expiry — only an explicit 200 with `user: null` counts.
 * Loosening this would turn a background poll into spurious auto-logouts on any transient blip, so
 * every failure path below resolves `false` rather than propagating.
 */
export async function pollSessionExpired(fetchFn: typeof fetch = fetch): Promise<boolean> {
	try {
		const response = await fetchFn(apiUrl('/me'));
		if (!response.ok) return false;
		const body = (await response.json()) as { user?: unknown };
		return body.user === null;
	} catch {
		return false;
	}
}
