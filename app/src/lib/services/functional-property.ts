import type { FetchedSchema } from './sparql-connector';

/** Whether `propIri` is declared `owl:FunctionalProperty` in the loaded schema (ontologist STORY-505). */
export function isFunctionalIn(schema: FetchedSchema | null | undefined, propIri: string): boolean {
	if (!schema) return false;
	return [...schema.datatypeProperties, ...schema.objectProperties].some((p) => p.iri === propIri && p.functional === true);
}

/** A copy of `schema` with the functional flag of `propIri` set or cleared (the flag is left off when false). */
export function withFunctional(schema: FetchedSchema, propIri: string, functional: boolean): FetchedSchema {
	const patch = <T extends { iri: string; functional?: boolean }>(p: T): T => {
		if (p.iri !== propIri) return p;
		const { functional: _old, ...rest } = p;
		return (functional ? { ...rest, functional: true } : rest) as T;
	};
	return {
		...schema,
		datatypeProperties: schema.datatypeProperties.map(patch),
		objectProperties: schema.objectProperties.map(patch)
	};
}
