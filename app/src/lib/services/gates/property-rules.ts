/** Property gates (ontologist STORY-493), after Ontology Development 101 (Noy & McGuinness) §5 and §6. Advisory only, pure over
 *  the shared `schemaStore` copy (no extra requests). */
import type { FetchedSchema } from '../sparql-connector';
import type { Gate, GateFinding } from './types';

const localName = (iri: string) => iri.split(/[#/]/).pop() ?? iri;
const words = (name: string): string[] =>
	name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(/[\s_-]+/).filter(Boolean).map((w) => w.toLowerCase());

const finding = (gateId: string, elementIri: string, message: string): GateFinding => ({
	gateId,
	stage: 'ontology',
	severity: 'info',
	elementIri,
	message
});

const classLabel = (schema: FetchedSchema, iri: string) => schema.classes.find((c) => c.iri === iri)?.label ?? localName(iri);

const allProperties = (schema: FetchedSchema) => [...schema.datatypeProperties, ...schema.objectProperties];

export const relationRepeatsClassGate: Gate = {
	id: 'relation-repeats-class',
	stage: 'ontology',
	run: (schema) =>
		allProperties(schema).flatMap((p) => {
			if (!p.domain || p.generatedReverseOf) return [];
			const cls = words(classLabel(schema, p.domain));
			const prop = words(p.label || localName(p.iri));
			const repeats = cls.length > 0 && prop.length > cls.length && cls.every((w, i) => prop[i] === w);
			return repeats
				? [
						finding(
							'relation-repeats-class',
							p.iri,
							`Property "${p.label}" repeats the name of its class "${classLabel(schema, p.domain)}". The class already says whose property it is, so rename it without the class name.`
						)
					]
				: [];
		})
};

/** `hasX` versus `xOf`: the two styles for naming a relation and its reverse. */
export const relationStyleMixGate: Gate = {
	id: 'relation-style-mix',
	stage: 'ontology',
	run: (schema) => {
		const styles = new Map<string, { has: string[]; of: string[] }>();
		for (const p of schema.objectProperties) {
			if (!p.domain || p.generatedReverseOf) continue;
			const w = words(p.label || localName(p.iri));
			if (w.length < 2) continue;
			const entry = styles.get(p.domain) ?? { has: [], of: [] };
			if (w[0] === 'has') entry.has.push(p.label);
			else if (w[w.length - 1] === 'of') entry.of.push(p.label);
			styles.set(p.domain, entry);
		}
		return [...styles]
			.filter(([, s]) => s.has.length > 0 && s.of.length > 0)
			.map(([domain, s]) =>
				finding(
					'relation-style-mix',
					domain,
					`Class "${classLabel(schema, domain)}" mixes "has…" relations (${s.has.join(', ')}) and "…Of" relations (${s.of.join(', ')}). Pick one style per direction and use it everywhere.`
				)
			);
	}
};

/** A property with no `rdfs:domain` and no shape that uses it. Generic relations have no domain by design, so they
 *  are judged by the shapes alone; without loaded shapes a domain-less property is not judged at all. */
export const unusedPropertyGate: Gate = {
	id: 'unused-property',
	stage: 'ontology',
	run: (schema) => {
		if (!schema.shapes) return [];
		const used = new Set(schema.shapes.flatMap((s) => s.paths));
		return allProperties(schema)
			.filter((p) => !p.domain && !p.generatedReverseOf && !used.has(p.iri))
			.map((p) =>
				finding(
					'unused-property',
					p.iri,
					`Property "${p.label}" has no domain and no shape uses it, so no class carries it. Attach it to a class, or delete it.`
				)
			);
	}
};

export const PROPERTY_RULE_GATES: Gate[] = [relationRepeatsClassGate, relationStyleMixGate, unusedPropertyGate];
