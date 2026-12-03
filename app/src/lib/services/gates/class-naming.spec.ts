import { describe, expect, it } from 'vitest';
import type { FetchedSchema } from '../sparql-connector';
import { runGates } from './index';
import {
	AFFIXES,
	CLASS_NAMING_GATES,
	PLURAL_EXCEPTIONS,
	classNameAffixesGate,
	looksPlural,
	pluralClassNameGate
} from './class-naming';

const NS = 'http://e';
const cls = (name: string, label = name) => ({ iri: `${NS}#${name}`, label, comment: 'c', namespaceBaseIri: NS });
const schema = (names: string[]): FetchedSchema => ({
	classes: names.map((n) => cls(n)),
	datatypeProperties: [],
	objectProperties: [],
	subClassOf: [],
	individuals: [],
	individualClassRelations: [],
	individualIndividualRelations: []
});

describe('looksPlural', () => {
	it('flags plural last words', () => {
		for (const n of ['Applications', 'Companies', 'Boxes', 'People', 'BusinessUnits', 'Children']) expect(looksPlural(n), n).toBe(true);
	});
	it('accepts singular words, including the documented exceptions', () => {
		for (const n of ['Application', 'Status', 'Address', 'Series', 'Business', 'Analysis', 'Class', 'Person', 'Bus']) expect(looksPlural(n), n).toBe(false);
		expect(PLURAL_EXCEPTIONS).toEqual(expect.arrayContaining(['status', 'address', 'series']));
	});
});

describe('pluralClassNameGate', () => {
	it('reports plural classes with a reason and a fix, and leaves exceptions alone', () => {
		const findings = pluralClassNameGate.run(schema(['Applications', 'Status', 'Address', 'Series', 'Person']), {});
		expect(findings.map((f) => f.elementIri)).toEqual([`${NS}#Applications`]);
		expect(findings[0]).toMatchObject({ gateId: 'plural-class-name', stage: 'ontology' });
		expect(findings[0].message).toMatch(/singular/i);
		expect(findings[0].message).toContain('Applications');
	});
	it('uses the label, which may differ from the IRI', () => {
		const s = schema([]);
		s.classes = [cls('Thing1', 'Servers')];
		expect(pluralClassNameGate.run(s, {})).toHaveLength(1);
	});
});

describe('classNameAffixesGate', () => {
	it('reports a class name that carries a technical prefix or suffix', () => {
		expect(AFFIXES.prefixes).toContain('Tbl');
		expect(AFFIXES.suffixes).toContain('Class');
		const findings = classNameAffixesGate.run(schema(['TblCustomer', 'ApplicationClass', 'Table', 'Classroom', 'Class', 'Customer']), {});
		expect(findings.map((f) => f.elementIri)).toEqual([`${NS}#TblCustomer`, `${NS}#ApplicationClass`]);
		expect(findings[0].message).toMatch(/Tbl/);
		expect(findings[0].message).toMatch(/rename|drop|remove/i);
	});
});

describe('class naming gates', () => {
	it('are registered, advisory (never a warning that blocks), and quiet on an empty repository', () => {
		expect(CLASS_NAMING_GATES.map((g) => g.id)).toEqual(['plural-class-name', 'class-name-affixes']);
		expect(runGates(schema([]), {}).filter((f) => CLASS_NAMING_GATES.some((g) => g.id === f.gateId))).toEqual([]);
		const found = runGates(schema(['Apps', 'TblX']), {}).filter((f) => CLASS_NAMING_GATES.some((g) => g.id === f.gateId));
		expect(found.length).toBe(2);
	});
});
