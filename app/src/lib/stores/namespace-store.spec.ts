import { describe, it, expect, vi, afterEach } from 'vitest';
import { sparqlConnector } from '#lib/services/sparql-connector.js';
import { namespaceStore } from './namespace-store.svelte';
import type { FetchedNamespace } from '#lib/services/sparql-connector.js';

describe('namespaceStore', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('ensureLoaded retries after an earlier failure instead of staying rejected forever', async () => {
		vi.spyOn(sparqlConnector, 'fetchNamespaces').mockRejectedValueOnce(new Error('Sign in required'));
		await expect(namespaceStore.ensureLoaded()).rejects.toThrow('Sign in required');

		const namespace: FetchedNamespace = {
			baseIri: 'http://example.org/ns',
			prefix: 'ex',
			description: null,
			color: null,
			publisher: null,
			license: null,
			locked: false,
			defaultHidden: false,
			vocabulary: false
		} as FetchedNamespace;
		vi.spyOn(sparqlConnector, 'fetchNamespaces').mockResolvedValueOnce([namespace]);

		await namespaceStore.ensureLoaded();

		expect(namespaceStore.namespaces).toEqual([namespace]);
	});

	it('sorts namespaces alphabetically by prefix, regardless of fetch order', async () => {
		const makeNs = (prefix: string): FetchedNamespace =>
			({ baseIri: `http://example.org/${prefix}`, prefix } as FetchedNamespace);
		vi.spyOn(sparqlConnector, 'fetchNamespaces').mockResolvedValueOnce([
			makeNs('zeta'),
			makeNs('alpha'),
			makeNs('mu')
		]);

		await namespaceStore.refresh();

		expect(namespaceStore.namespaces.map((ns) => ns.prefix)).toEqual(['alpha', 'mu', 'zeta']);
	});
});
