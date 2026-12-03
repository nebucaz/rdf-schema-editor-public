import { describe, expect, it } from 'vitest';
import { extrasFromRows, predicateLabel, sortByOrder } from './shape-hints';

const SH = 'http://www.w3.org/ns/shacl#';
const row = (p: string, o: string, type = 'literal') => ({ p: { value: p }, o: { value: o, type } });

describe('shape hints (ontologist STORY-508)', () => {
	it('reads name, description and order', () => {
		const e = extrasFromRows([row(`${SH}name`, 'Name'), row(`${SH}description`, 'Legal name'), row(`${SH}order`, '2')]);
		expect(e).toEqual({ name: 'Name', description: 'Legal name', order: 2, unsupported: [] });
	});

	it('does not list the hints or the covered facets as unsupported', () => {
		const e = extrasFromRows([row(`${SH}order`, '1'), row(`${SH}minLength`, '3'), row(`${SH}path`, 'http://x/p', 'uri')]);
		expect(e.unsupported).toEqual([]);
	});

	it('lists other constructs verbatim, sorted, once', () => {
		const e = extrasFromRows([
			row(`${SH}equals`, 'http://x/other', 'uri'),
			row(`${SH}equals`, 'http://x/other', 'uri'),
			row(`${SH}not`, '_:b', 'bnode'),
			row('http://x/custom', 'v')
		]);
		expect(e.unsupported).toEqual([
			{ predicate: '<http://x/custom>', value: '"v"' },
			{ predicate: 'sh:equals', value: '<http://x/other>' },
			{ predicate: 'sh:not', value: '(nested)' }
		]);
	});

	it('ignores an order that is not a number', () => {
		expect(extrasFromRows([row(`${SH}order`, 'x')]).order).toBeUndefined();
	});

	it('labels common prefixes', () => {
		expect(predicateLabel(`${SH}equals`)).toBe('sh:equals');
	});
});

describe('sortByOrder', () => {
	it('sorts by order, ties by label, unordered keep their order after', () => {
		const items = [
			{ name: 'z' },
			{ name: 'b', order: 2 },
			{ name: 'a', order: 2 },
			{ name: 'c', order: 1 },
			{ name: 'y' }
		];
		expect(sortByOrder(items).map((i) => i.name)).toEqual(['c', 'a', 'b', 'z', 'y']);
	});

	it('leaves a list without any order untouched', () => {
		const items = [{ name: 'b' }, { name: 'a' }];
		expect(sortByOrder(items)).toEqual(items);
	});
});
