/** Gates for the OWL axioms the app stores (ontologist STORY-506). Advisory only, and no reasoning: they compare what is
 *  written down. The individual gate needs the `full` schema (individuals), the property gate needs only the `schema` one. */
import type { FetchedSchema } from '../sparql-connector';
import type { Gate, GateFinding } from './types';

const localName = (iri: string) => iri.split(/[#/]/).pop() ?? iri;
const classLabel = (schema: FetchedSchema, iri: string) => schema.classes.find((c) => c.iri === iri)?.label ?? localName(iri);

/** An individual typed with two classes that are declared `owl:disjointWith` one another. Only the asserted `rdf:type`
 *  pairs are compared: a subclass of a disjoint class is not followed, nothing is inferred. */
export const individualInDisjointClassesGate: Gate = {
	id: 'individual-in-disjoint-classes',
	stage: 'knowledgeGraph',
	needs: 'full',
	run: (schema) => {
		if (!schema.disjointWith?.length) return [];
		const pairs = new Set(schema.disjointWith.flatMap((d) => [`${d.a}\n${d.b}`, `${d.b}\n${d.a}`]));
		const typesByIndividual = new Map<string, Set<string>>();
		for (const i of schema.individuals) {
			const types = typesByIndividual.get(i.iri) ?? new Set<string>();
			types.add(i.classIri);
			typesByIndividual.set(i.iri, types);
		}
		const labelOf = new Map(schema.individuals.map((i) => [i.iri, i.label]));
		const findings: GateFinding[] = [];
		for (const [individualIri, types] of typesByIndividual) {
			const list = [...types];
			for (let x = 0; x < list.length; x++) {
				for (let y = x + 1; y < list.length; y++) {
					if (!pairs.has(`${list[x]}\n${list[y]}`)) continue;
					findings.push({
						gateId: 'individual-in-disjoint-classes',
						stage: 'knowledgeGraph',
						severity: 'warning',
						elementIri: individualIri,
						message: `"${labelOf.get(individualIri) ?? localName(individualIri)}" is typed with both "${classLabel(schema, list[x])}" and "${classLabel(schema, list[y])}", which are declared disjoint. Remove one of the types, or drop the disjointness.`
					});
				}
			}
		}
		return findings;
	}
};

/** `owl:FunctionalProperty` and `sh:maxCount 1` say the same thing, one for people and one for the validator. A
 *  functional property whose shape allows more is a warning. The reverse (maxCount 1 without the axiom) is info, and only
 *  reported once some property declares the axiom, so a model that does not use it stays quiet. */
export const functionalMaxCountMismatchGate: Gate = {
	id: 'functional-maxcount-mismatch',
	stage: 'ontology',
	run: (schema) => {
		const properties = [...schema.datatypeProperties, ...schema.objectProperties];
		const axiomInUse = properties.some((p) => p.functional);
		const findings: GateFinding[] = [];
		for (const p of properties) {
			if (p.functional && p.maxCount !== 1) {
				findings.push({
					gateId: 'functional-maxcount-mismatch',
					stage: 'ontology',
					severity: 'warning',
					elementIri: p.iri,
					message: `Property "${p.label}" is declared functional, but its shape does not say sh:maxCount 1, so the validator allows several values. Turn Repeatable off.`
				});
			} else if (axiomInUse && !p.functional && p.maxCount === 1) {
				findings.push({
					gateId: 'functional-maxcount-mismatch',
					stage: 'ontology',
					severity: 'info',
					elementIri: p.iri,
					message: `Property "${p.label}" has sh:maxCount 1 but is not declared functional, unlike other properties here. Tick "At most one value" if that is what it means.`
				});
			}
		}
		return findings;
	}
};

export const OWL_AXIOM_GATES: Gate[] = [individualInDisjointClassesGate, functionalMaxCountMismatchGate];
