/** Class hierarchy gates (ontologist STORY-491), after Ontology Development 101 (Noy & McGuinness) §4.1 and §4.3.
 *  Advisory only: they read the asserted `rdfs:subClassOf` links and never block a save. */
import { ATTRIBUTED_RELATIONSHIP_IRI } from '#lib/utils/iri.js';
import type { FetchedSchema } from '../sparql-connector';
import type { Gate, GateFinding } from './types';

/** A class with more direct subclasses than this is a candidate for an intermediate level (info). Adjustable. */
export const MAX_DIRECT_SUBCLASSES = 12;

const nameOf = (schema: FetchedSchema, iri: string): string =>
	schema.classes.find((c) => c.iri === iri)?.label ?? iri.split(/[#/]/).pop() ?? iri;

/** Direct subclasses and parents per class, leaving out the association marker class and the association classes
 *  (they hang under the marker, and their links express relationships, not taxonomy). */
function hierarchy(schema: FetchedSchema) {
	const associations = new Set(schema.subClassOf.filter((s) => s.super === ATTRIBUTED_RELATIONSHIP_IRI).map((s) => s.sub));
	const known = new Set(schema.classes.map((c) => c.iri));
	const children = new Map<string, string[]>();
	const parents = new Map<string, string[]>();
	for (const { sub, super: sup } of schema.subClassOf) {
		if (sup === ATTRIBUTED_RELATIONSHIP_IRI || sub === ATTRIBUTED_RELATIONSHIP_IRI) continue;
		if (associations.has(sub) || associations.has(sup) || !known.has(sub) || !known.has(sup) || sub === sup) continue;
		if (!children.get(sup)?.includes(sub)) children.set(sup, [...(children.get(sup) ?? []), sub]);
		if (!parents.get(sub)?.includes(sup)) parents.set(sub, [...(parents.get(sub) ?? []), sup]);
	}
	return { children, parents };
}

const finding = (gateId: string, severity: GateFinding['severity'], elementIri: string, message: string): GateFinding => ({
	gateId,
	stage: 'ontology',
	severity,
	elementIri,
	message
});

export const singleSubclassGate: Gate = {
	id: 'single-subclass',
	stage: 'ontology',
	run: (schema) => {
		const { children } = hierarchy(schema);
		return [...children]
			.filter(([, kids]) => kids.length === 1)
			.map(([parent, kids]) =>
				finding(
					'single-subclass',
					'info',
					parent,
					`Class "${nameOf(schema, parent)}" has only one subclass, "${nameOf(schema, kids[0])}". Add the missing sibling, or merge the two classes if nothing sets them apart.`
				)
			);
	}
};

export const tooManySiblingsGate: Gate = {
	id: 'too-many-siblings',
	stage: 'ontology',
	run: (schema) => {
		const { children } = hierarchy(schema);
		return [...children]
			.filter(([, kids]) => kids.length > MAX_DIRECT_SUBCLASSES)
			.map(([parent, kids]) =>
				finding(
					'too-many-siblings',
					'info',
					parent,
					`Class "${nameOf(schema, parent)}" has ${kids.length} direct subclasses (more than ${MAX_DIRECT_SUBCLASSES}). Consider grouping some of them under an intermediate class.`
				)
			);
	}
};

export const multipleParentsGate: Gate = {
	id: 'multiple-parents',
	stage: 'ontology',
	run: (schema) => {
		const { parents } = hierarchy(schema);
		return [...parents]
			.filter(([, sups]) => sups.length > 1)
			.map(([child, sups]) =>
				finding(
					'multiple-parents',
					'info',
					child,
					`Class "${nameOf(schema, child)}" has ${sups.length} parent classes (${sups.map((p) => `"${nameOf(schema, p)}"`).join(', ')}). That is allowed, but check that each parent is a real "is a" and that the parents do not overlap.`
				)
			);
	}
};

export const CLASS_HIERARCHY_GATES: Gate[] = [singleSubclassGate, tooManySiblingsGate, multipleParentsGate];
