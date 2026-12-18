/** Turns the schema and SKOS vocabulary data a session already loaded through the normal
 *  authenticated `/sparql` path into one bounded grounding text block for the chat assistant
 *  (graph-assistant STORY-006). Pure — no I/O, no new retrieval query, no instance data: this is
 *  the entire "retrieval" step for v1, per the plan's ADR. */
import { extractLocalName } from '#lib/utils/iri.js';
import type { FetchedClass, FetchedProperty, FetchedSchema } from './sparql-connector';
import type { Concept, ConceptScheme } from './skos-concept';
import { conceptTitle, primaryText, schemeDisplayName } from './skos-concept';

/** Fixed character budget the whole output is capped to — roughly ~15k tokens, comfortably inside
 *  every model this app's translation feature already targets. */
export const MAX_CONTEXT_CHARS = 60_000;

/** Reserved so the trailing truncation notice always fits inside MAX_CONTEXT_CHARS once appended. */
const RESERVED_FOR_TRUNCATION_NOTICE = 200;

function displayLabel(iri: string, label: string): string {
	return label || extractLocalName(iri);
}

/** `iri`'s own label when it's a known class, else its IRI local name — used to show a readable
 *  name for a parent class / relation target, whether or not it survived truncation. */
function classLabelOf(classes: FetchedClass[], iri: string): string {
	const found = classes.find((c) => c.iri === iri);
	return found ? displayLabel(found.iri, found.label) : extractLocalName(iri);
}

function cardinalityOf(p: Pick<FetchedProperty, 'required' | 'repeatable'>): string {
	if (p.required && p.repeatable) return 'required, repeatable';
	if (p.required) return 'required';
	if (p.repeatable) return 'repeatable';
	return 'optional';
}

function renderClassBlock(c: FetchedClass, schema: FetchedSchema): string {
	const lines: string[] = [`#### ${displayLabel(c.iri, c.label)} (${extractLocalName(c.iri)})`];
	if (c.comment) lines.push(c.comment);

	const parents = schema.subClassOf.filter((s) => s.sub === c.iri).map((s) => classLabelOf(schema.classes, s.super));
	if (parents.length > 0) lines.push(`Subclass of: ${parents.join(', ')}`);

	const attributes = schema.datatypeProperties.filter((p) => p.domain === c.iri);
	if (attributes.length > 0) {
		lines.push('Attributes:');
		for (const a of attributes) {
			lines.push(`- ${displayLabel(a.iri, a.label)}: ${extractLocalName(a.range)} (${cardinalityOf(a)})`);
		}
	}

	const relations = schema.objectProperties.filter((p) => p.domain === c.iri);
	if (relations.length > 0) {
		lines.push('Relations:');
		for (const r of relations) {
			const target = classLabelOf(schema.classes, r.range);
			lines.push(`- ${displayLabel(r.iri, r.label)} -> ${target} (${cardinalityOf(r)}, ${r.relationKind})`);
		}
	}

	const shape = schema.shapes?.find((s) => s.targetClassIri === c.iri);
	if (shape && shape.paths.length > 0) {
		lines.push(`Shape requires: ${shape.paths.map((p) => extractLocalName(p)).join(', ')}`);
	}

	return lines.join('\n');
}

/** Groups `classes` by `namespaceBaseIri`, preserving first-seen namespace order and each
 *  namespace's own class order. */
function groupByNamespace(classes: FetchedClass[]): Map<string, FetchedClass[]> {
	const grouped = new Map<string, FetchedClass[]>();
	for (const c of classes) {
		const bucket = grouped.get(c.namespaceBaseIri);
		if (bucket) bucket.push(c);
		else grouped.set(c.namespaceBaseIri, [c]);
	}
	return grouped;
}

/** Renders the schema section using only the first `maxClasses` of `schema.classes` (dropping from
 *  the end — whole classes, never mid-entry). */
