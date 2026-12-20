/** Browser-side client for `/api/questionwriter/generate-questions` and
 *  `/api/questionwriter/generate-query` (competency-question-assistant STORY-007/009). No GraphDB
 *  access here — this file only talks to the question-writer routes. Mirrors `concept-writer.ts`'s
 *  shape and error handling exactly, for both operations. */
import { apiUrl } from '#lib/utils/urls.js';
import { sessionStore } from '#lib/stores/session-store.svelte.js';

const GENERATE_QUESTIONS_ENDPOINT = apiUrl('/questionwriter/generate-questions');
const GENERATE_QUERY_ENDPOINT = apiUrl('/questionwriter/generate-query');

async function errorMessageFor(response: Response): Promise<string> {
	if (response.status === 401) throw sessionStore.markExpired();
	let message = '';
	try {
		const data = (await response.json()) as { message?: unknown };
		if (typeof data.message === 'string') message = data.message;
	} catch {
		/* not JSON — fall through to the status message */
	}
	return message || `Request failed (${response.status})`;
}

/** Posts `{context, instructions}` and returns the three alternative question strings. An empty
 *  `context` is rejected before any network call — there is nothing to ground the alternatives in. */
export async function generateCompetencyQuestions(
	fetchFn: typeof fetch,
	context: string,
	instructions: string
): Promise<string[]> {
	if (context === '') throw new Error('A context is required to generate alternatives.');

	let response: Response;
	try {
		response = await fetchFn(GENERATE_QUESTIONS_ENDPOINT, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ context, instructions })
		});
	} catch {
		throw new Error('Network error — alternatives were not generated.');
	}
	if (!response.ok) throw new Error(await errorMessageFor(response));
	const data = (await response.json()) as { alternatives: string[] };
	return data.alternatives;
}

/** Posts `{context}` and returns the one drafted SPARQL query text. An empty `context` is rejected
 *  before any network call. */
export async function generateCompetencyQuestionQuery(fetchFn: typeof fetch, context: string): Promise<string> {
	if (context === '') throw new Error('A context is required to generate a query.');

	let response: Response;
	try {
		response = await fetchFn(GENERATE_QUERY_ENDPOINT, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ context })
		});
	} catch {
		throw new Error('Network error — the query was not generated.');
	}
	if (!response.ok) throw new Error(await errorMessageFor(response));
	const data = (await response.json()) as { query: string };
	return data.query;
}
