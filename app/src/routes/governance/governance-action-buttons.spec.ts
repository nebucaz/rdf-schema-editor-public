import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** The Release… and New request… triggers must look clickable, not like plain text (STORY-655). The
 *  global button reset in app.css strips border/background from every bare <button>; the restore rule
 *  for that is scoped to .workbench-page/.report-page, which .governance-page doesn't match. */
const source = readFileSync(fileURLToPath(new URL('./+page.svelte', import.meta.url)), 'utf8');
const style = source.slice(source.indexOf('<style>'), source.lastIndexOf('</style>'));

describe('governance page action buttons (STORY-655)', () => {
	it('still renders both triggers as real buttons with their test ids', () => {
		expect(source).toMatch(/<button[\s\S]*?data-testid="open-release"/);
		expect(source).toMatch(/<button[\s\S]*?data-testid="new-request"/);
	});

	it('gives both triggers their own scoped border and background, not the bare global reset', () => {
		expect(style).toMatch(/\[data-testid=['"]open-release['"]\]/);
		expect(style).toMatch(/\[data-testid=['"]new-request['"]\]/);
		const rule = style.slice(style.indexOf('[data-testid='), style.indexOf('}', style.indexOf('[data-testid=')) + 1);
		expect(rule).toMatch(/border:\s*1px solid/);
		expect(rule).toMatch(/background:\s*var\(--color-accent\)/);
		expect(rule).toMatch(/padding:/);
	});

	it('does not widen the global .workbench-page/.report-page button rule', () => {
		const appCss = readFileSync(fileURLToPath(new URL('../../app.css', import.meta.url)), 'utf8');
		expect(appCss).toContain('.workbench-page :where(button, a.btn),\n.report-page :where(button, a.btn) {');
	});
});
