import { describe, expect, it } from 'vitest';
import {
	buildPropertyRows,
	classifyConstructKind,
	deriveResourceHeader,
	displayLabel,
	formatLiteralValue,
	labelOrPrettify,
	prettifyLocalName,
	resolveOwningClassIri,
	splitOutgoingTriples
} from './resource-page-format';
import type { ResourcePageTriple } from '#lib/services/sparql-connector.js';
import { OWL, RDFS, SH } from '#lib/services/turtle.js';
import { SKOS } from '#lib/utils/iri.js';

const RDF_TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
const RDFS_LABEL = 'http://www.w3.org/2000/01/rdf-schema#label';

describe('prettifyLocalName', () => {
	it('splits camelCase and separators into space-separated words, capitalizing only the first', () => {
		expect(prettifyLocalName('http://ex.org#employmentStartDate')).toBe('Employment Start Date');
		expect(prettifyLocalName('http://ex.org#employment-start-date')).toBe('Employment start date');
		expect(prettifyLocalName('http://ex.org#employment_start_date')).toBe('Employment start date');
	});

	it('falls back to the bare local name when there is nothing to split', () => {
		expect(prettifyLocalName('http://ex.org#Person')).toBe('Person');
	});
});

describe('labelOrPrettify', () => {
	it('prefers a provided non-blank label', () => {
		expect(labelOrPrettify('Alice', 'http://ex.org#alice')).toBe('Alice');
	});

	it('falls back to a prettified local name for undefined/null/blank labels', () => {
		expect(labelOrPrettify(undefined, 'http://ex.org#alice')).toBe('Alice');
		expect(labelOrPrettify(null, 'http://ex.org#alice')).toBe('Alice');
		expect(labelOrPrettify('   ', 'http://ex.org#alice')).toBe('Alice');
	});
});

describe('displayLabel', () => {
	it('leaves an already human-formatted label unchanged', () => {
		expect(displayLabel('John Smith')).toBe('John Smith');
		expect(displayLabel('Full Name')).toBe('Full Name');
	});

	it('prettifies a raw local-name fallback (e.g. from extractLocalName)', () => {
		expect(displayLabel('employmentStartDate')).toBe('Employment Start Date');
	});
});

describe('formatLiteralValue', () => {
	it('passes untyped/non-date values through unchanged', () => {
		expect(formatLiteralValue('hello')).toBe('hello');
		expect(formatLiteralValue('42', 'http://www.w3.org/2001/XMLSchema#integer')).toBe('42');
	});

	it('formats a valid xsd:date/xsd:dateTime value as a locale string', () => {
		const formatted = formatLiteralValue('2024-01-15', 'http://www.w3.org/2001/XMLSchema#date');
		expect(formatted).toBe(new Date(Date.parse('2024-01-15')).toLocaleString());
	});

	it('leaves an unparsable date-typed value as-is', () => {
		expect(formatLiteralValue('not-a-date', 'http://www.w3.org/2001/XMLSchema#date')).toBe('not-a-date');
	});
});

function triple(overrides: Partial<ResourcePageTriple>): ResourcePageTriple {
	return {
		predicateIri: 'http://ex.org#prop',
		predicateLabel: 'prop',
		object: 'value',
		objectType: 'literal',
		...overrides
	};
}

describe('deriveResourceHeader', () => {
	it('pulls the label and every rdf:type from the outgoing triples', () => {
		const outgoing = [
			triple({ predicateIri: RDFS_LABEL, object: 'Alice', objectType: 'literal' }),
			triple({ predicateIri: RDF_TYPE, object: 'http://ex.org#Person', objectType: 'uri' }),
			triple({ predicateIri: RDF_TYPE, object: 'http://ex.org#Employee', objectType: 'uri' }),
			triple({ predicateIri: 'http://ex.org#age', object: '30', objectType: 'literal' })
		];
		expect(deriveResourceHeader('http://ex.org#alice', outgoing)).toEqual({
			label: 'Alice',
			typeIris: ['http://ex.org#Person', 'http://ex.org#Employee']
		});
	});

	it('falls back to a prettified IRI and an empty type list when neither is present', () => {
		expect(deriveResourceHeader('http://ex.org#alice', [])).toEqual({ label: 'Alice', typeIris: [] });
	});
});

describe('splitOutgoingTriples', () => {
	it('splits into literal vs URI, excluding rdf:type and rdfs:label', () => {
		const outgoing = [
			triple({ predicateIri: RDFS_LABEL, object: 'Alice', objectType: 'literal' }),
			triple({ predicateIri: RDF_TYPE, object: 'http://ex.org#Person', objectType: 'uri' }),
			triple({ predicateIri: 'http://ex.org#age', object: '30', objectType: 'literal' }),
			triple({ predicateIri: 'http://ex.org#worksAt', object: 'http://ex.org#acme', objectType: 'uri' })
		];
		expect(splitOutgoingTriples(outgoing)).toEqual({
			literalTriples: [triple({ predicateIri: 'http://ex.org#age', object: '30', objectType: 'literal' })],
			uriTriples: [
				triple({ predicateIri: 'http://ex.org#worksAt', object: 'http://ex.org#acme', objectType: 'uri' })
			]
		});
	});

	it('returns two empty arrays for an empty input', () => {
		expect(splitOutgoingTriples([])).toEqual({ literalTriples: [], uriTriples: [] });
	});
});

