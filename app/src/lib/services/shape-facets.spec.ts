import { describe, expect, it } from 'vitest';
import {
	allowedValueLiteral,
	addAllowedValue,
	allowedValuesFromRows,
	NODE_KINDS,
	addLanguage,
	validLanguageRange,
	RANGE_FIELDS,
	compareLiterals,
	supportsRange,
	validateRange,
	patternDialectWarning,
	patternMatches,
	validateLengths,
	validatePattern,
	nodeKindAllows,
	facetConstraints,
	facetUpdate,
	validateAllowedValue
} from './shape-facets';

describe('allowed values (sh:in), ontologist STORY-499', () => {
	it('writes each value as a literal typed by the attribute datatype', () => {
		expect(allowedValueLiteral('open', 'string')).toBe('"open"');
		expect(allowedValueLiteral('7', 'integer')).toBe('"7"^^xsd:integer');
		expect(allowedValueLiteral('1.50', 'decimal')).toBe('"1.50"^^xsd:decimal');
		expect(allowedValueLiteral('2026-01-31', 'date')).toBe('"2026-01-31"^^xsd:date');
		expect(allowedValueLiteral('true', 'boolean')).toBe('"true"^^xsd:boolean');
		expect(allowedValueLiteral('say "hi"', 'string')).toBe('"say \\"hi\\""');
	});

	it('rejects a value that is not valid for the datatype', () => {
		expect(validateAllowedValue('x', 'integer')).toMatch(/integer/);
		expect(validateAllowedValue('1.5', 'integer')).toMatch(/integer/);
		expect(validateAllowedValue('abc', 'decimal')).toMatch(/decimal/);
		expect(validateAllowedValue('2026-13-40', 'date')).toMatch(/date/);
		expect(validateAllowedValue('2026-01-31T10:00:00Z', 'dateTime')).toBeNull();
		expect(validateAllowedValue('maybe', 'boolean')).toMatch(/true or false/);
		expect(validateAllowedValue('has space', 'anyURI')).toMatch(/URI/);
		expect(validateAllowedValue('', 'string')).toMatch(/empty/);
		expect(validateAllowedValue('open', 'string')).toBeNull();
		expect(validateAllowedValue('-12', 'integer')).toBeNull();
	});

	it('adds a value, trimming it, and rejects duplicates and invalid values', () => {
		expect(addAllowedValue(['a'], ' b ', 'string')).toEqual({ list: ['a', 'b'] });
		expect(addAllowedValue(['a'], 'a', 'string')).toEqual({ error: 'Already in the list: a' });
		expect(addAllowedValue(['7'], '+7', 'integer')).toEqual({ error: 'Already in the list: +7' });
		expect(addAllowedValue([], 'x', 'integer')).toEqual({ error: expect.stringMatching(/integer/) });
	});

	it('writes sh:in as an RDF list on the property shape and nothing for no facets', () => {
		expect(facetConstraints(undefined, 'string')).toEqual([]);
		expect(facetConstraints({}, 'string')).toEqual([]);
		expect(facetConstraints({ allowedValues: [] }, 'string')).toEqual([]);
		expect(facetConstraints({ allowedValues: ['open', 'closed'] }, 'string')).toEqual(['sh:in ( "open" "closed" )']);
		expect(facetConstraints({ allowedValues: ['1', '2'] }, 'integer')).toEqual(['sh:in ( "1"^^xsd:integer "2"^^xsd:integer )']);
	});

	it('an update without facets touches nothing; with facets it replaces the old list cells', () => {
		expect(facetUpdate(undefined, 'string')).toEqual({ del: '', insert: '', optional: '' });
		const u = facetUpdate({ allowedValues: ['a'] }, 'string');
		expect(u.del).toContain('?propShape sh:in ?oldIn');
		expect(u.del).toContain('rdf:first');
		expect(u.optional).toContain('rdf:rest*');
		expect(u.insert).toBe('?propShape sh:in ( "a" ) .');
		expect(facetUpdate({}, 'string').insert).toBe('');
		expect(facetUpdate({}, 'string').del).toContain('sh:in');
	});

	it('reads list rows back to lexical values', () => {
		expect(allowedValuesFromRows([{ value: 'open' }, { value: '3', datatype: 'http://www.w3.org/2001/XMLSchema#integer' }, { value: 'open' }])).toEqual(['open', '3']);
	});
});

