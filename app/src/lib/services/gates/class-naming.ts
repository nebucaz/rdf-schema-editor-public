/** Class naming gates (ontologist STORY-492), after Ontology Development 101 (Noy & McGuinness) §6. Advisory only.
 *  Mint-time casing is already enforced (`pascalCase`), so it is not repeated here. */
import type { FetchedSchema } from '../sparql-connector';
import type { Gate, GateFinding } from './types';

/** Singular words that end like a plural; the plural heuristic never fires on them (matched on the last word, lower case). */
export const PLURAL_EXCEPTIONS = [
	'status', 'address', 'series', 'species', 'business', 'class', 'process', 'access', 'alias', 'atlas', 'bias', 'canvas',
	'gas', 'news', 'analysis', 'basis', 'bus', 'campus', 'census', 'consensus', 'corpus', 'focus', 'lens', 'radius', 'virus',
	'axis', 'thesaurus', 'glossary', 'ontology', 'taxonomy', 'physics', 'mathematics', 'metadata', 'data'
];

/** Irregular plurals the suffix rule cannot see. */
const IRREGULAR_PLURALS = ['people', 'children', 'men', 'women', 'persons', 'criteria', 'phenomena', 'indices', 'matrices', 'mice', 'feet', 'teeth'];

/** Technical prefixes and suffixes that do not belong in a class name. The name is only flagged when the affix is a whole
 *  word of it (`TblCustomer`, `ApplicationClass`) and something remains once it is removed (`Table`, `Class`, `Classroom` are fine). */
export const AFFIXES = {
	prefixes: ['Tbl', 'Class', 'Cls', 'Obj', 'Entity', 'Table', 'Type'],
	suffixes: ['Class', 'Cls', 'Tbl', 'Table', 'Entity', 'Obj', 'Object']
};

/** The words of a label or local name: split on spaces, `_`, `-` and camelCase boundaries. */
const words = (name: string): string[] => name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(/[\s_-]+/).filter(Boolean);

/** A simple English heuristic on the last word of the name: not a proof, which is why the gate is advisory. */
export function looksPlural(name: string): boolean {
	const last = words(name).pop()?.toLowerCase();
	if (!last || last.length < 3) return false;
	if (PLURAL_EXCEPTIONS.includes(last)) return false;
	if (IRREGULAR_PLURALS.includes(last)) return true;
	if (last.endsWith('ies')) return true;
	if (/(s|x|z|ch|sh)es$/.test(last)) return true;
	if (last.endsWith('s')) return !/(ss|us|is|os)$/.test(last);
	return false;
}

const finding = (gateId: string, elementIri: string, message: string): GateFinding => ({
	gateId,
	stage: 'ontology',
	severity: 'info',
	elementIri,
	message
});

const nameOf = (c: FetchedSchema['classes'][number]): string => c.label || c.iri.split(/[#/]/).pop() || c.iri;

export const pluralClassNameGate: Gate = {
	id: 'plural-class-name',
	stage: 'ontology',
	run: (schema) =>
		schema.classes
			.filter((c) => looksPlural(nameOf(c)))
			.map((c) =>
				finding(
					'plural-class-name',
					c.iri,
					`Class "${nameOf(c)}" looks plural. A class stands for one kind of thing, so name it in the singular (for example "Application", not "Applications"), or ignore this if the name is a singular word that ends in "s".`
				)
			)
};

function affixOf(name: string): string | null {
	const ws = words(name);
	if (ws.length < 2) return null;
	const first = ws[0];
	const last = ws[ws.length - 1];
	if (AFFIXES.prefixes.includes(first)) return first;
	if (AFFIXES.suffixes.includes(last)) return last;
	return null;
}

export const classNameAffixesGate: Gate = {
	id: 'class-name-affixes',
	stage: 'ontology',
	run: (schema) =>
		schema.classes.flatMap((c) => {
			const affix = affixOf(c.iri.split(/[#/]/).pop() ?? nameOf(c)) ?? affixOf(nameOf(c));
			return affix
				? [
						finding(
							'class-name-affixes',
							c.iri,
							`Class "${nameOf(c)}" carries the technical affix "${affix}". Rename it without the affix (the class already is a class), so names stay readable and consistent.`
						)
					]
				: [];
		})
};

export const CLASS_NAMING_GATES: Gate[] = [pluralClassNameGate, classNameAffixesGate];