describe('buildPropertyRows', () => {
	it('keeps one row per triple when neither marker is set, even for a repeated predicate', () => {
		const triples = [
			triple({ predicateIri: 'http://ex.org#tags', object: 'go' }),
			triple({ predicateIri: 'http://ex.org#tags', object: 'postgresql' })
		];
		expect(buildPropertyRows(triples)).toEqual([
			{ predicateIri: 'http://ex.org#tags', predicateLabel: 'prop', values: [{ text: 'go' }], displayAsChips: false },
			{
				predicateIri: 'http://ex.org#tags',
				predicateLabel: 'prop',
				values: [{ text: 'postgresql' }],
				displayAsChips: false
			}
		]);
	});

	it('merges a groupOnOneLine-marked predicate into one row', () => {
		const triples = [
			triple({ predicateIri: 'http://ex.org#tags', object: 'go', predicateGroupOnOneLine: true }),
			triple({ predicateIri: 'http://ex.org#tags', object: 'postgresql', predicateGroupOnOneLine: true })
		];
		expect(buildPropertyRows(triples)).toEqual([
			{
				predicateIri: 'http://ex.org#tags',
				predicateLabel: 'prop',
				values: [{ text: 'go' }, { text: 'postgresql' }],
				displayAsChips: false
			}
		]);
	});

	it('merges a displayAsChips-marked predicate into one row and sets displayAsChips', () => {
		const triples = [
			triple({ predicateIri: 'http://ex.org#tags', object: 'go', predicateDisplayAsChips: true }),
			triple({ predicateIri: 'http://ex.org#tags', object: 'postgresql', predicateDisplayAsChips: true })
		];
		expect(buildPropertyRows(triples)).toEqual([
			{
				predicateIri: 'http://ex.org#tags',
				predicateLabel: 'prop',
				values: [{ text: 'go' }, { text: 'postgresql' }],
				displayAsChips: true
			}
		]);
	});

	it('does not merge unrelated predicates into each other', () => {
		const triples = [
			triple({ predicateIri: 'http://ex.org#tags', object: 'go', predicateGroupOnOneLine: true }),
			triple({ predicateIri: 'http://ex.org#owner', object: 'alice' })
		];
		expect(buildPropertyRows(triples)).toEqual([
			{ predicateIri: 'http://ex.org#tags', predicateLabel: 'prop', values: [{ text: 'go' }], displayAsChips: false },
			{ predicateIri: 'http://ex.org#owner', predicateLabel: 'prop', values: [{ text: 'alice' }], displayAsChips: false }
		]);
	});

	it('carries an ungrouped triple\'s lang through to its single value (STORY-704)', () => {
		const triples = [triple({ predicateIri: 'http://ex.org#comment', object: 'Hello', lang: 'en' })];
		expect(buildPropertyRows(triples)).toEqual([
			{
				predicateIri: 'http://ex.org#comment',
				predicateLabel: 'prop',
				values: [{ text: 'Hello', lang: 'en' }],
				displayAsChips: false
			}
		]);
	});

	it('carries each value\'s lang through a displayAsChips-marked grouped row (STORY-704)', () => {
		const triples = [
			triple({ predicateIri: 'http://ex.org#comment', object: 'Hello', lang: 'en', predicateDisplayAsChips: true }),
			triple({ predicateIri: 'http://ex.org#comment', object: 'Hallo', lang: 'de', predicateDisplayAsChips: true })
		];
		expect(buildPropertyRows(triples)).toEqual([
			{
				predicateIri: 'http://ex.org#comment',
				predicateLabel: 'prop',
				values: [
					{ text: 'Hello', lang: 'en' },
					{ text: 'Hallo', lang: 'de' }
				],
				displayAsChips: true
			}
		]);
	});

	it('forces displayAsChips true for a groupOnOneLine-only row once any value carries a lang tag (STORY-704)', () => {
		const triples = [
			triple({ predicateIri: 'http://ex.org#comment', object: 'Hello', lang: 'en', predicateGroupOnOneLine: true }),
			triple({ predicateIri: 'http://ex.org#comment', object: 'Hallo', lang: 'de', predicateGroupOnOneLine: true })
		];
		expect(buildPropertyRows(triples)).toEqual([
			{
				predicateIri: 'http://ex.org#comment',
				predicateLabel: 'prop',
				values: [
					{ text: 'Hello', lang: 'en' },
					{ text: 'Hallo', lang: 'de' }
				],
				displayAsChips: true
			}
		]);
	});

	it('keeps displayAsChips false for a groupOnOneLine-only row when no value carries a lang tag (STORY-704)', () => {
		const triples = [
			triple({ predicateIri: 'http://ex.org#tags', object: 'go', predicateGroupOnOneLine: true }),
			triple({ predicateIri: 'http://ex.org#tags', object: 'postgresql', predicateGroupOnOneLine: true })
		];
		expect(buildPropertyRows(triples)[0].displayAsChips).toBe(false);
	});

	it('forces displayAsChips true for a groupOnOneLine-only row with a mix of tagged and untagged values (STORY-704)', () => {
		const triples = [
			triple({ predicateIri: 'http://ex.org#comment', object: 'Hello', lang: 'en', predicateGroupOnOneLine: true }),
			triple({ predicateIri: 'http://ex.org#comment', object: 'plain', predicateGroupOnOneLine: true })
		];
		const rows = buildPropertyRows(triples);
		expect(rows).toHaveLength(1);
		expect(rows[0].displayAsChips).toBe(true);
		expect(rows[0].values).toEqual([
			{ text: 'Hello', lang: 'en' },
			{ text: 'plain' }
		]);
	});
});

