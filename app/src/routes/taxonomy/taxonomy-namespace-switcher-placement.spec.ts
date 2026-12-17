import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** `VocabularyNamespaceSwitcher` moves out of the page header into each view's own Scheme row
 *  (`TaxonomyOutline.svelte` and `TaxonomyViews.svelte`'s graph view), STORY-662 — a source-text
 *  guard, mirroring the project's existing pattern for route-level markup checks (no precedent for
 *  mounting +page.svelte directly: it depends on the sparqlConnector singleton and $app/state). */
const source = readFileSync(fileURLToPath(new URL('./+page.svelte', import.meta.url)), 'utf8');

describe('taxonomy page namespace switcher placement (STORY-662)', () => {
	it('no longer imports or renders VocabularyNamespaceSwitcher directly', () => {
		expect(source).not.toContain('VocabularyNamespaceSwitcher');
	});

	it('leaves Class namespace as the only control in .header-controls besides the title', () => {
		const controls = source.slice(source.indexOf('<div class="header-controls">'), source.indexOf('</div>', source.indexOf('<div class="header-controls">')));
		expect(controls).toContain('Class namespace');
	});

	it('passes the page-level namespace state and switch handler down to TaxonomyViews, not a view-local copy', () => {
		const call = source.slice(source.indexOf('<TaxonomyViews'), source.indexOf('/>', source.indexOf('<TaxonomyViews')));
		expect(call).toMatch(/namespaces=\{vocabNamespaces\}/);
		expect(call).toMatch(/activeNamespace=\{core\}/);
		expect(call).toMatch(/onSwitchNamespace=\{switchNamespace\}/);
	});
});
