import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import ConceptDefinitionBadge from './ConceptDefinitionBadge.svelte';

describe('ConceptDefinitionBadge — unlinked (STORY-645)', () => {
	it('shows a struck book with the given hint when showWhenUnlinked is true', () => {
		render(ConceptDefinitionBadge, {
			props: { showWhenUnlinked: true, unlinkedHint: 'No vocabulary concept defines this class. Link one in Edit.' }
		});
		const icon = screen.getByRole('img', { name: 'No vocabulary concept' });
		expect(icon.querySelector('title')?.textContent).toBe(
			'No vocabulary concept defines this class. Link one in Edit.'
		);
		// struck book: two paths, the diagonal strike being the second one
		expect(icon.querySelectorAll('path')).toHaveLength(2);
		expect(screen.queryByRole('link')).toBeNull();
	});

	it('renders nothing when showWhenUnlinked is false and nothing is linked', () => {
		const { container } = render(ConceptDefinitionBadge, {
			props: { showWhenUnlinked: false, unlinkedHint: 'unused' }
		});
		expect(container.textContent).toBe('');
		expect(container.querySelector('svg')).toBeNull();
	});
});

describe('ConceptDefinitionBadge — linked, simple mode (STORY-645/647)', () => {
	it('shows an unstruck book wrapped in a link to the vocabulary, with a plain title and no popover', () => {
		render(ConceptDefinitionBadge, {
			props: {
				showWhenUnlinked: false,
				unlinkedHint: 'unused',
				linkedConceptIri: 'http://e/core/vocab#Customer'
			}
		});
		const link = screen.getByRole('link') as HTMLAnchorElement;
		expect(link.getAttribute('href')).toBe('/vocabulary?concept=http%3A%2F%2Fe%2Fcore%2Fvocab%23Customer');
		expect(link.title).toBe('Defined by a vocabulary concept — open in Vocabulary');
		expect(link.querySelectorAll('path')).toHaveLength(1);
		expect(link.querySelector('[role="tooltip"]')).toBeNull();
	});
});

describe('ConceptDefinitionBadge — linked, rich mode (STORY-645/646)', () => {
	it('shows a hover/focus popover listing every language of the definitions', () => {
		render(ConceptDefinitionBadge, {
			props: {
				showWhenUnlinked: false,
				unlinkedHint: 'unused',
				linkedConceptIri: 'http://e/core/vocab#Customer',
				definitions: [
					{ text: 'A party that buys.', lang: 'en' },
					{ text: 'Eine Partei, die kauft.', lang: 'de' }
				],
				status: 'active' as const
			}
		});
		const link = screen.getByRole('link') as HTMLAnchorElement;
		const popover = link.querySelector('[role="tooltip"]');
		expect(popover).toBeTruthy();
		expect(popover?.textContent).toContain('A party that buys. (en)');
		expect(popover?.textContent).toContain('Eine Partei, die kauft. (de)');
		// no plain title when the popover carries the content
		expect(link.hasAttribute('title')).toBe(false);
	});

	it('includes the replacement hint when the linked concept is deprecated/retired', () => {
		render(ConceptDefinitionBadge, {
			props: {
				showWhenUnlinked: false,
				unlinkedHint: 'unused',
				linkedConceptIri: 'http://e/core/vocab#Old',
				definitions: [{ text: 'An old term.', lang: '' }],
				status: 'retired' as const,
				replacementHint: 'Replaced by New Term.'
			}
		});
		const popover = screen.getByRole('link').querySelector('[role="tooltip"]');
		expect(popover?.textContent).toContain('Replaced by New Term.');
	});

	it('omits the replacement hint when the concept is active', () => {
		render(ConceptDefinitionBadge, {
			props: {
				showWhenUnlinked: false,
				unlinkedHint: 'unused',
				linkedConceptIri: 'http://e/core/vocab#Customer',
				definitions: [{ text: 'A party that buys.', lang: '' }],
				status: 'active' as const,
				replacementHint: 'should not show'
			}
		});
		const popover = screen.getByRole('link').querySelector('[role="tooltip"]');
		expect(popover?.textContent).not.toContain('should not show');
	});
});

describe('ConceptDefinitionBadge — visuals match the existing glyph exactly (STORY-645)', () => {
	it('uses the same viewBox and stroke attributes as ConceptBadgeToggle/EntityNode', () => {
		render(ConceptDefinitionBadge, {
			props: { showWhenUnlinked: true, unlinkedHint: 'hint' }
		});
		const svg = screen.getByRole('img', { name: 'No vocabulary concept' });
		expect(svg.getAttribute('viewBox')).toBe('0 0 24 24');
		expect(svg.getAttribute('stroke')).toBe('currentColor');
		expect(svg.getAttribute('stroke-width')).toBe('2.5');
		const bookPath = svg.querySelectorAll('path')[0];
		expect(bookPath.getAttribute('d')).toBe('M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20');
	});
});
