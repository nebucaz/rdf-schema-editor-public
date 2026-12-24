import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * vocabulary-integration STORY-701: `makeNodeData` resolves a linked class's displayed name and
 * concept description via `resolveClassDisplay` (STORY-697), using the concepts loaded by STORY-700
 * and the active Workspace's preferred language (STORY-698). A source-text guard, mirroring the
 * project's established pattern for +page.svelte (no precedent for mounting it directly — see
 * taxonomy-namespace-switcher-placement.spec.ts, load-concepts-unconditionally.spec.ts).
 */
const source = readFileSync(fileURLToPath(new URL('./+page.svelte', import.meta.url)), 'utf8');

function functionBody(fnSignature: string, nextFnSignature: string): string {
	const start = source.indexOf(fnSignature);
	expect(start, `expected to find "${fnSignature}"`).toBeGreaterThanOrEqual(0);
	const end = source.indexOf(nextFnSignature, start);
	expect(end, `expected to find "${nextFnSignature}" after "${fnSignature}"`).toBeGreaterThan(start);
	return source.slice(start, end);
}

describe('+page.svelte resolves a linked class display via resolveClassDisplay (STORY-701)', () => {
	it('imports resolveClassDisplay from the pure resolver module', () => {
		expect(source).toMatch(/import\s*\{\s*resolveClassDisplay\s*\}\s*from\s*'#lib\/services\/class-display\.js'/);
	});

	it('derives the active Workspace\'s preferred language from workspaceStore', () => {
		expect(source).toMatch(
			/workspaceStore\.workspaces\.find\(\s*\(?ws\)?\s*=>\s*ws\.iri\s*===\s*activeWorkspaceIri\)\?\.preferredLanguage/
		);
	});

	it('calls resolveClassDisplay inside makeNodeData, keyed off the resolved linked concept', () => {
		const body = functionBody('function makeNodeData(', 'function updateNodeData(');
		expect(body).toContain('resolveClassDisplay(');
		// Built from the IRI makeNodeData already resolves via lastClassConcepts.
		expect(body).toContain('lastClassConcepts.get(classIriValue)');
	});

	it('returns the resolved displayName as the node\'s name, and the resolved conceptDescription', () => {
		const body = functionBody('function makeNodeData(', 'function updateNodeData(');
		expect(body).toMatch(/name:\s*\w*[Rr]esolved\w*\.displayName/);
		expect(body).toMatch(/conceptDescription:\s*\w*[Rr]esolved\w*\.conceptDescription/);
	});
});
