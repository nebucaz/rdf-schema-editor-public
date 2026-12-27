import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/svelte';
import { SKOS } from '#lib/utils/iri.js';
import { OWL, SH } from '#lib/services/turtle.js';

const PERSON_CLASS = 'urn:core#Person';
const CONCEPT_IRI = 'https://example.org/vocab-ns/vocab#BankFinance';
const PERSON_IRI = 'urn:core#Alice';
const CLASS_IRI = 'urn:core#Application';
const PROPERTY_IRI = 'urn:core#worksAt';
const SHAPE_IRI = 'urn:core#ApplicationShape';
const SCHEME_IRI = 'https://example.org/vocab-ns/vocab#Topics';
const COLLECTION_IRI = 'https://example.org/vocab-ns/vocab#CoreTerms';
const RDF_TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
const RDFS_LABEL = 'http://www.w3.org/2000/01/rdf-schema#label';

function headerOnly(iri: string, typeIri: string, label: string, extraOutgoing: unknown[] = []) {
	return {
		iri,
		outgoing: [
			{ predicateIri: RDF_TYPE, predicateLabel: 'type', object: typeIri, objectType: 'uri' },
			{ predicateIri: RDFS_LABEL, predicateLabel: 'label', object: label, objectType: 'literal' },
			...extraOutgoing
		],
		incoming: []
	};
}

const RDFS_DOMAIN = 'http://www.w3.org/2000/01/rdf-schema#domain';
const SH_TARGET_CLASS = 'http://www.w3.org/ns/shacl#targetClass';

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

