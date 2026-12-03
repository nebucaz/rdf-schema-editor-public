import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { docSections } from './manifest';
import { camelCase, pascalCase } from '../../utils/iri';

/** ontologist STORY-488: the modelling rules guide names screens and fields that exist, links to real sections,
 *  and cites the book by section only. (It is not a stage guide, so `stage-guides.spec.ts` does not apply.) */
const section = docSections.find((s) => s.id === 'guide-modelling-rules');
const content = section?.content ?? '';
const src = (file: string) => readFileSync(fileURLToPath(new URL(`../../../${file}`, import.meta.url)), 'utf8');

const UI = [
	{ text: 'Add question', file: 'routes/questions/+page.svelte' },
	{ text: '+ Add Entity', file: 'routes/+page.svelte' },
	{ text: 'Add attribute', file: 'lib/components/EntityNode.svelte' },
	{ text: 'Datatype', file: 'lib/components/AttributeForm.svelte' },
	{ text: 'Required', file: 'lib/components/AttributeForm.svelte' },
	{ text: 'Repeatable', file: 'lib/components/AttributeForm.svelte' },
	{ text: 'Target', file: 'lib/components/RelationForm.svelte' },
	{ text: 'Promote to class', file: 'routes/vocabulary/+page.svelte' }
];

describe('guide-modelling-rules', () => {
	it('is registered under Ontology Pipeline', () => {
		expect(section?.category).toBe('Ontology Pipeline');
	});

	it('names screens and fields that exist in the component source', () => {
		for (const { text, file } of UI) {
			expect(content, `guide mentions "${text}"`).toContain(text);
			expect(src(file), `${file} contains "${text}"`).toContain(text);
		}
	});

	it('links only to registered sections', () => {
		const ids = [...content.matchAll(/\]\(([a-z0-9-]+)\)/g)].map((m) => m[1]);
		expect(ids.length).toBeGreaterThan(5);
		for (const id of ids) expect(docSections.some((s) => s.id === id), id).toBe(true);
	});

	it('maps all seven steps', () => {
		for (let i = 1; i <= 7; i++) expect(content).toMatch(new RegExp(`^\\| ${i}\\. `, 'm'));
	});

	it('states that casing is enforced at mint time, and that the helpers really do it', () => {
		expect(content).toContain('Yes: the name is converted when the IRI is minted');
		expect(pascalCase('personal data')).toBe('PersonalData');
		expect(camelCase('birth date')).toBe('birthDate');
	});

	it('cites Noy & McGuinness by section only, and guide-ontology links to it', () => {
		expect(content).toMatch(/Noy & McGuinness, §\d/);
		expect(content).not.toMatch(/pp?\. \d/);
		expect(docSections.find((s) => s.id === 'guide-ontology')?.content).toContain('(guide-modelling-rules)');
	});
});
