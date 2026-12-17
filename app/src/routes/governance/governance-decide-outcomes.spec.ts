import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** Every Change Request decision outcome — not just "approved" — must leave a Change Log entry
 *  (STORY-657). `+page.svelte`'s `decide()` isn't exported, so this reads the source to check the
 *  wiring calls `recordChange` unconditionally for every outcome, rather than only on approval. The
 *  entry-building logic itself is unit-tested in `change-request.spec.ts`. */
const source = readFileSync(fileURLToPath(new URL('./+page.svelte', import.meta.url)), 'utf8');

describe('governance decide() logs every outcome (STORY-657)', () => {
	it('imports a builder for each outcome', () => {
		for (const name of ['approvedRequestEntry', 'rejectedRequestEntry', 'returnedRequestEntry', 'scopeChangeRequestEntry']) {
			expect(source).toContain(name);
		}
	});

	it('calls recordChange from decide() without gating it on outcome === "approved"', () => {
		const decideBody = source.slice(source.indexOf('const decide ='), source.indexOf('\n\n', source.indexOf('const decide =')));
		expect(decideBody).toContain('recordChange(');
		expect(decideBody).not.toContain("outcome === 'approved'");
	});
});
