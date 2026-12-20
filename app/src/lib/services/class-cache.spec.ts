import { describe, expect, it } from 'vitest';
import { addClassToSchema } from './individual-cache';
import { addableElementsFromSchema } from './addable-elements';
import type { FetchedSchema } from './sparql-connector';

const empty = { classes: [], datatypeProperties: [], objectProperties: [], subClassOf: [], individuals: [] } as unknown as FetchedSchema;
const cls = { iri: 'http://ns#Bladibla', label: 'Bladibla', comment: null, namespaceBaseIri: 'http://ns' };

describe('addClassToSchema', () => {
	it('adds the class without mutating the input and is idempotent', () => {
		const next = addClassToSchema(empty, cls);
		expect(empty.classes).toHaveLength(0);
		expect(addClassToSchema(next, { ...cls, label: 'B2' }).classes).toEqual([{ ...cls, label: 'B2' }]);
	});

	it('makes the new class show up in the Add Entity lookup', () => {
		const options = addableElementsFromSchema(addClassToSchema(empty, cls));
		expect(options).toEqual([{ iri: cls.iri, label: 'Bladibla', kind: 'class', namespaceBaseIri: cls.namespaceBaseIri }]);
	});
});
