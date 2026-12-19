import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildConceptWriterContext, type ConceptWriterContextInput } from './concept-writer-context';

function fullInput(): ConceptWriterContextInput {
	return {
		lang: 'en',
		prefLabel: 'Bank',
		definition: 'A financial institution that accepts deposits.',
		scopeNote: 'Excludes investment funds.',
		disambiguation: 'finance',
		examples: ['Opening a bank account', 'Taking out a bank loan'],
		broader: [{ title: 'Financial Institution', definition: 'Any organisation providing financial services.' }],
		related: [{ title: 'Credit Union', definition: 'A member-owned financial cooperative.' }],
		scheme: {
			name: 'Financial Concepts',
			scope: {
				purpose: 'Describe the financial domain.',
				decisionsSupported: 'Product classification.',
				outOfScope: 'Consumer credit scoring.',
				stakeholders: 'Finance team.'
			}
		}
	};
}

describe('buildConceptWriterContext', () => {
	it('includes every field of a fully populated input', () => {
		const text = buildConceptWriterContext(fullInput());
		expect(text).toContain('Bank');
		expect(text).toContain('A financial institution that accepts deposits.');
		expect(text).toContain('Excludes investment funds.');
		expect(text).toContain('finance');
		expect(text).toContain('Opening a bank account');
		expect(text).toContain('Taking out a bank loan');
		expect(text).toContain('Financial Institution');
		expect(text).toContain('Any organisation providing financial services.');
		expect(text).toContain('Credit Union');
		expect(text).toContain('A member-owned financial cooperative.');
		expect(text).toContain('Financial Concepts');
		expect(text).toContain('Describe the financial domain.');
		expect(text).toContain('Product classification.');
		expect(text).toContain('Consumer credit scoring.');
		expect(text).toContain('Finance team.');
	});

	it('omits empty optional sections entirely rather than printing empty labels', () => {
		const input: ConceptWriterContextInput = {
			lang: 'en',
			prefLabel: 'Bank',
			definition: '',
			scopeNote: '',
			disambiguation: '',
			examples: [],
			broader: [],
			related: []
		};
		const text = buildConceptWriterContext(input);
		expect(text).not.toMatch(/scope note/i);
		expect(text).not.toMatch(/disambiguation/i);
		expect(text).not.toMatch(/example/i);
		expect(text).not.toMatch(/broader/i);
		expect(text).not.toMatch(/related/i);
		expect(text).not.toMatch(/scheme/i);
	});

	it('truncates broader/related lists before cutting the concept\'s own fields', () => {
		const manyBroader = Array.from({ length: 2000 }, (_, i) => ({
			title: `Broader Concept ${i}`,
			definition: `This is a fairly long definition of broader concept number ${i}, with some extra padding text to make it bulky.`
		}));
		const manyRelated = Array.from({ length: 2000 }, (_, i) => ({
			title: `Related Concept ${i}`,
			definition: `This is a fairly long definition of related concept number ${i}, with some extra padding text to make it bulky.`
		}));
		const input: ConceptWriterContextInput = {
			lang: 'en',
			prefLabel: 'Bank',
			definition: 'A financial institution that accepts deposits.',
			scopeNote: 'Excludes investment funds.',
			disambiguation: 'finance',
			examples: ['Opening a bank account'],
			broader: manyBroader,
			related: manyRelated
		};
		const text = buildConceptWriterContext(input);
		expect(text.length).toBeLessThanOrEqual(8500);
		expect(text).toContain('Bank');
		expect(text).toContain('A financial institution that accepts deposits.');
		expect(text).toContain('Excludes investment funds.');
		expect(text).toContain('finance');
		expect(text).toContain('Opening a bank account');
		// not every one of the 2000 broader/related entries can fit
		expect(text).not.toContain('Broader Concept 1999');
	});

	it('never mentions editorialNote/notation/source/authority text, and the module imports no such type', () => {
		const text = buildConceptWriterContext(fullInput());
		expect(text).not.toMatch(/editorialNote/i);
		expect(text).not.toMatch(/notation/i);
		expect(text).not.toMatch(/\bsource\b/i);
		expect(text).not.toMatch(/authority/i);

		const modulePath = fileURLToPath(new URL('./concept-writer-context.ts', import.meta.url));
		const source = readFileSync(modulePath, 'utf-8');
		expect(source).not.toMatch(/import\s+type\s*\{[^}]*\b(Concept|ConceptDraft|ConceptScheme)\b/);
	});
});
