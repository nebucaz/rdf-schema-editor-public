import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** `VocabularyNamespaceSwitcher` moves out of the page header into `VocabularyConceptsTab`'s filter
 *  row (STORY-661) — this is a source-text guard, mirroring the project's existing pattern for
 *  route-level markup checks (no precedent for mounting +page.svelte directly: it depends on the
 *  sparqlConnector singleton and $app/state). */
const source = readFileSync(fileURLToPath(new URL('./+page.svelte', import.meta.url)), 'utf8');

describe('vocabulary page namespace switcher placement (STORY-661)', () => {
	it('no longer imports or renders VocabularyNamespaceSwitcher directly', () => {
		expect(source).not.toContain('VocabularyNamespaceSwitcher');
	});

	it('still renders Import, Export and the Share link in the header', () => {
		const header = source.slice(source.indexOf('<header>'), source.indexOf('</header>'));
		expect(header).toContain('data-testid="import-vocabulary"');
		expect(header).toContain('data-testid="export-vocabulary"');
		expect(header).toContain('<CopyLinkButton');
	});

	it('passes the page-level namespace state and switch handler down to VocabularyConceptsTab, not a tab-local copy', () => {
		const call = source.slice(source.indexOf('<VocabularyConceptsTab'), source.indexOf('/>', source.indexOf('<VocabularyConceptsTab')));
		expect(call).toMatch(/namespaces=\{vocabNamespaces\}/);
		expect(call).toMatch(/activeNamespace=\{core\}/);
		expect(call).toMatch(/onSwitchNamespace=\{switchNamespace\}/);
	});
});
