import { describe, expect, it } from 'vitest';
import type { FetchedSchema } from '../sparql-connector';
import { runGates } from './index';
import { PROPERTY_RULE_GATES, relationRepeatsClassGate, relationStyleMixGate, unusedPropertyGate } from './property-rules';

const NS = 'http://e';
const iri = (n: string) => `${NS}#${n}`;
const cls = (name: string) => ({ iri: iri(name), label: name, comment: 'c', namespaceBaseIri: NS });
const prop = (name: string, domain: string) => ({
	iri: iri(name),
	label: name,
	domain: domain ? iri(domain) : '',
	range: 'http://www.w3.org/2001/XMLSchema#string',
	namespaceBaseIri: NS,
	required: false,
	repeatable: false
});
const rel = (name: string, domain: string, relationKind: 'specific' | 'generic' = 'specific') => ({ ...prop(name, domain), relationKind });
const base = (over: Partial<FetchedSchema>): FetchedSchema => ({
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

describe('relationRepeatsClassGate', () => {
	it('flags a property whose name starts with its domain class name', () => {
		const s = base({
			classes: [cls('Person'), cls('Application')],
			datatypeProperties: [prop('personName', 'Person'), prop('name', 'Person'), prop('personality', 'Person')],
			objectProperties: [rel('applicationOwns', 'Application'), rel('owns', 'Application')]
		});
		const findings = relationRepeatsClassGate.run(s, {});
		expect(ids(findings)).toEqual([iri('personName'), iri('applicationOwns')]);
		expect(findings[0].message).toContain('Person');
		expect(findings[0].message).toMatch(/rename|drop/i);
	});
});

describe('relationStyleMixGate', () => {
	it('reports hasX and xOf on one class as one finding', () => {
		const s = base({
			classes: [cls('A'), cls('B')],
			objectProperties: [rel('hasOwner', 'A'), rel('partOf', 'A'), rel('hasPart', 'A'), rel('hasX', 'B'), rel('hasY', 'B')]
		});
		const findings = relationStyleMixGate.run(s, {});
		expect(ids(findings)).toEqual([iri('A')]);
		expect(findings[0].severity).toBe('info');
	});
});

describe('unusedPropertyGate', () => {
	it('flags a property with no domain and no shape', () => {
		const s = base({
			classes: [cls('A')],
			datatypeProperties: [prop('orphan', ''), prop('ok', 'A')],
			objectProperties: [rel('relatesTo', '', 'generic'), rel('used', '', 'generic')],
			shapes: [{ iri: iri('AShape'), targetClassIri: iri('A'), paths: [iri('used')], namespaceBaseIri: NS }]
		});
		expect(ids(unusedPropertyGate.run(s, {}))).toEqual([iri('orphan'), iri('relatesTo')]);
	});
	it('does not judge a domain-less property when shapes are not loaded, nor a generated reverse', () => {
		const s = base({ datatypeProperties: [prop('orphan', '')], objectProperties: [{ ...rel('r', ''), generatedReverseOf: iri('x') }] });
		expect(unusedPropertyGate.run(s, {})).toEqual([]);
	});
});

describe('property gates', () => {
	it('are registered and quiet on an empty repository', () => {
		expect(PROPERTY_RULE_GATES.map((g) => g.id)).toEqual(['relation-repeats-class', 'relation-style-mix', 'unused-property']);
		expect(runGates(base({}), {}).filter((f) => PROPERTY_RULE_GATES.some((g) => g.id === f.gateId))).toEqual([]);
	});
});