describe('node kind (sh:nodeKind), ontologist STORY-500', () => {
	it('offers the six SHACL kinds', () => {
		expect(NODE_KINDS.map((k) => k.value)).toEqual(['IRI', 'Literal', 'BlankNode', 'BlankNodeOrIRI', 'BlankNodeOrLiteral', 'IRIOrLiteral']);
	});

	it('writes sh:nodeKind, and nothing for no choice', () => {
		expect(facetConstraints({ nodeKind: 'Literal' }, 'string')).toEqual(['sh:nodeKind sh:Literal']);
		expect(facetConstraints({ nodeKind: 'IRIOrLiteral', allowedValues: ['a'] }, 'string')).toEqual(['sh:in ( "a" )', 'sh:nodeKind sh:IRIOrLiteral']);
		expect(facetConstraints({}, 'string')).toEqual([]);
	});

	it('an update replaces or removes the old kind', () => {
		const set = facetUpdate({ nodeKind: 'Literal' }, 'string');
		expect(set.del).toContain('?propShape sh:nodeKind ?oldNodeKind');
		expect(set.optional).toContain('OPTIONAL { ?propShape sh:nodeKind ?oldNodeKind }');
		expect(set.insert).toContain('?propShape sh:nodeKind sh:Literal .');
		expect(facetUpdate({}, 'string').insert).not.toContain('nodeKind');
		expect(facetUpdate({}, 'string').del).toContain('sh:nodeKind');
	});

	it('knows which node kinds a kind allows', () => {
		expect(nodeKindAllows('Literal', 'literal')).toBe(true);
		expect(nodeKindAllows('Literal', 'iri')).toBe(false);
		expect(nodeKindAllows('BlankNodeOrIRI', 'blank')).toBe(true);
		expect(nodeKindAllows('BlankNodeOrIRI', 'literal')).toBe(false);
	});
});

describe('length and pattern facets, ontologist STORY-501', () => {
	it('writes minLength, maxLength, pattern and flags; nothing for none', () => {
		expect(facetConstraints({ minLength: 2, maxLength: 9, pattern: '^[a-z]+$', flags: 'i' }, 'string')).toEqual([
			'sh:minLength 2',
			'sh:maxLength 9',
			'sh:pattern "^[a-z]+$"',
			'sh:flags "i"'
		]);
		expect(facetConstraints({ minLength: 0 }, 'string')).toEqual(['sh:minLength 0']);
		expect(facetConstraints({ pattern: 'a\\d"b' }, 'string')).toEqual(['sh:pattern "a\\\\d\\"b"']);
		expect(facetConstraints({ pattern: '', flags: 'i' }, 'string')).toEqual([]);
	});

	it('an update replaces all four and removes them for an empty facet set', () => {
		const u = facetUpdate({ minLength: 1 }, 'string');
		for (const key of ['sh:minLength ?oldMinLength', 'sh:maxLength ?oldMaxLength', 'sh:pattern ?oldPattern', 'sh:flags ?oldFlags']) {
			expect(u.del).toContain(key);
			expect(u.optional).toContain(`OPTIONAL { ?propShape ${key} }`);
		}
		expect(u.insert).toContain('?propShape sh:minLength 1 .');
	});

	it('checks lengths: whole numbers, at least 0, min not above max', () => {
		expect(validateLengths(undefined, undefined)).toBeNull();
		expect(validateLengths(2, 2)).toBeNull();
		expect(validateLengths(3, 2)).toMatch(/at most/);
		expect(validateLengths(-1, undefined)).toMatch(/0 or more/);
		expect(validateLengths(undefined, 1.5)).toMatch(/whole number/);
	});

	it('checks that the pattern compiles and the flags are supported', () => {
		expect(validatePattern('^[0-9]+$', '')).toBeNull();
		expect(validatePattern('[', '')).toMatch(/not a valid regular expression/);
		expect(validatePattern('a', 'x')).toMatch(/flag/);
		expect(validatePattern('', '')).toBeNull();
	});

	it('warns for patterns the engine cannot run', () => {
		expect(patternDialectWarning('^[a-z]+$')).toBeNull();
		for (const p of ['(?=a)a', '(?!a)', '(?<=a)b', '(?<!a)b', '(a)\\1']) expect(patternDialectWarning(p), p).toMatch(/cannot check/);
	});

	it('tests a value against the pattern like the engine does', () => {
		expect(patternMatches('^a.c$', '', 'abc')).toBe(true);
		expect(patternMatches('^abc$', 'i', 'ABC')).toBe(true);
		expect(patternMatches('^abc$', '', 'ABC')).toBe(false);
		expect(patternMatches('(', '', 'x')).toBeNull();
	});
});

