import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import ConceptPicker from './ConceptPicker.svelte';
import type { Concept } from '#lib/services/skos-concept.js';

const c = (iri: string, label: string, over: Partial<Concept> = {}): Concept => ({
	iri,
	prefLabels: [{ text: label, lang: 'en' }],
	altLabels: [], hiddenLabels: [], definitions: [{ text: `${label} definition.`, lang: '' }], scopeNotes: [], disambiguation: '',
	schemeIri: '', topConcept: false, status: 'active', source: '', authority: '',
	replacedBy: '', deprecationReason: '', created: '', modified: '', deprecatedOn: '',
	...over
});

const concepts = [
	c('urn:1', 'Customer', { altLabels: [{ text: 'Client', lang: 'en' }] }),
	c('urn:2', 'Invoice'),
	c('urn:3', 'Buyer', { status: 'retired' })
];

describe('ConceptPicker (STORY-325)', () => {
	it('searches the vocabulary by label and synonym, leaving out retired concepts', async () => {
		const onChange = vi.fn();
		render(ConceptPicker, { props: { concepts, value: '', onChange } });
		await fireEvent.input(screen.getByLabelText('Defined by concept'), { target: { value: 'client' } });
		const options = screen.getAllByRole('option').map((o) => o.textContent?.trim());
		expect(options).toEqual(['Customer']);
		await fireEvent.input(screen.getByLabelText('Defined by concept'), { target: { value: 'buyer' } });
		expect(screen.queryAllByRole('option')).toHaveLength(0);
		expect(screen.getByText('No matching concept.')).toBeTruthy();
	});

	it('picks a concept', async () => {
		const onChange = vi.fn();
		render(ConceptPicker, { props: { concepts, value: '', onChange } });
		await fireEvent.input(screen.getByLabelText('Defined by concept'), { target: { value: 'inv' } });
		await fireEvent.click(screen.getByRole('option', { name: 'Invoice' }));
		expect(onChange).toHaveBeenCalledWith('urn:2');
	});

	it('shows the linked concept definition read-only with a link to the concept and a way to clear it', async () => {
		const onChange = vi.fn();
		render(ConceptPicker, { props: { concepts, value: 'urn:1', onChange } });
		expect(screen.getByText('Customer definition.')).toBeTruthy();
		expect(screen.queryByLabelText('Defined by concept')).toBeNull();
		const link = screen.getByRole('link', { name: /Open in Vocabulary/ });
		expect(link.getAttribute('href')).toBe('/vocabulary?concept=urn%3A1');
		await fireEvent.click(screen.getByRole('button', { name: 'Remove link' }));
		expect(onChange).toHaveBeenCalledWith('');
	});

	it('still names a linked concept that is not among the loaded ones', () => {
		render(ConceptPicker, { props: { concepts, value: 'http://e/core/vocab#Gone', onChange: () => {} } });
		expect(screen.getByText(/Gone/)).toBeTruthy();
		expect(screen.getByRole('button', { name: 'Remove link' })).toBeTruthy();
	});

	it('suggests matching concepts for the name being typed, before a class is created', async () => {
		const onChange = vi.fn();
		render(ConceptPicker, { props: { concepts, value: '', suggestFor: 'Customers', onChange } });
		expect(screen.getByText(/Existing concepts that match/)).toBeTruthy();
		await fireEvent.click(screen.getByRole('button', { name: 'Use Customer' }));
		expect(onChange).toHaveBeenCalledWith('urn:1');
	});

	it('suggests nothing for an unrelated name or once a concept is chosen', () => {
		const { unmount } = render(ConceptPicker, { props: { concepts, value: '', suggestFor: 'Warehouse', onChange: () => {} } });
		expect(screen.queryByText(/Existing concepts that match/)).toBeNull();
		unmount();
		render(ConceptPicker, { props: { concepts, value: 'urn:2', suggestFor: 'Customer', onChange: () => {} } });
		expect(screen.queryByText(/Existing concepts that match/)).toBeNull();
	});

	it('offers the replacement of a deprecated concept as a retarget (STORY-327)', async () => {
		const onChange = vi.fn();
		const all = [c('urn:old', 'Client', { status: 'deprecated', replacedBy: 'urn:1' }), ...concepts];
		render(ConceptPicker, { props: { concepts: all, value: 'urn:old', onChange } });
		expect(screen.getByText(/deprecated/)).toBeTruthy();
		await fireEvent.click(screen.getByRole('button', { name: 'Retarget to Customer' }));
		expect(onChange).toHaveBeenCalledWith('urn:1');
	});

	it('offers no retarget when the deprecated concept has no live replacement (STORY-327)', () => {
		const all = [c('urn:old', 'Client', { status: 'deprecated' }), ...concepts];
		render(ConceptPicker, { props: { concepts: all, value: 'urn:old', onChange: () => {} } });
		expect(screen.queryByRole('button', { name: /Retarget/ })).toBeNull();
	});
});

