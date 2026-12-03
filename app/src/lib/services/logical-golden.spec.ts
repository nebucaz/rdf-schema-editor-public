import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { nodeKindAllows, type NodeKindName } from './shape-facets';

// Shared with the Go suite (logical_test.go, TestLogical_Golden): the node-kind rule the inner shapes of sh:not/and/xone use.
const golden = JSON.parse(
	readFileSync(fileURLToPath(new URL('../../../../backend/testdata/golden/logical-constraints.json', import.meta.url)), 'utf8')
) as { nodeKind: { kind: NodeKindName; value: 'iri' | 'literal' | 'blank'; allowed: boolean }[]; cases: { name: string }[] };

describe('logical constraint golden vectors shared with the Go backend', () => {
	it('has vectors', () => expect(golden.cases.length).toBeGreaterThan(4));
	for (const v of golden.nodeKind) {
		it(`${v.kind} ${v.value}`, () => expect(nodeKindAllows(v.kind, v.value)).toBe(v.allowed));
	}
});
