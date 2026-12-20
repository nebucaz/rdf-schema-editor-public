/** Browser-side client for `/api/conceptwriter/generate` (ai-writer STORY-007). No GraphDB access
 *  here — this file only talks to the concept-writer route. Mirrors `translation.ts`'s
 *  `translateTexts` shape and error handling exactly. */
import { apiUrl } from '#lib/utils/urls.js';
import { sessionStore } from '#lib/stores/session-store.svelte.js';

const ENDPOINT = apiUrl('/conceptwriter/generate');

/** Posts `{context, instructions}` and returns the three alternative definition strings. An empty
 *  `context` is rejected before any network call — there is nothing to ground the alternatives in. */
export async function generateConceptDefinitions(
	fetchFn: typeof fetch,
	context: string,
	instructions: string
): Promise<string[]> {
	if (context === '') throw new Error('A context is required to generate alternatives.');

	let response: Response;
	try {
		response = await fetchFn(ENDPOINT, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ context, instructions })
		});
	} catch {
		throw new Error('Network error — alternatives were not generated.');
	}
	if (!response.ok) {
		if (response.status === 401) throw sessionStore.markExpired();
		let message = '';
		try {
			const data = (await response.json()) as { message?: unknown };
			if (typeof data.message === 'string') message = data.message;
		} catch {
			/* not JSON — fall through to the status message */
		}
		throw new Error(message || `Request failed (${response.status})`);
	}
	const data = (await response.json()) as { alternatives: string[] };
	return data.alternatives;
}