describe('value range facets, ontologist STORY-502', () => {
	it('is offered for numeric and date datatypes only', () => {
		expect(supportsRange('integer')).toBe(true);
		expect(supportsRange('decimal')).toBe(true);
		expect(supportsRange('date')).toBe(true);
		expect(supportsRange('dateTime')).toBe(true);
		expect(supportsRange('string')).toBe(false);
		expect(supportsRange('boolean')).toBe(false);
		expect(RANGE_FIELDS.map((f) => f.key)).toEqual(['minInclusive', 'maxInclusive', 'minExclusive', 'maxExclusive']);
	});

	it('writes the four bounds typed by the datatype', () => {
		expect(facetConstraints({ minInclusive: '0', maxExclusive: '100' }, 'integer')).toEqual([
			'sh:minInclusive "0"^^xsd:integer',
			'sh:maxExclusive "100"^^xsd:integer'
		]);
		expect(facetConstraints({ minInclusive: '2026-01-01', maxInclusive: '2026-12-31' }, 'date')).toEqual([
			'sh:minInclusive "2026-01-01"^^xsd:date',
			'sh:maxInclusive "2026-12-31"^^xsd:date'
		]);
	});

	it('an update replaces all four bounds', () => {
		const u = facetUpdate({ minInclusive: '1' }, 'integer');
		for (const key of ['minInclusive', 'maxInclusive', 'minExclusive', 'maxExclusive']) {
			expect(u.del).toContain(`sh:${key} ?old${key[0].toUpperCase()}${key.slice(1)}`);
			expect(u.optional).toContain(`OPTIONAL { ?propShape sh:${key} ?old${key[0].toUpperCase()}${key.slice(1)} }`);
		}
		expect(u.insert).toContain('?propShape sh:minInclusive "1"^^xsd:integer .');
	});

	it('checks that each bound fits the datatype and the bounds leave room for a value', () => {
		expect(validateRange({}, 'integer')).toBeNull();
		expect(validateRange({ minInclusive: '1', maxInclusive: '5' }, 'integer')).toBeNull();
		expect(validateRange({ minInclusive: 'x' }, 'integer')).toMatch(/integer/);
		expect(validateRange({ minInclusive: '9', maxInclusive: '5' }, 'integer')).toMatch(/lower bound/);
		expect(validateRange({ minExclusive: '5', maxInclusive: '5' }, 'integer')).toMatch(/lower bound/);
		expect(validateRange({ minInclusive: '5', maxInclusive: '5' }, 'integer')).toBeNull();
		expect(validateRange({ minInclusive: '2026-02-01', maxInclusive: '2026-01-01' }, 'date')).toMatch(/lower bound/);
	});

	it('ignores bounds for a datatype without ranges', () => {
		expect(facetConstraints({ minInclusive: '1' }, 'string')).toEqual([]);
	});
});

describe('allowed languages (sh:languageIn), ontologist STORY-503', () => {
	it('accepts language tags and the wildcard, rejects malformed ones', () => {
		for (const ok of ['en', 'de-CH', 'zh-Hant-TW', '*', 'EN-us']) expect(validLanguageRange(ok), ok).toBe(true);
		for (const bad of ['e', 'en_US', 'en-', 'en US', '123', '', 'abcdefghi']) expect(validLanguageRange(bad), bad).toBe(false);
	});

	it('adds a tag, trimmed, refusing malformed tags and duplicates in any case', () => {
		expect(addLanguage(['en'], ' de ')).toEqual({ list: ['en', 'de'] });
		expect(addLanguage(['en'], 'EN')).toEqual({ error: 'Already in the list: EN' });
		expect(addLanguage([], 'en_US')).toEqual({ error: expect.stringMatching(/language tag/) });
	});

	it('writes sh:languageIn as an RDF list, for string attributes only', () => {
		expect(facetConstraints({ languageIn: ['en', 'de'] }, 'string')).toEqual(['sh:languageIn ( "en" "de" )']);
		expect(facetConstraints({ languageIn: ['en'] }, 'integer')).toEqual([]);
		expect(facetConstraints({ languageIn: [] }, 'string')).toEqual([]);
	});

	it('an update replaces the old list cells', () => {
		const u = facetUpdate({ languageIn: ['en'] }, 'string');
		expect(u.del).toContain('?propShape sh:languageIn ?oldLanguageIn');
		expect(u.del).toContain('?langCell rdf:first ?langItem');
		expect(u.optional).toContain('?oldLanguageIn rdf:rest* ?langCell');
		expect(u.insert).toContain('?propShape sh:languageIn ( "en" ) .');
	});
});
