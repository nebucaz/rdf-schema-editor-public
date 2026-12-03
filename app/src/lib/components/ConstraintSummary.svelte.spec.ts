import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import ConstraintSummary from './ConstraintSummary.svelte';

describe('ConstraintSummary (ontologist STORY-507/508)', () => {
	it('shows the sentence, the hints and the unsupported constructs verbatim', () => {
		render(ConstraintSummary, {
			props: { summary: { sentence: 'Required, one value, text', name: 'Name', description: 'Legal name', unsupported: ['sh:equals <http://x/o>'] } }
		});
		expect(screen.getByText('Required, one value, text')).toBeTruthy();
		expect(screen.getByText('Name')).toBeTruthy();
		expect(screen.getByText('Legal name')).toBeTruthy();
		expect(screen.getByText('sh:equals <http://x/o>')).toBeTruthy();
	});

	it('shows no hint or list section when there is nothing to show', () => {
		render(ConstraintSummary, { props: { summary: { sentence: 'Optional, any number of values, text', unsupported: [] } } });
		expect(screen.queryByText(/Other constructs/)).toBeNull();
	});
});
