import { describe, it, expect } from 'vitest';
import { buildOntologyContext, MAX_CONTEXT_CHARS } from './assistant-context';
import type { FetchedSchema } from './sparql-connector';
import type { Concept, ConceptScheme } from './skos-concept';

const NS = 'http://example.org/ns';
const iri = (n: string) => `${NS}#${n}`;

function schema(over: Partial<FetchedSchema> = {}): FetchedSchema {
	return {
		classes: [
			{ iri: iri('Application'), label: 'Application', comment: 'A deployed app.', namespaceBaseIri: NS },
			{ iri: iri('WebApp'), label: 'Web App', comment: null, namespaceBaseIri: NS },
			{ iri: iri('Server'), label: 'Server', comment: null, namespaceBaseIri: NS }
		],
		datatypeProperties: [
			{
				iri: iri('appName'),
				label: 'Name',
				domain: iri('Application'),
				range: 'http://www.w3.org/2001/XMLSchema#string',
				namespaceBaseIri: NS,
				required: true,
				repeatable: false
			}
		],
		objectProperties: [
			{
				iri: iri('hostedOn'),
				label: 'hosted on',
				domain: iri('WebApp'),
				range: iri('Server'),
				namespaceBaseIri: NS,
				required: false,
				repeatable: true,
				relationKind: 'specific'
			}
		],
		subClassOf: [{ sub: iri('WebApp'), super: iri('Application'), namespaceBaseIri: NS }],
		individuals: [],
		individualClassRelations: [],
		individualIndividualRelations: [],
		shapes: [{ iri: iri('ApplicationShape'), targetClassIri: iri('Application'), paths: [iri('appName')], namespaceBaseIri: NS }],
		...over
	};
}

describe('buildOntologyContext — schema section (graph-assistant STORY-006)', () => {
	it('lists classes with label/comment, parent class, attributes and relations with domain/range/cardinality', () => {
		const { text } = buildOntologyContext(schema(), [], []);
		expect(text).toContain('Application');
		expect(text).toContain('A deployed app.');
		expect(text).toContain('Web App');
		// WebApp is a subclass of Application
		expect(text).toMatch(/WebApp|Web App/);
		expect(text).toContain('Application');
		// attribute appName: domain Application, range xsd:string, required
		expect(text).toContain('Name');
		expect(text).toContain('string');
		expect(text).toContain('required');
		// relation hostedOn: domain WebApp, range Server
		expect(text).toContain('hosted on');
		expect(text).toContain('Server');
		// shape requirement
		expect(text).toContain('appName');
	});

	it('groups classes by namespaceBaseIri', () => {
		const other = 'http://example.org/other';
		const s = schema({
			classes: [
				{ iri: iri('Application'), label: 'Application', comment: null, namespaceBaseIri: NS },
				{ iri: `${other}#Thing`, label: 'Thing', comment: null, namespaceBaseIri: other }
			],
			datatypeProperties: [],
			objectProperties: [],
			subClassOf: [],
			shapes: []
		});
		const { text } = buildOntologyContext(s, [], []);
		expect(text).toContain(NS);
		expect(text).toContain(other);
	});
});

const schemeIri = `${NS}/vocab#Core`;
const conceptIri = (n: string) => `${NS}/vocab#${n}`;

function emptyConceptDraft(): Omit<Concept, 'iri' | 'created' | 'modified' | 'deprecatedOn'> {
	return {
		prefLabels: [],
		altLabels: [],
		hiddenLabels: [],
		definitions: [],
		scopeNotes: [],
		disambiguation: '',
		schemeIri: '',
		topConcept: false,
		status: 'active',
		source: '',
		authority: '',
		replacedBy: '',
		deprecationReason: ''
	};
}

function concept(over: Partial<Concept> & { iri: string }): Concept {
	return { ...emptyConceptDraft(), created: '', modified: '', deprecatedOn: '', ...over };
}

function scheme(over: Partial<ConceptScheme> & { iri: string }): ConceptScheme {
	return { name: [], description: [], scope: { purpose: '', decisionsSupported: '', outOfScope: '', stakeholders: '' }, ...over };
}