describe('ConceptPicker — book badge (STORY-646)', () => {
	it('shows the struck badge next to the search label while unlinked', () => {
		render(ConceptPicker, { props: { concepts, value: '', onChange: () => {} } });
		expect(screen.getByRole('img', { name: 'No vocabulary concept' })).toBeTruthy();
	});

	it("shows the unstruck badge, linking to the concept's vocabulary entry, once linked", () => {
		render(ConceptPicker, { props: { concepts, value: 'urn:1', onChange: () => {} } });
		const links = screen.getAllByRole('link');
		const badgeLink = links.find((l) => l.getAttribute('href') === '/vocabulary?concept=urn%3A1');
		expect(badgeLink).toBeTruthy();
	});

	it("shows every language of the linked concept's definitions in the badge's popover", () => {
		const multiLang = [
			c('urn:multi', 'Customer', {
				definitions: [
					{ text: 'A party that buys.', lang: 'en' },
					{ text: 'Eine Partei, die kauft.', lang: 'de' }
				]
			}),
			...concepts
		];
		render(ConceptPicker, { props: { concepts: multiLang, value: 'urn:multi', onChange: () => {} } });
		const popover = document.querySelector('[role="tooltip"]');
		expect(popover?.textContent).toContain('A party that buys. (en)');
		expect(popover?.textContent).toContain('Eine Partei, die kauft. (de)');
	});

	it("carries the deprecated/retired concept's replacement hint into the badge's popover", () => {
		const all = [c('urn:old', 'Client', { status: 'deprecated', replacedBy: 'urn:1' }), ...concepts];
		render(ConceptPicker, { props: { concepts: all, value: 'urn:old', onChange: () => {} } });
		const popover = document.querySelector('[role="tooltip"]');
		expect(popover?.textContent).toContain('Replaced by Customer.');
	});
});

describe('ConceptPicker — vocabulary origin across namespaces (STORY-664)', () => {
	const namespaces = [
		{ baseIri: 'http://e/finance', prefix: 'fin' },
		{ baseIri: 'http://e/hr', prefix: 'hr' }
	];
	const multiVocab = [
		c('http://e/finance/vocab#Bank', 'Bank'),
		c('http://e/hr/vocab#Employee', 'Employee')
	];

	it('names the originating vocabulary once concepts span more than one namespace', async () => {
		render(ConceptPicker, { props: { concepts: multiVocab, value: '', namespaces, onChange: () => {} } });
		await fireEvent.input(screen.getByLabelText('Defined by concept'), { target: { value: 'ban' } });
		expect(screen.getByRole('option', { name: /Bank/ }).textContent).toContain('fin');
	});

	it('stays quiet about the namespace when every loaded concept comes from the same one', async () => {
		render(ConceptPicker, { props: { concepts, value: '', namespaces, onChange: () => {} } });
		await fireEvent.input(screen.getByLabelText('Defined by concept'), { target: { value: 'inv' } });
		expect(screen.getByRole('option', { name: 'Invoice' }).textContent?.trim()).toBe('Invoice');
	});

	it("shows the linked concept's vocabulary once linked", () => {
		render(ConceptPicker, {
			props: { concepts: multiVocab, value: 'http://e/finance/vocab#Bank', namespaces, onChange: () => {} }
		});
		expect(screen.getByText('fin')).toBeTruthy();
	});
});
