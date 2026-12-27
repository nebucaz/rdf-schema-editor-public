/**
 * Pure display-formatting helpers for STORY-119's identity resource page, ported from
 * `semantic-crm`'s `NodeDetailPanel.svelte` (`prettify`/`localName`/`formatLiteralValue`) and
 * `ResultsList.svelte` (the same `prettify`/`localName` pair, duplicated there). Extracted into
 * their own module — rather than living inline in a `.svelte` file — so they're covered by this
 * repo's colocated `*.spec.ts` convention without needing a component-testing project (see
 * `CLAUDE.md`'s "known gap" note).
 */
import { OWL, RDF, RDFS, SH } from '#lib/services/turtle.js';
import type { ResourcePageTriple } from '#lib/services/sparql-connector.js';
import { extractLocalName, SKOS } from './iri';

/** Core word-splitting transform behind `prettifyLocalName`/`displayLabel` — camelCase and
 *  `_`/`-` separators become spaces, only the very first character is capitalized (matching
 *  `semantic-crm`'s ported `prettify` exactly, not per-word title-casing). Safe to run on text
 *  that's already human-formatted (a real `rdfs:label` like "John Smith" round-trips unchanged). */
function prettify(raw: string): string {
	return raw
		.replace(/[_-]+/g, ' ')
		.replace(/([a-z])([A-Z])/g, '$1 $2')
		.replace(/\s+/g, ' ')
		.trim()
		.replace(/^./, (c) => c.toUpperCase());
}

/** Prettifies an IRI's local name for display when no `rdfs:label` is available at all — e.g.
 *  `employmentStartDate` / `employment-start-date` -> "Employment Start Date". Port of
 *  `NodeDetailPanel.svelte`/`ResultsList.svelte`'s identical `prettify(localName(iri))` pair. */
export function prettifyLocalName(iri: string): string {
	return prettify(extractLocalName(iri));
}

/** A predicate/subject's display label: its resolved `rdfs:label` if one was found, else a
 *  prettified local name — never a raw IRI (STORY-119 AC). Use when the caller has a label field
 *  that may be undefined/null (no lookup was attempted at all), alongside the IRI it names. */
export function labelOrPrettify(label: string | undefined | null, iri: string): string {
	return label && label.trim() ? label : prettifyLocalName(iri);
}

/** STORY-116's `fetchResourcePage`/`searchIndividuals` already guarantee a non-null label string
 *  (falling back to `extractLocalName`, `sparql-connector.ts`'s existing convention) but don't
 *  distinguish "this is a real `rdfs:label`" from "this is that raw local-name fallback" in the
 *  value itself — so a fallback like `employmentStartDate` reaches the UI unprettified. Re-running
 *  the same `prettify` word-split here is a safe no-op on a genuine label (already human-formatted
 *  text round-trips unchanged, see `prettify`'s own doc comment) and closes that gap for the
 *  fallback case, without changing Sprint 1's already-shipped/tested connector return shape. */
export function displayLabel(label: string): string {
	return prettify(label);
}

/** Formats a literal value for display, applying date/dateTime formatting per the ported original
 *  (`NodeDetailPanel.svelte`'s `formatLiteralValue`) — every other datatype passes through as-is. */
export function formatLiteralValue(value: string, datatype?: string): string {
	if (!datatype) return value;
	if (datatype.includes('date') || datatype.includes('dateTime')) {
		const timestamp = Date.parse(value);
		if (!Number.isNaN(timestamp)) {
			return new Date(timestamp).toLocaleString();
		}
	}
	return value;
}

export interface ResourceHeaderInfo {
	/** The resource's own `rdfs:label` literal, if `fetchResourcePage` returned one among its
	 *  outgoing triples; falls back to a prettified local name of its IRI otherwise. */
	label: string;
	/** Every `rdf:type` object IRI found among the resource's outgoing triples, in encounter order. */
	typeIris: string[];
}

/** Derives the resource page's header (label + `rdf:type`(s)) from `fetchResourcePage`'s flat
 *  outgoing-triple list — `ResourcePage` carries no separate `label`/`types` field of its own, so
 *  both are pulled out of `outgoing` here rather than requeried. */
export function deriveResourceHeader(iri: string, outgoing: ResourcePageTriple[]): ResourceHeaderInfo {
	const labelTriple = outgoing.find((t) => t.predicateIri === RDFS.label && t.objectType === 'literal');
	const typeIris = outgoing
		.filter((t) => t.predicateIri === RDF.type && t.objectType === 'uri')
		.map((t) => t.object);
	return { label: labelOrPrettify(labelTriple?.object, iri), typeIris };
}

/** The six non-individual resource kinds the Identities resource page must not offer `MemberForm`-
 *  shaped Edit/Delete for (class-instances STORY-692), plus the fallback `'individual'`. */
export type ConstructKind =
	| 'individual'
	| 'class'
	| 'property'
	| 'shape'
	| 'conceptScheme'
	| 'collection'
	| 'concept';

/** Classifies a resource's header by its already-fetched `rdf:type`s — no new network request, and a
 *  generalization of the `isConcept` check `move-concept` (STORY-651) shipped first. Checked in a fixed
 *  order (concept first) rather than per Decision #1's full sweep, since a resource is expected to carry
 *  exactly one of these marker types in practice; the order only matters for a malformed resource that
 *  somehow carries more than one. */