describe('buildOntologyContext — vocabulary section (graph-assistant STORY-006)', () => {
	it('lists schemes and, nested under each, its concepts with label, definition and broader', () => {
		const schemes: ConceptScheme[] = [scheme({ iri: schemeIri, name: [{ text: 'Core Vocabulary', lang: 'en' }] })];
		const bank = concept({
			iri: conceptIri('FinanceBank'),
			schemeIri,
			prefLabels: [{ text: 'Bank', lang: 'en' }],
			disambiguation: 'finance',
			definitions: [{ text: 'A financial institution.', lang: 'en' }]
		});
		const institution = concept({
			iri: conceptIri('Institution'),
			schemeIri,
			prefLabels: [{ text: 'Institution', lang: 'en' }]
		});
		const withBroader = { ...bank, broader: [institution.iri] };
		const { text } = buildOntologyContext(schema({ classes: [], datatypeProperties: [], objectProperties: [], subClassOf: [], shapes: [] }), schemes, [
			withBroader,
			institution
		]);
		expect(text).toContain('Core Vocabulary');
		expect(text).toContain('Bank (finance)');
		expect(text).toContain('A financial institution.');
		expect(text).toContain('Institution');
	});
});

describe('buildOntologyContext — no instance data (graph-assistant STORY-006)', () => {
	it('never includes individuals, untypedIndividuals or their relations even when present on the input', () => {
		const s = schema({
			individuals: [
				{ iri: iri('Secret1'), label: 'Secret Individual One', classIri: iri('Application'), namespaceBaseIri: NS, syncSource: null, syncStatus: null }
			],
			untypedIndividuals: [{ iri: iri('Secret2'), label: 'Secret Untyped Two', namespaceBaseIri: NS }],
			individualClassRelations: [
				{ individualIri: iri('Secret1'), predicateIri: iri('relatesTo'), name: 'relates to', classIri: iri('Server'), namespaceBaseIri: NS }
			],
			individualIndividualRelations: [
				{ individualIri: iri('Secret1'), predicateIri: iri('knows'), name: 'knows', targetIndividualIri: iri('Secret2'), namespaceBaseIri: NS }
			]
		});
		const { text } = buildOntologyContext(s, [], []);
		expect(text).not.toContain('Secret1');
		expect(text).not.toContain('Secret2');
		expect(text).not.toContain('Secret Individual One');
		expect(text).not.toContain('Secret Untyped Two');
	});
});

describe('buildOntologyContext — truncation (graph-assistant STORY-006)', () => {
	it('caps the output at MAX_CONTEXT_CHARS, truncates whole classes from the end and notes what was cut', () => {
		const manyClasses: FetchedSchema['classes'] = [];
		for (let i = 0; i < 3000; i++) {
			manyClasses.push({
				iri: iri(`Class${i}`),
				label: `Class number ${i}`,
				comment: 'A fairly long comment describing this class in some detail for bulk padding purposes.',
				namespaceBaseIri: NS
			});
		}
		const s = schema({ classes: manyClasses, datatypeProperties: [], objectProperties: [], subClassOf: [], shapes: [] });
		const { text, truncated } = buildOntologyContext(s, [], []);
		expect(truncated).toBe(true);
		expect(text.length).toBeLessThanOrEqual(MAX_CONTEXT_CHARS);
		expect(text).toContain('Class number 0');
		expect(text).toMatch(/more classes.*omitted to fit the context budget/);
		// never cut mid-entry: the last non-empty line is the trailing notice itself
		const lastLine = text.trim().split('\n').pop()!;
		expect(lastLine).toMatch(/omitted to fit the context budget\)$/);
	});

	it('does not truncate a small schema/vocabulary', () => {
		const { text, truncated } = buildOntologyContext(schema(), [], []);
		expect(truncated).toBe(false);
		expect(text).not.toContain('omitted to fit the context budget');
	});
});

describe('buildOntologyContext — empty inputs (graph-assistant STORY-006)', () => {
	it('produces short, valid, non-empty text for an empty schema and no vocabulary namespace', () => {
		const empty: FetchedSchema = {
			classes: [],
			datatypeProperties: [],
			objectProperties: [],
			subClassOf: [],
			individuals: [],
			individualClassRelations: [],
			individualIndividualRelations: []
		};
		const { text, truncated } = buildOntologyContext(empty, [], []);
		expect(text.length).toBeGreaterThan(0);
		expect(text).toContain('No classes are defined yet.');
		expect(text).not.toContain('## Vocabulary');
		expect(truncated).toBe(false);
	});
});