describe('classifyConstructKind (class-instances STORY-692)', () => {
	it('classifies a plain individual (no matching construct type) as "individual"', () => {
		expect(classifyConstructKind({ typeIris: ['http://ex.org#Person'] })).toBe('individual');
	});

	it('classifies an untyped header (no rdf:type at all) as "individual"', () => {
		expect(classifyConstructKind({ typeIris: [] })).toBe('individual');
	});

	it('classifies a skos:Concept as "concept" (move-concept STORY-651 precedent)', () => {
		expect(classifyConstructKind({ typeIris: [SKOS.Concept] })).toBe('concept');
	});

	it('classifies an owl:Class as "class"', () => {
		expect(classifyConstructKind({ typeIris: [OWL.Class] })).toBe('class');
	});

	it('classifies an owl:ObjectProperty as "property"', () => {
		expect(classifyConstructKind({ typeIris: [OWL.ObjectProperty] })).toBe('property');
	});

	it('classifies an owl:DatatypeProperty as "property"', () => {
		expect(classifyConstructKind({ typeIris: [OWL.DatatypeProperty] })).toBe('property');
	});

	it('classifies a sh:NodeShape as "shape"', () => {
		expect(classifyConstructKind({ typeIris: [SH.NodeShape] })).toBe('shape');
	});

	it('classifies a skos:ConceptScheme as "conceptScheme"', () => {
		expect(classifyConstructKind({ typeIris: [SKOS.ConceptScheme] })).toBe('conceptScheme');
	});

	it('classifies a skos:Collection as "collection"', () => {
		expect(classifyConstructKind({ typeIris: [SKOS.Collection] })).toBe('collection');
	});

	it('classifies a skos:OrderedCollection as "collection" too', () => {
		expect(classifyConstructKind({ typeIris: [SKOS.OrderedCollection] })).toBe('collection');
	});

	it('picks the most specific construct kind when several types are present, concept taking priority', () => {
		expect(classifyConstructKind({ typeIris: [OWL.Class, SKOS.Concept] })).toBe('concept');
	});
});

describe('resolveOwningClassIri (class-instances STORY-694)', () => {
	const APP_CLASS = 'http://ex.org#Application';

	it("resolves a property's owning class from its rdfs:domain triple", () => {
		const outgoing = [triple({ predicateIri: RDFS.domain, object: APP_CLASS, objectType: 'uri' })];
		expect(resolveOwningClassIri('property', outgoing)).toBe(APP_CLASS);
	});

	it("resolves a node shape's owning class from its sh:targetClass triple", () => {
		const outgoing = [triple({ predicateIri: SH.targetClass, object: APP_CLASS, objectType: 'uri' })];
		expect(resolveOwningClassIri('shape', outgoing)).toBe(APP_CLASS);
	});

	it('returns undefined for a property with no rdfs:domain (defensive, should not normally happen)', () => {
		expect(resolveOwningClassIri('property', [])).toBeUndefined();
	});

	it('returns undefined for a shape with no sh:targetClass (defensive, should not normally happen)', () => {
		expect(resolveOwningClassIri('shape', [])).toBeUndefined();
	});

	it('returns undefined for every other construct kind, even with matching triples present', () => {
		const outgoing = [
			triple({ predicateIri: RDFS.domain, object: APP_CLASS, objectType: 'uri' }),
			triple({ predicateIri: SH.targetClass, object: APP_CLASS, objectType: 'uri' })
		];
		expect(resolveOwningClassIri('class', outgoing)).toBeUndefined();
		expect(resolveOwningClassIri('individual', outgoing)).toBeUndefined();
		expect(resolveOwningClassIri('concept', outgoing)).toBeUndefined();
	});
});