export function classifyConstructKind(header: Pick<ResourceHeaderInfo, 'typeIris'>): ConstructKind {
	const types = header.typeIris;
	if (types.includes(SKOS.Concept)) return 'concept';
	if (types.includes(SKOS.ConceptScheme)) return 'conceptScheme';
	if (types.includes(SKOS.Collection) || types.includes(SKOS.OrderedCollection)) return 'collection';
	if (types.includes(OWL.Class)) return 'class';
	if (types.includes(OWL.ObjectProperty) || types.includes(OWL.DatatypeProperty)) return 'property';
	if (types.includes(SH.NodeShape)) return 'shape';
	return 'individual';
}

/** A property's/node shape's owning class, resolved from already-fetched outgoing triples — no new
 *  query (class-instances STORY-694). A property's owning class is its `rdfs:domain`; a node shape's
 *  is its `sh:targetClass` (shapes are generated from a class's attributes and never hand-edited
 *  directly, per research, so its target class is the real edit destination). `undefined` for every
 *  other construct kind, and defensively for a property/shape that's somehow missing the triple
 *  (shouldn't normally happen per this app's declaration shape). */
export function resolveOwningClassIri(kind: ConstructKind, outgoing: ResourcePageTriple[]): string | undefined {
	if (kind === 'property') {
		return outgoing.find((t) => t.predicateIri === RDFS.domain && t.objectType === 'uri')?.object;
	}
	if (kind === 'shape') {
		return outgoing.find((t) => t.predicateIri === SH.targetClass && t.objectType === 'uri')?.object;
	}
	return undefined;
}

export interface SplitOutgoingTriples {
	literalTriples: ResourcePageTriple[];
	uriTriples: ResourcePageTriple[];
}

/** Splits `fetchResourcePage`'s outgoing triples into literal- vs URI-valued halves for display
 *  (STORY-119 AC), mirroring `NodeDetailPanel.svelte`'s `literalTriples`/`outgoingLinks` derived
 *  split. `rdf:type` and `rdfs:label` are excluded from both halves since `deriveResourceHeader`
 *  already surfaces them in the page header — showing them again in the properties/links list would
 *  just duplicate the header. */
export function splitOutgoingTriples(outgoing: ResourcePageTriple[]): SplitOutgoingTriples {
	const rest = outgoing.filter((t) => t.predicateIri !== RDF.type && t.predicateIri !== RDFS.label);
	return {
		literalTriples: rest.filter((t) => t.objectType === 'literal'),
		uriTriples: rest.filter((t) => t.objectType === 'uri')
	};
}

/** One formatted value within a `PropertyRow` — `text` is already display-formatted
 *  (`formatLiteralValue` applied); `lang` is the source triple's `xml:lang`, carried straight
 *  through for the render layer to show a language chip next to it. */
export interface PropertyRowValue {
	text: string;
	lang?: string;
}

/** One Properties-section display row — either a single triple's value, or (when the predicate is
 *  marker-gated, see below) every value from a repeated predicate merged into one row. */
export interface PropertyRow {
	predicateIri: string;
	predicateLabel: string;
	/** One entry unless grouped. */
	values: PropertyRowValue[];
	/** `true` when `values.length` may be >1 and should render as a chip per value rather than
	 *  comma-joined text. Also forced `true` for a grouped row where any accumulated value carries a
	 *  `lang` tag, even when only `groupOnOneLine` (not `displayAsChips`) was asserted on the
	 *  predicate — a comma-joined string has nowhere to attach a language chip, so it becomes a pill
	 *  list instead. Once forced on by a tagged value, a later untagged value in the same row does not
	 *  turn it back off. */
	displayAsChips: boolean;
}

/** Groups `literalTriples` into `PropertyRow`s for the Properties section, gated entirely by the
 *  `GROUP_ON_ONE_LINE_PREDICATE_IRI`/`DISPLAY_AS_CHIPS_PREDICATE_IRI` markers `fetchResourcePage`
 *  resolves onto each triple's predicate (`utils/iri.ts`) — never inferred from a predicate simply
 *  repeating on this individual. A predicate with neither marker set keeps today's one-row-per-triple
 *  behavior even if it has several triples; only a marked predicate's triples are merged, in
 *  encounter order, into a single row with all its values. `displayAsChips` alone (without
 *  `groupOnOneLine`) still merges — chips only make sense grouped. A grouped row additionally switches
 *  to the chip layout, regardless of its markers, as soon as any of its values carries a language tag
 *  (`PropertyRow.displayAsChips`'s own doc comment). */
export function buildPropertyRows(literalTriples: ResourcePageTriple[]): PropertyRow[] {
	const rows: PropertyRow[] = [];
	const groupedRowIndex = new Map<string, number>();

	for (const t of literalTriples) {
		const value: PropertyRowValue = { text: formatLiteralValue(t.object, t.objectDatatype), lang: t.lang };
		const grouped = t.predicateGroupOnOneLine === true || t.predicateDisplayAsChips === true;

		if (grouped) {
			const existingIndex = groupedRowIndex.get(t.predicateIri);
			if (existingIndex !== undefined) {
				const row = rows[existingIndex];
				row.values.push(value);
				if (t.lang !== undefined) row.displayAsChips = true;
				continue;
			}
			groupedRowIndex.set(t.predicateIri, rows.length);
			rows.push({
				predicateIri: t.predicateIri,
				predicateLabel: t.predicateLabel,
				values: [value],
				displayAsChips: t.predicateDisplayAsChips === true || t.lang !== undefined
			});
			continue;
		}

		rows.push({ predicateIri: t.predicateIri, predicateLabel: t.predicateLabel, values: [value], displayAsChips: false });
	}

	return rows;
}
