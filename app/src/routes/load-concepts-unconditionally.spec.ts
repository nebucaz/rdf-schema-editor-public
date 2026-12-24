import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

/**
 * vocabulary-integration STORY-700: concepts must be available for every node on initial render, not
 * only while an Add/Edit Entity dialog is open. A source-text guard, mirroring the project's existing
 * pattern for route-level checks (no precedent for mounting +page.svelte directly: it depends on the
 * sparqlConnector singleton and $app/state — see taxonomy-namespace-switcher-placement.spec.ts).
 */
const source = readFileSync(fileURLToPath(new URL('./+page.svelte', import.meta.url)), 'utf8');

function functionBody(fnSignature: string, nextFnSignature: string): string {
	const start = source.indexOf(fnSignature);
	expect(start, `expected to find "${fnSignature}"`).toBeGreaterThanOrEqual(0);
	const end = source.indexOf(nextFnSignature, start);
	expect(end, `expected to find "${nextFnSignature}" after "${fnSignature}"`).toBeGreaterThan(start);
	return source.slice(start, end);
}

describe('+page.svelte loads concept data unconditionally on schema load (STORY-700)', () => {
	it('calls loadFormConcepts (or conceptStore.ensureLoaded) from inside loadSchemaFromGraphDB', () => {
		const body = functionBody(
			'async function loadSchemaFromGraphDB(',
			'function openAddNamespaceClasses('
		);
		expect(body).toMatch(/loadFormConcepts\(\)|conceptStore\.ensureLoaded\(\)/);
	});

	it('keeps the existing dialog-gated effect as well (now redundant but harmless)', () => {
		expect(source).toContain(
			'if (showAddEntity || pendingEntityFromConnection !== null || editEntityId !== null) void loadFormConcepts();'
		);
	});
});

describe('concept-store.svelte.ts doc comment reflects the canvas now loading concepts (STORY-700)', () => {
	const conceptStoreSource = readFileSync(
		resolve(fileURLToPath(new URL('.', import.meta.url)), '../lib/stores/concept-store.svelte.ts'),
		'utf8'
	);

	it('no longer claims the canvas badge costs no request from this store', () => {
		expect(conceptStoreSource).not.toContain('so the badge costs no request');
	});
});
