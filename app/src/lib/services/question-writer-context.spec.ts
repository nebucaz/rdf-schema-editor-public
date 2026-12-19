import { describe, it, expect } from 'vitest';
import {
	buildQuestionsContext,
	buildQueryContext,
	resolveGroundingElements,
	type GroundingElement,
	type QueryContextInput
} from './question-writer-context';

function el(kind: GroundingElement['kind'], label: string, iri: string, definition?: string): GroundingElement {
	return definition === undefined ? { iri, label, kind } : { iri, label, kind, definition };
}

describe('buildQuestionsContext', () => {
	it('groups elements by kind under their own heading', () => {
		const text = buildQuestionsContext([
			el('concept', 'Employee', 'urn:1'),
			el('class', 'Person', 'urn:2'),
			el('attribute', 'Name', 'urn:3'),
			el('relation', 'worksFor', 'urn:4')
		]);
		expect(text).toContain('## Concepts');
		expect(text).toContain('## Classes');
		expect(text).toContain('## Attributes');
		expect(text).toContain('## Relations');
		expect(text).toContain('- Employee');
		expect(text).toContain('- Person');
		expect(text).toContain('- Name');
		expect(text).toContain('- worksFor');
	});

	it('includes a concept definition when present and omits it when absent', () => {
		const withDef = buildQuestionsContext([el('concept', 'Employee', 'urn:1', 'A person who works.')]);
		expect(withDef).toContain('- Employee: A person who works.');

		const withoutDef = buildQuestionsContext([el('concept', 'Employee', 'urn:1')]);
		expect(withoutDef).toContain('- Employee');
		expect(withoutDef).not.toContain('- Employee:');
	});

	it('never includes a heading for a kind with no elements', () => {
		const text = buildQuestionsContext([el('class', 'Person', 'urn:2')]);
		expect(text).toContain('## Classes');
		expect(text).not.toContain('## Concepts');
		expect(text).not.toContain('## Attributes');
		expect(text).not.toContain('## Relations');
	});

	it('renders a "No elements selected" line for an empty input rather than an empty string', () => {
		const text = buildQuestionsContext([]);
		expect(text.trim().length).toBeGreaterThan(0);
		expect(text).toMatch(/no elements selected/i);
	});

	it('truncates the longest-populated kind first, never dropping a whole kind while any element remains', () => {
		const manyConcepts: GroundingElement[] = Array.from({ length: 2000 }, (_, i) =>
			el('concept', `Concept ${i}`, `urn:concept:${i}`, `A fairly long definition of concept number ${i}, with padding text to make it bulky.`)
		);
		const oneClass: GroundingElement[] = [el('class', 'Person', 'urn:class:1')];
		const text = buildQuestionsContext([...manyConcepts, ...oneClass]);
		expect(text.length).toBeLessThanOrEqual(8_500);
		expect(text).toContain('## Classes');
		expect(text).toContain('- Person');
		expect(text).toContain('## Concepts');
		expect(text).not.toContain('Concept 1999');
	});
});

describe('buildQueryContext', () => {
	const elements: GroundingElement[] = [
		el('concept', 'Employee', 'urn:concept:1'),
		el('class', 'Person', 'urn:class:1'),
		el('attribute', 'Name', 'urn:attr:1'),
		el('relation', 'worksFor', 'urn:rel:1')
	];

	function input(expected: QueryContextInput['expected']): QueryContextInput {
		return { question: 'Which employees work for which department?', expected, elements };
	}

	it('includes the question text', () => {
		const text = buildQueryContext(input({ kind: 'minRows', count: 3 }));
		expect(text).toContain('Which employees work for which department?');
	});

	it('renders a human-readable line for an ask expectation', () => {
		const text = buildQueryContext(input({ kind: 'ask', value: true }));
		expect(text).toMatch(/ask is true/i);
	});

	it('renders a human-readable line for a minRows expectation', () => {
		const text = buildQueryContext(input({ kind: 'minRows', count: 3 }));
		expect(text).toMatch(/at least 3 rows/i);
	});

	it('renders a human-readable line for a values expectation', () => {
		const text = buildQueryContext(input({ kind: 'values', values: ['Alice', 'Bob'] }));
		expect(text).toMatch(/alice/i);
		expect(text).toMatch(/bob/i);
	});

	it("includes every element's real IRI, grouped by kind, never just its label", () => {
		const text = buildQueryContext(input({ kind: 'minRows', count: 1 }));
		expect(text).toContain('urn:concept:1');
		expect(text).toContain('urn:class:1');
		expect(text).toContain('urn:attr:1');
		expect(text).toContain('urn:rel:1');
		expect(text).toContain('## Concepts');
		expect(text).toContain('## Classes');
		expect(text).toContain('## Attributes');
		expect(text).toContain('## Relations');
	});
});

describe('resolveGroundingElements', () => {
	const options = [
		{ iri: 'urn:class:1', label: 'Person (class)' },
		{ iri: 'urn:attr:1', label: 'Name (attribute)' },
		{ iri: 'urn:rel:1', label: 'worksFor (relation)' },
		{ iri: 'urn:concept:1', label: 'Employee (concept)' },
		{ iri: 'urn:nosuffix:1', label: 'Mystery' }
	];

	it('resolves each checked IRI against the options, recovering its kind from the label suffix', () => {
		const resolved = resolveGroundingElements(['urn:class:1', 'urn:rel:1'], options);
		expect(resolved).toEqual([
			{ iri: 'urn:class:1', label: 'Person', kind: 'class' },
			{ iri: 'urn:rel:1', label: 'worksFor', kind: 'relation' }
		]);
	});

	it('ignores a checked IRI absent from the options (a deleted element)', () => {
		expect(resolveGroundingElements(['urn:missing:1'], options)).toEqual([]);
	});

	it('attaches a concept definition when one is supplied for that IRI', () => {
		const resolved = resolveGroundingElements(['urn:concept:1'], options, { 'urn:concept:1': 'A person who works.' });
		expect(resolved).toEqual([{ iri: 'urn:concept:1', label: 'Employee', kind: 'concept', definition: 'A person who works.' }]);
	});

	it('never attaches a definition to a non-concept element, even if one is supplied for its IRI', () => {
		const resolved = resolveGroundingElements(['urn:class:1'], options, { 'urn:class:1': 'stray' });
		expect(resolved).toEqual([{ iri: 'urn:class:1', label: 'Person', kind: 'class' }]);
	});

	it('falls back to treating an option with no recognizable kind suffix as a class', () => {
		const resolved = resolveGroundingElements(['urn:nosuffix:1'], options);
		expect(resolved).toEqual([{ iri: 'urn:nosuffix:1', label: 'Mystery', kind: 'class' }]);
	});
});