describe('IdentityResourcePage — schema/vocabulary construct kinds (class-instances STORY-692)', () => {
	it('hides Edit/Delete for an owl:Class resource and links Edit straight to its canvas deep link (STORY-694)', async () => {
		mocks.connector.fetchResourcePage.mockResolvedValue(headerOnly(CLASS_IRI, OWL.Class, 'Application'));

		render(IdentityResourcePage, { props: { iri: CLASS_IRI, onNavigate: () => {} } });

		await screen.findByText('Application', { selector: 'h2' });
		expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
		expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
		expect(screen.queryByRole('link', { name: /vocabulary/i })).toBeNull();
		const link = screen.getByRole('link', { name: 'Edit' }) as HTMLAnchorElement;
		expect(link.href).toContain(`/?class=${encodeURIComponent(CLASS_IRI)}`);
	});

	it('hides Edit/Delete for an owl:ObjectProperty resource and links Edit to its owning class via rdfs:domain (STORY-694)', async () => {
		mocks.connector.fetchResourcePage.mockResolvedValue(
			headerOnly(PROPERTY_IRI, OWL.ObjectProperty, 'worksAt', [
				{ predicateIri: RDFS_DOMAIN, predicateLabel: 'domain', object: CLASS_IRI, objectType: 'uri' }
			])
		);

		render(IdentityResourcePage, { props: { iri: PROPERTY_IRI, onNavigate: () => {} } });

		await screen.findByText('worksAt', { selector: 'h2' });
		expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
		expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
		const link = screen.getByRole('link', { name: /edit on/i }) as HTMLAnchorElement;
		expect(link.href).toContain(`/?class=${encodeURIComponent(CLASS_IRI)}`);
		expect(link.textContent).toMatch(/application/i);
	});

	it('hides Edit/Delete for an owl:DatatypeProperty resource', async () => {
		mocks.connector.fetchResourcePage.mockResolvedValue(headerOnly(PROPERTY_IRI, OWL.DatatypeProperty, 'worksAt'));

		render(IdentityResourcePage, { props: { iri: PROPERTY_IRI, onNavigate: () => {} } });

		await screen.findByText('worksAt', { selector: 'h2' });
		expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
		expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
	});

	it('shows no Edit link for a property missing rdfs:domain (defensive, no crash) (STORY-694)', async () => {
		mocks.connector.fetchResourcePage.mockResolvedValue(headerOnly(PROPERTY_IRI, OWL.ObjectProperty, 'worksAt'));

		render(IdentityResourcePage, { props: { iri: PROPERTY_IRI, onNavigate: () => {} } });

		await screen.findByText('worksAt', { selector: 'h2' });
		expect(screen.queryByRole('link', { name: /edit/i })).toBeNull();
	});

	it('hides Edit/Delete for a sh:NodeShape resource and links Edit to its owning class via sh:targetClass (STORY-694)', async () => {
		mocks.connector.fetchResourcePage.mockResolvedValue(
			headerOnly(SHAPE_IRI, SH.NodeShape, 'Application Shape', [
				{ predicateIri: SH_TARGET_CLASS, predicateLabel: 'targetClass', object: CLASS_IRI, objectType: 'uri' }
			])
		);

		render(IdentityResourcePage, { props: { iri: SHAPE_IRI, onNavigate: () => {} } });

		await screen.findByText('Application Shape', { selector: 'h2' });
		expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
		expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
		const link = screen.getByRole('link', { name: /edit on/i }) as HTMLAnchorElement;
		expect(link.href).toContain(`/?class=${encodeURIComponent(CLASS_IRI)}`);
		expect(link.textContent).toMatch(/application/i);
	});

	it('shows no Edit link for a node shape missing sh:targetClass (defensive, no crash) (STORY-694)', async () => {
		mocks.connector.fetchResourcePage.mockResolvedValue(headerOnly(SHAPE_IRI, SH.NodeShape, 'Application Shape'));

		render(IdentityResourcePage, { props: { iri: SHAPE_IRI, onNavigate: () => {} } });

		await screen.findByText('Application Shape', { selector: 'h2' });
		expect(screen.queryByRole('link', { name: /edit/i })).toBeNull();
	});

	it('hides Edit/Delete and links to the Schemes tab for a skos:ConceptScheme resource', async () => {
		mocks.connector.fetchResourcePage.mockResolvedValue(headerOnly(SCHEME_IRI, SKOS.ConceptScheme, 'Topics'));

		render(IdentityResourcePage, { props: { iri: SCHEME_IRI, onNavigate: () => {} } });

		await screen.findByText('Topics', { selector: 'h2' });
		expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
		expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
		const link = screen.getByRole('link', { name: /vocabulary/i }) as HTMLAnchorElement;
		expect(link.href).toContain('/vocabulary?tab=schemes');
		expect(link.href).toContain(`scheme=${encodeURIComponent(SCHEME_IRI)}`);
	});

	it('hides Edit/Delete and links to the Collections tab for a skos:Collection resource', async () => {
		mocks.connector.fetchResourcePage.mockResolvedValue(headerOnly(COLLECTION_IRI, SKOS.Collection, 'Core Terms'));

		render(IdentityResourcePage, { props: { iri: COLLECTION_IRI, onNavigate: () => {} } });

		await screen.findByText('Core Terms', { selector: 'h2' });
		expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
		expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
		const link = screen.getByRole('link', { name: /vocabulary/i }) as HTMLAnchorElement;
		expect(link.href).toContain('/vocabulary?tab=collections');
		expect(link.href).toContain(`collection=${encodeURIComponent(COLLECTION_IRI)}`);
	});

	it.each([
		['owl:Class', OWL.Class],
		['owl:ObjectProperty', OWL.ObjectProperty],
		['owl:DatatypeProperty', OWL.DatatypeProperty],
		['sh:NodeShape', SH.NodeShape],
		['skos:ConceptScheme', SKOS.ConceptScheme],
		['skos:Collection', SKOS.Collection]
	])('renders a sensible, non-crashing type badge for a bare %s type IRI with no matching FetchedClass', async (_label, typeIri) => {
		mocks.connector.fetchResourcePage.mockResolvedValue(headerOnly('urn:core#Thing', typeIri, 'Thing'));

		render(IdentityResourcePage, { props: { iri: 'urn:core#Thing', onNavigate: () => {} } });

		await screen.findByText('Thing', { selector: 'h2' });
		const badge = document.querySelector('.type-badge');
		expect(badge).not.toBeNull();
		expect(badge?.textContent?.trim().length).toBeGreaterThan(0);
	});
});

describe('IdentityResourcePage — clickable rdf:type badges (class-instances STORY-696)', () => {
	it("clicking an individual's type badge calls onNavigate with the type IRI", async () => {
		mocks.connector.fetchResourcePage.mockResolvedValue(headerOnly(PERSON_IRI, PERSON_CLASS, 'Alice'));
		const onNavigate = vi.fn();

		render(IdentityResourcePage, { props: { iri: PERSON_IRI, onNavigate } });

		const badge = await screen.findByRole('button', { name: 'Person' });
		await fireEvent.click(badge);

		expect(onNavigate).toHaveBeenCalledWith({ iri: PERSON_CLASS, label: 'Person' });
	});

	it("clicking a construct's own type badge (e.g. a class row's owl:Class badge) calls onNavigate with that type IRI", async () => {
		mocks.connector.fetchResourcePage.mockResolvedValue(headerOnly(CLASS_IRI, OWL.Class, 'Application'));
		const onNavigate = vi.fn();

		render(IdentityResourcePage, { props: { iri: CLASS_IRI, onNavigate } });

		const badge = await screen.findByRole('button', { name: 'Class' });
		await fireEvent.click(badge);

		expect(onNavigate).toHaveBeenCalledWith({ iri: OWL.Class, label: 'Class' });
	});

	it('leaves the badge\'s visual appearance (class, color, label text) unchanged by becoming clickable', async () => {
		mocks.connector.fetchResourcePage.mockResolvedValue(headerOnly(PERSON_IRI, PERSON_CLASS, 'Alice'));

		render(IdentityResourcePage, { props: { iri: PERSON_IRI, onNavigate: () => {} } });

		const badge = await screen.findByRole('button', { name: 'Person' });
		expect(badge).toHaveClass('type-badge');
		expect(badge.textContent?.trim()).toBe('Person');
	});
});

