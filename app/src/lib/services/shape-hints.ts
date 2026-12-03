/**
 * Shape hints (ontologist STORY-508) and the verbatim list of constructs this app has no sentence for (STORY-507).
 * `sh:name`, `sh:description` and `sh:order` are read-only here; authoring them is a follow-up. Pure: the connector
 * runs the query, this file knows which predicates are covered and how to read the rest.
 */
import { REQUIRED_FOR_SUBCLASSES_PREDICATE_IRI } from '#lib/utils/iri.js';

const SH = 'http://www.w3.org/ns/shacl#';
const RDF = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#';
const RDFS = 'http://www.w3.org/2000/01/rdf-schema#';

/** Predicates of a property shape the editor shows in its own fields or sentence; everything else is listed verbatim. */
export const COVERED_SHAPE_PREDICATES: readonly string[] = [
	`${RDF}type`,
	`${RDFS}label`,
	`${RDFS}comment`,
	...['path', 'minCount', 'maxCount', 'datatype', 'class', 'severity', 'in', 'nodeKind', 'minLength', 'maxLength', 'pattern', 'flags', 'languageIn', 'minInclusive', 'maxInclusive', 'minExclusive', 'maxExclusive', 'name', 'description', 'order'].map((l) => SH + l),
	REQUIRED_FOR_SUBCLASSES_PREDICATE_IRI
];

export interface ShapeHints {
	name?: string;
	description?: string;
	/** `sh:order`: a number; attributes sort by it. */
	order?: number;
}

export interface ShapeExtras extends ShapeHints {
	unsupported: { predicate: string; value: string }[];
}

/** `sh:equals`-style text for a predicate IRI (the common prefixes), the full IRI otherwise. */
export function predicateLabel(iri: string): string {
	for (const [prefix, ns] of [['sh', SH], ['rdf', RDF], ['rdfs', RDFS], ['owl', 'http://www.w3.org/2002/07/owl#'], ['xsd', 'http://www.w3.org/2001/XMLSchema#']] as const) {
		if (iri.startsWith(ns)) return `${prefix}:${iri.slice(ns.length)}`;
	}
	return `<${iri}>`;
}

interface Term {
	type?: string;
	value: string;
}

/** The hints and the verbatim leftovers from `?p ?o` rows of one property shape. Nested nodes show as `(nested)`. */
export function extrasFromRows(rows: { p: Term; o: Term }[]): ShapeExtras {
	const extras: ShapeExtras = { unsupported: [] };
	const seen = new Set<string>();
	for (const { p, o } of rows) {
		if (p.value === `${SH}name`) extras.name ??= o.value;
		else if (p.value === `${SH}description`) extras.description ??= o.value;
		else if (p.value === `${SH}order`) {
			const n = Number(o.value);
			if (Number.isFinite(n)) extras.order ??= n;
		} else if (!COVERED_SHAPE_PREDICATES.includes(p.value)) {
			const value = o.type === 'bnode' ? '(nested)' : o.type === 'uri' ? `<${o.value}>` : `"${o.value}"`;
			const key = `${p.value} ${value}`;
			if (seen.has(key)) continue;
			seen.add(key);
			extras.unsupported.push({ predicate: predicateLabel(p.value), value });
		}
	}
	extras.unsupported.sort((a, b) => `${a.predicate} ${a.value}`.localeCompare(`${b.predicate} ${b.value}`));
	return extras;
}

/**
 * Attributes with an `order` come first, by order then label; the rest keep their incoming order after them, so a
 * model without any `sh:order` is untouched.
 */
export function sortByOrder<T extends { name: string; order?: number }>(items: T[]): T[] {
	const ordered = items.filter((i) => i.order !== undefined).sort((a, b) => a.order! - b.order! || a.name.localeCompare(b.name));
	return [...ordered, ...items.filter((i) => i.order === undefined)];
}
