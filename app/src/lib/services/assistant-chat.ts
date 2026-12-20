/** Browser-side client for `/api/assistant/chat` (graph-assistant STORY-005). No GraphDB access
 *  here — this file only talks to the assistant chat route. */
import { apiUrl } from '#lib/utils/urls.js';
import { sessionStore } from '#lib/stores/session-store.svelte.js';

export interface AssistantMessage {
	role: 'user' | 'assistant';
	content: string;
}

const ENDPOINT = apiUrl('/assistant/chat');

/** Sends the grounding context and full (capped) conversation so far, and returns the assistant's
 *  next reply. */
export async function askAssistant(
	fetchFn: typeof fetch,
	context: string,
	messages: AssistantMessage[]
): Promise<AssistantMessage> {
	let response: Response;
	try {
		response = await fetchFn(ENDPOINT, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ context, messages })
		});
	} catch {
		throw new Error('Network error — the assistant was not reached.');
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
	const data = (await response.json()) as { message: AssistantMessage };
	return data.message;
}
