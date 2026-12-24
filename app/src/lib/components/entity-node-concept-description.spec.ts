import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * vocabulary-integration STORY-701: EntityNode.svelte renders the resolved concept definition
 * alongside the class's own (unchanged) comment. A source-text guard: EntityNode.svelte is a custom
 * Svelte Flow node — `Handle` throws "Handle must be used within a Custom Node component" unless
 * mounted inside a live `<SvelteFlow>`/`<SvelteFlowProvider>` instance, and no node/edge component in
 * this codebase is mounted directly in a test (confirmed: none of EntityNode/ExternalClassNode/
 * IndividualNode/NoteNode/RelationEdge/... has a `.svelte.spec.ts`) — so this mirrors the project's
 * established source-text-guard pattern for untestable-by-mount files (see
 * routes/taxonomy-namespace-switcher-placement.spec.ts, routes/load-concepts-unconditionally.spec.ts).
 */
const source = readFileSync(fileURLToPath(new URL('./EntityNode.svelte', import.meta.url)), 'utf8');

describe('EntityNode.svelte concept-description paragraph (STORY-701)', () => {
	it('declares conceptDescription?: string on EntityNodeData', () => {
		expect(source).toMatch(/conceptDescription\?:\s*string/);
	});

	it('renders the own-description paragraph unchanged, gated on showDescriptions && data.description', () => {
		expect(source).toContain('{#if showDescriptions && data.description}');
		expect(source).toContain('<p class="description">{data.description}</p>');
	});

	it('renders a new, independently-gated paragraph for the resolved concept description', () => {
		expect(source).toContain('{#if showDescriptions && data.conceptDescription}');
		expect(source).toContain('<p class="concept-description">{data.conceptDescription}</p>');
	});

	it('places the concept-description block immediately after the own-description block, so both can show at once', () => {
		const ownIdx = source.indexOf('<p class="description">{data.description}</p>');
		const conceptIdx = source.indexOf('<p class="concept-description">{data.conceptDescription}</p>');
		expect(ownIdx).toBeGreaterThan(-1);
		expect(conceptIdx).toBeGreaterThan(ownIdx);
	});

	it('does not key the no-descriptions title tooltip to the concept description', () => {
		expect(source).toContain('title={!showDescriptions && data.description ? data.description : undefined}');
	});
});
