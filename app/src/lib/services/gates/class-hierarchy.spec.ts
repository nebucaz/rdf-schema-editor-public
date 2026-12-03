import { describe, expect, it } from 'vitest';
import { ATTRIBUTED_RELATIONSHIP_IRI } from '#lib/utils/iri.js';
import type { FetchedSchema } from '../sparql-connector';
import { runGates } from './index';
import {
	CLASS_HIERARCHY_GATES,
	MAX_DIRECT_SUBCLASSES,
	multipleParentsGate,
	singleSubclassGate,
	tooManySiblingsGate
} from './class-hierarchy';

const NS = 'http://e';
const iri = (n: string) => `${NS}#${n}`;
const cls = (name: string) => ({ iri: iri(name), label: name, comment: 'c', namespaceBaseIri: NS });
const sub = (child: string, parent: string) => ({ sub: iri(child), super: parent.startsWith('http') ? parent : iri(parent), namespaceBaseIri: NS });
const schema = (over: Partial<FetchedSchema> = {}): FetchedSchema => ({
	classes: [],
	datatypeProperties: [],
	objectProperties: [],
	subClassOf: [],
	individuals: [],
	individualClassRelations: [],
	individualIndividualRelations: [],
	...over
});
const ids = (f: { elementIri: string }[]) => f.map((x) => x.elementIri);

describe('singleSubclassGate', () => {
	it('fires on exactly one direct subclass, not on zero or two', () => {
		const s = schema({
			classes: [cls('A'), cls('B'), cls('C'), cls('D'), cls('E'), cls('F')],
			subClassOf: [sub('B', 'A'), sub('D', 'C'), sub('E', 'C')]
		});
		const findings = singleSubclassGate.run(s, {});
		expect(ids(findings)).toEqual([iri('A')]);
		expect(findings[0]).toMatchObject({ gateId: 'single-subclass', stage: 'ontology' });
		expect(findings[0].message).toContain('B');
		expect(findings[0].message).toMatch(/merge|add|sibling/i);
	});

	it('ignores association classes and the marker class', () => {
		const s = schema({
			classes: [cls('A'), cls('Assignment')],
			subClassOf: [sub('Assignment', ATTRIBUTED_RELATIONSHIP_IRI)]
		});
		expect(singleSubclassGate.run(s, {})).toEqual([]);
		const s2 = schema({
			classes: [cls('A'), cls('Assignment'), cls('Plain')],
			subClassOf: [sub('Assignment', ATTRIBUTED_RELATIONSHIP_IRI), sub('Assignment', 'A'), sub('Plain', 'A')]
		});
		expect(ids(singleSubclassGate.run(s2, {}))).toEqual([iri('A')]);
	});
});

describe('tooManySiblingsGate', () => {
	const many = (n: number) => {
		const names = Array.from({ length: n }, (_, i) => `K${i}`);
		return schema({ classes: [cls('P'), ...names.map(cls)], subClassOf: names.map((k) => sub(k, 'P')) });
	};
	it('fires above the exported threshold only, as info', () => {
		expect(MAX_DIRECT_SUBCLASSES).toBe(12);
		expect(tooManySiblingsGate.run(many(MAX_DIRECT_SUBCLASSES), {})).toEqual([]);
		const findings = tooManySiblingsGate.run(many(MAX_DIRECT_SUBCLASSES + 1), {});
		expect(ids(findings)).toEqual([iri('P')]);
		expect(findings[0]).toMatchObject({ gateId: 'too-many-siblings', severity: 'info' });
	});
});

describe('multipleParentsGate', () => {
	it('reports a class with several parents as info', () => {
		const s = schema({ classes: [cls('A'), cls('B'), cls('C')], subClassOf: [sub('C', 'A'), sub('C', 'B')] });
		const findings = multipleParentsGate.run(s, {});
		expect(ids(findings)).toEqual([iri('C')]);
		expect(findings[0].severity).toBe('info');
	});
	it('does not count the association marker as a parent', () => {
		const s = schema({ classes: [cls('A'), cls('C')], subClassOf: [sub('C', 'A'), sub('C', ATTRIBUTED_RELATIONSHIP_IRI)] });
		expect(multipleParentsGate.run(s, {})).toEqual([]);
	});
});

describe('class hierarchy gates', () => {
	it('are registered and never warn; an empty repository reports nothing', () => {
		expect(CLASS_HIERARCHY_GATES.map((g) => g.id)).toEqual(['single-subclass', 'too-many-siblings', 'multiple-parents']);
		expect(runGates(schema(), {}).filter((f) => CLASS_HIERARCHY_GATES.some((g) => g.id === f.gateId))).toEqual([]);
		const s = schema({ classes: [cls('A'), cls('B')], subClassOf: [sub('B', 'A')] });
		const ours = runGates(s, {}).filter((f) => f.gateId === 'single-subclass');
		expect(ours).toHaveLength(1);
		expect(runGates(s, {}).filter((f) => CLASS_HIERARCHY_GATES.some((g) => g.id === f.gateId)).every((f) => f.severity !== 'warning' || f.gateId === 'single-subclass')).toBe(true);
	});
});
