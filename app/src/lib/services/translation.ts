/** Browser-side client for `/api/translation/translate` (auto-translate-voc STORY-669). No GraphDB
 *  access here — this file only talks to the translation route. */
import { apiUrl } from '#lib/utils/urls.js';
import { sessionStore } from '#lib/stores/session-store.svelte.js';

export interface TranslationRequestItem {
	id: string;
	text: string;
}

export interface TranslationResultItem {
	id: string;
	text: string;
}

const ENDPOINT = apiUrl('/translation/translate');

/** Translates a batch of `{id, text}` items from sourceLang to targetLang in one request; an empty
 *  `items` array short-circuits without a network call. */
export async function translateTexts(
	fetchFn: typeof fetch,
	items: TranslationRequestItem[],
	sourceLang: string,
	targetLang: string
): Promise<TranslationResultItem[]> {
	if (items.length === 0) return [];

	let response: Response;
	try {
		response = await fetchFn(ENDPOINT, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ sourceLang, targetLang, items })
		});
	} catch {
		throw new Error('Network error — translation was not fetched.');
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
	const data = (await response.json()) as { items: TranslationResultItem[] };
	return data.items;
}