function renderSchemaSection(schema: FetchedSchema, maxClasses: number): string {
	const kept = schema.classes.slice(0, maxClasses);
	if (kept.length === 0) return 'No classes are defined yet.';

	const lines: string[] = [];
	for (const [namespaceBaseIri, classes] of groupByNamespace(kept)) {
		lines.push(`### Namespace: ${namespaceBaseIri}`);
		for (const c of classes) lines.push(renderClassBlock(c, schema));
	}
	return lines.join('\n\n');
}

/** Renders the vocabulary section (schemes + nested concepts) using only the first `maxConcepts` of
 *  `concepts` (dropping from the end — whole concepts, never mid-entry). Returns `''` when there is
 *  no vocabulary namespace at all, so the caller omits the section entirely. */
function renderVocabularySection(schemes: ConceptScheme[], concepts: Concept[], maxConcepts: number): string {
	if (schemes.length === 0 && concepts.length === 0) return '';

	const kept = concepts.slice(0, maxConcepts);
	const byIri = new Map(concepts.map((c) => [c.iri, c]));

	const lines: string[] = [];
	for (const scheme of schemes) {
		lines.push(`### Scheme: ${schemeDisplayName(scheme)}`);
		const schemeConcepts = kept.filter((c) => c.schemeIri === scheme.iri);
		for (const c of schemeConcepts) {
			const def = primaryText(c.definitions);
			const broader = (c.broader ?? [])
				.map((b) => byIri.get(b))
				.filter((b): b is Concept => Boolean(b))
				.map((b) => conceptTitle(b));
			let line = `- ${conceptTitle(c)}`;
			if (def) line += `: ${def}`;
			if (broader.length > 0) line += ` (broader: ${broader.join(', ')})`;
			lines.push(line);
		}
	}
	return lines.join('\n');
}

function render(schema: FetchedSchema, schemes: ConceptScheme[], concepts: Concept[], maxClasses: number, maxConcepts: number): string {
	const parts = [`# Ontology and vocabulary context\n\n## Classes and properties\n\n${renderSchemaSection(schema, maxClasses)}`];
	const vocab = renderVocabularySection(schemes, concepts, maxConcepts);
	if (vocab) parts.push(`## Vocabulary\n\n${vocab}`);
	return parts.join('\n\n');
}

/**
 * Turns `schema` (classes/properties/shapes, no instance data) and the vocabulary's `schemes`/
 * `concepts` into one bounded grounding text block. Pure, no I/O. When the full text would exceed
 * `MAX_CONTEXT_CHARS`, drops whole classes and/or concepts from the end (never mid-entry) until it
 * fits, and appends one trailing line naming how much was left out.
 */
export function buildOntologyContext(
	schema: FetchedSchema,
	schemes: ConceptScheme[],
	concepts: Concept[]
): { text: string; truncated: boolean } {
	const totalClasses = schema.classes.length;
	const totalConcepts = concepts.length;

	const full = render(schema, schemes, concepts, totalClasses, totalConcepts);
	if (full.length <= MAX_CONTEXT_CHARS) {
		return { text: full, truncated: false };
	}

	let maxClasses = totalClasses;
	let maxConcepts = totalConcepts;
	const budget = MAX_CONTEXT_CHARS - RESERVED_FOR_TRUNCATION_NOTICE;
	while ((maxClasses > 0 || maxConcepts > 0) && render(schema, schemes, concepts, maxClasses, maxConcepts).length > budget) {
		if (maxClasses >= maxConcepts && maxClasses > 0) maxClasses--;
		else if (maxConcepts > 0) maxConcepts--;
		else break;
	}

	const droppedClasses = totalClasses - maxClasses;
	const droppedConcepts = totalConcepts - maxConcepts;
	const notice = `\n\n(${droppedClasses} more classes and ${droppedConcepts} more concepts were omitted to fit the context budget)`;
	return { text: render(schema, schemes, concepts, maxClasses, maxConcepts) + notice, truncated: true };
}
