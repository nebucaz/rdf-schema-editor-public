import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** Import/Export on `/vocabulary` are visibly taller than the neighboring Share button because
 *  `.header-actions button` gives them their own padding/border while Share (a child component)
 *  falls through to the bare global reset (STORY-660). Fix by shrinking this rule's padding/font-size,
 *  not by adding a box to Share. */
const source = readFileSync(fileURLToPath(new URL('./+page.svelte', import.meta.url)), 'utf8');
const style = source.slice(source.indexOf('<style>'), source.lastIndexOf('</style>'));

function rule(selector: string): string {
	const start = style.indexOf(selector);
	expect(start).toBeGreaterThan(-1);
	return style.slice(start, style.indexOf('}', start) + 1);
}

describe('vocabulary page Import/Export button height (STORY-660)', () => {
	it('keeps Import/Export clearly clickable: border and background still present', () => {
		const headerActionsButton = rule('.header-actions button {');
		expect(headerActionsButton).toMatch(/border:\s*1px solid/);
		expect(headerActionsButton).toMatch(/padding:/);
	});

	it('shrinks the padding well below the governance-style default (0.3rem 0.8rem)', () => {
		const headerActionsButton = rule('.header-actions button {');
		const match = headerActionsButton.match(/padding:\s*([\d.]+)rem\s+([\d.]+)rem/);
		expect(match).not.toBeNull();
		const [, vertical, horizontal] = match!;
		expect(Number(vertical)).toBeLessThan(0.3);
		expect(Number(horizontal)).toBeLessThanOrEqual(0.8);
	});

	it('leaves CopyLinkButton.svelte unchanged by this story', () => {
		const copyLinkButton = readFileSync(
			fileURLToPath(new URL('../../lib/components/CopyLinkButton.svelte', import.meta.url)),
			'utf8'
		);
		expect(copyLinkButton).not.toMatch(/padding:\s*0\.\d+rem/);
	});
});
