import { describe, expect, it } from 'vitest';
import { summarizeConstraint } from './constraint-summary';

describe('summarizeConstraint (ontologist STORY-507/508)', () => {
	const cases: [string, Parameters<typeof summarizeConstraint>[0], string][] = [
		['required single text', { datatype: 'string', minCount: 1, maxCount: 1 }, 'Required, one value, text'],
		['optional repeatable', { datatype: 'integer' }, 'Optional, any number of values, whole number'],
		['bounded count', { datatype: 'string', minCount: 2, maxCount: 5 }, 'Required, 2 to 5 values, text'],
		['exact count', { datatype: 'string', minCount: 2, maxCount: 2 }, 'Required, exactly 2 values, text'],
		['at most', { datatype: 'string', maxCount: 3 }, 'Optional, up to 3 values, text'],
		['length pair', { datatype: 'string', minCount: 1, maxCount: 1, facets: { minLength: 3, maxLength: 20 } }, 'Required, one value, text, 3-20 characters'],
		['min length', { datatype: 'string', facets: { minLength: 3 } }, 'Optional, any number of values, text, at least 3 characters'],
		['max length', { datatype: 'string', facets: { maxLength: 9 } }, 'Optional, any number of values, text, at most 9 characters'],
		['exact length', { datatype: 'string', facets: { minLength: 4, maxLength: 4 } }, 'Optional, any number of values, text, exactly 4 characters'],
		['allowed values', { datatype: 'string', minCount: 1, maxCount: 1, facets: { allowedValues: ['a', 'b'] } }, 'Required, one value, text, one of: a, b'],
		['pattern with flags', { datatype: 'string', facets: { pattern: '^A', flags: 'i' } }, 'Optional, any number of values, text, matching /^A/i'],
		['node kind', { facets: { nodeKind: 'IRI' } }, 'Optional, any number of values, IRI'],
		['range', { datatype: 'integer', facets: { minInclusive: '1', maxExclusive: '10' } }, 'Optional, any number of values, whole number, at least 1, less than 10'],
		['range bounds', { datatype: 'integer', facets: { minExclusive: '0', maxInclusive: '9' } }, 'Optional, any number of values, whole number, more than 0, at most 9'],
		['languages', { datatype: 'string', facets: { languageIn: ['en', 'de'] } }, 'Optional, any number of values, text, language: en, de'],
		['target class', { targetClassName: 'Person', minCount: 1 }, 'Required, any number of values, a Person']
	];
	it.each(cases)('%s', (_label, input, expected) => {
		expect(summarizeConstraint(input).sentence).toBe(expected);
	});

	it('shows the severity only when it is not Violation', () => {
		expect(summarizeConstraint({ datatype: 'string', severity: 'warning' }).sentence).toBe('Optional, any number of values, text (Warning)');
		expect(summarizeConstraint({ datatype: 'string', severity: 'info' }).sentence).toContain('(Info)');
		expect(summarizeConstraint({ datatype: 'string', severity: 'violation' }).sentence).not.toContain('(');
	});

	it('carries the hints and the unsupported constructs verbatim', () => {
		const s = summarizeConstraint({
			datatype: 'string',
			description: 'Legal name',
			name: 'Name',
			unsupported: [{ predicate: 'sh:equals', value: 'ex:other' }]
		});
		expect(s.description).toBe('Legal name');
		expect(s.name).toBe('Name');
		expect(s.unsupported).toEqual(['sh:equals ex:other']);
	});

	it('is deterministic', () => {
		const input = { datatype: 'string', facets: { allowedValues: ['b', 'a'] } };
		expect(summarizeConstraint(input)).toEqual(summarizeConstraint(input));
	});
});