describe('IdentityResourcePage — language chips on the Properties card (STORY-705)', () => {
	it('ungrouped single value: shows the text plus a language chip when lang is set', async () => {
		mocks.connector.fetchResourcePage.mockResolvedValue(
			headerOnly(PERSON_IRI, PERSON_CLASS, 'Alice', [
				{
					predicateIri: 'urn:core#comment',
					predicateLabel: 'comment',
					object: 'Hello',
					objectType: 'literal',
					lang: 'en'
				}
			])
		);

		render(IdentityResourcePage, { props: { iri: PERSON_IRI, onNavigate: () => {} } });

		await screen.findByText('Hello');
		expect(screen.getByText('EN')).toBeTruthy();
	});

	it('ungrouped single value with no lang: shows no language chip', async () => {
		mocks.connector.fetchResourcePage.mockResolvedValue(
			headerOnly(PERSON_IRI, PERSON_CLASS, 'Alice', [
				{ predicateIri: 'urn:core#comment', predicateLabel: 'comment', object: 'Hello', objectType: 'literal' }
			])
		);

		render(IdentityResourcePage, { props: { iri: PERSON_IRI, onNavigate: () => {} } });

		await screen.findByText('Hello');
		expect(screen.queryByText('EN')).toBeNull();
	});

	it('grouped chip-per-value path: each chip shows its own value and language tag', async () => {
		mocks.connector.fetchResourcePage.mockResolvedValue(
			headerOnly(PERSON_IRI, PERSON_CLASS, 'Alice', [
				{
					predicateIri: 'urn:core#comment',
					predicateLabel: 'comment',
					object: 'Hello',
					objectType: 'literal',
					lang: 'en',
					predicateDisplayAsChips: true
				},
				{
					predicateIri: 'urn:core#comment',
					predicateLabel: 'comment',
					object: 'Hallo',
					objectType: 'literal',
					lang: 'de',
					predicateDisplayAsChips: true
				}
			])
		);

		render(IdentityResourcePage, { props: { iri: PERSON_IRI, onNavigate: () => {} } });

		await screen.findByText('Hello');
		expect(screen.getByText('Hallo')).toBeTruthy();
		expect(screen.getByText('EN')).toBeTruthy();
		expect(screen.getByText('DE')).toBeTruthy();
	});

	it('groupOnOneLine-only predicate with mixed languages switches to pills instead of comma-joined text', async () => {
		mocks.connector.fetchResourcePage.mockResolvedValue(
			headerOnly(PERSON_IRI, PERSON_CLASS, 'Alice', [
				{
					predicateIri: 'urn:core#comment',
					predicateLabel: 'comment',
					object: 'Hello',
					objectType: 'literal',
					lang: 'en',
					predicateGroupOnOneLine: true
				},
				{
					predicateIri: 'urn:core#comment',
					predicateLabel: 'comment',
					object: 'Hallo',
					objectType: 'literal',
					lang: 'de',
					predicateGroupOnOneLine: true
				}
			])
		);

		render(IdentityResourcePage, { props: { iri: PERSON_IRI, onNavigate: () => {} } });

		await screen.findByText('Hello');
		expect(screen.queryByText('Hello, Hallo')).toBeNull();
		expect(screen.getByText('Hallo')).toBeTruthy();
		expect(screen.getByText('EN')).toBeTruthy();
		expect(screen.getByText('DE')).toBeTruthy();
	});

	it('groupOnOneLine-only predicate with no language tags keeps comma-joined text, unchanged', async () => {
		mocks.connector.fetchResourcePage.mockResolvedValue(
			headerOnly(PERSON_IRI, PERSON_CLASS, 'Alice', [
				{
					predicateIri: 'urn:core#tags',
					predicateLabel: 'tags',
					object: 'go',
					objectType: 'literal',
					predicateGroupOnOneLine: true
				},
				{
					predicateIri: 'urn:core#tags',
					predicateLabel: 'tags',
					object: 'postgresql',
					objectType: 'literal',
					predicateGroupOnOneLine: true
				}
			])
		);

		render(IdentityResourcePage, { props: { iri: PERSON_IRI, onNavigate: () => {} } });

		expect(await screen.findByText('go, postgresql')).toBeTruthy();
	});
});
