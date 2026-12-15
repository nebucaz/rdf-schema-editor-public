import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/svelte';
import { SKOS } from '#lib/utils/iri.js';

const PERSON_CLASS = 'urn:core#Person';
const CONCEPT_IRI = 'https://example.org/vocab-ns/vocab#BankFinance';
const PERSON_IRI = 'urn:core#Alice';

const mocks = vi.hoisted(() => ({
	connector: {
		fetchResourcePage: vi.fn(),
		buildResourcePageQuery: vi.fn(() => 'SELECT * WHERE { ?s ?p ?o }'),
		deleteIdentity: vi.fn(),
		deleteAssertion: vi.fn()
	}
}));

vi.mock('#lib/services/sparql-connector.js', () => ({ sparqlConnector: mocks.connector }));

import IdentityResourcePage from './IdentityResourcePage.svelte';

beforeEach(() => {
	vi.clearAllMocks();
});

describe('IdentityResourcePage — concept detail view (move-concept STORY-651)', () => {
	it('hides Edit/Delete and shows a Vocabulary link for a skos:Concept resource', async () => {
		mocks.connector.fetchResourcePage.mockResolvedValue({
			iri: CONCEPT_IRI,
			outgoing: [
				{
					predicateIri: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type',
					predicateLabel: 'type',
					object: SKOS.Concept,
					objectType: 'uri'
				},
				{
					predicateIri: SKOS.prefLabel,
					predicateLabel: 'prefLabel',
					object: 'Bank (finance)',
					objectType: 'literal'
				}
			],
			incoming: []
		});

		render(IdentityResourcePage, { props: { iri: CONCEPT_IRI, onNavigate: () => {} } });

		await screen.findByText('Bank (finance)');
		expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
		expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
		const link = screen.getByRole('link', { name: /vocabulary/i }) as HTMLAnchorElement;
		expect(link.href).toContain('/vocabulary');
		expect(link.href).toContain(encodeURIComponent(CONCEPT_IRI));
	});

	it('still shows Edit/Delete for a non-concept resource', async () => {
		mocks.connector.fetchResourcePage.mockResolvedValue({
			iri: PERSON_IRI,
			outgoing: [
				{
					predicateIri: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type',
					predicateLabel: 'type',
					object: PERSON_CLASS,
					objectType: 'uri'
				},
				{
					predicateIri: 'http://www.w3.org/2000/01/rdf-schema#label',
					predicateLabel: 'label',
					object: 'Alice',
					objectType: 'literal'
				}
			],
			incoming: []
		});

		render(IdentityResourcePage, { props: { iri: PERSON_IRI, onNavigate: () => {} } });

		await waitFor(() => expect(screen.getByRole('button', { name: 'Edit' })).toBeTruthy());
		expect(screen.getByRole('button', { name: 'Delete' })).toBeTruthy();
		expect(screen.queryByRole('link', { name: /vocabulary/i })).toBeNull();
	});
});
