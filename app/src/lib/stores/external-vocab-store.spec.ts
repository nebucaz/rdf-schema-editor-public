import { describe, it, expect, vi, afterEach } from 'vitest';
import { sparqlConnector } from '#lib/services/sparql-connector.js';
import { externalVocabStore } from './external-vocab-store.svelte';
import type { FetchedExternalVocabulary } from '#lib/services/sparql-connector.js';

describe('externalVocabStore', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('ensureLoaded retries after an earlier failure instead of staying rejected forever', async () => {
		vi.spyOn(sparqlConnector, 'fetchExternalVocabularies').mockRejectedValueOnce(
			new Error('Sign in required')
		);
		await expect(externalVocabStore.ensureLoaded()).rejects.toThrow('Sign in required');

		const vocabulary: FetchedExternalVocabulary = { prefix: 'ex', baseIri: 'http://example.org/', builtIn: false };
		vi.spyOn(sparqlConnector, 'fetchExternalVocabularies').mockResolvedValueOnce([vocabulary]);

		await externalVocabStore.ensureLoaded();

		expect(externalVocabStore.vocabularies).toEqual([vocabulary]);
	});
});
