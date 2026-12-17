import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { docSections } from '#lib/content/docs/manifest.js';

/** /governance must point to the pipeline-governance guide near its <h1> (STORY-659), the same
 *  `useOpenDocumentation`/`provideOpenDocumentation` context other Ontology-pipeline pages use (e.g.
 *  `+layout.svelte`'s own `onOpenGuide={() => openDocumentation('pipeline-quick-start')}`). `governance`
 *  is not a pipeline `StageId`, so this goes through the context directly rather than `STAGE_GUIDES`,
 *  which is strictly typed to the six pipeline stages and could not take an extra key. */
const source = readFileSync(fileURLToPath(new URL('./+page.svelte', import.meta.url)), 'utf8');

describe('governance page documentation link (STORY-659)', () => {
	it('points at a section that exists in the documentation manifest', () => {
		expect(docSections.some((s) => s.id === 'pipeline-governance')).toBe(true);
	});

	it('uses the shared documentation context, not an ad-hoc mechanism', () => {
		expect(source).toContain("useOpenDocumentation } from '#lib/utils/documentation-context.js'");
		expect(source).toContain('useOpenDocumentation()');
	});

	it('renders a trigger near the title that opens the pipeline-governance section', () => {
		const afterTitle = source.slice(source.indexOf('<h1>Governance</h1>'));
		expect(afterTitle.slice(0, 400)).toMatch(/openDocumentation\(['"]pipeline-governance['"]\)/);
	});
});
