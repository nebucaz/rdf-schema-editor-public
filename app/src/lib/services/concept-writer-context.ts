/** Turns a concept's already-loaded form state into one bounded grounding text block for the AI
 *  concept writer (ai-writer STORY-006). Pure — no I/O, no GraphDB access — mirroring
 *  `assistant-context.ts`'s role but scoped to one concept instead of the whole graph. The input
 *  shape intentionally takes only plain strings/arrays, never a `Concept`/`ConceptScheme` object, so
 *  this module cannot reach `editorialNote` (or `notation`/`source`/`authority`) even by mistake —
 *  resolving those into this shape is the caller's job. */

/** Why a scheme exists and where it stops (mirrors `skos-concept.ts`'s `SchemeScope`, duplicated
 *  here rather than imported so this module pulls in no `Concept`/`ConceptScheme`-bearing type). */
export interface SchemeScope {
	purpose: string;
	decisionsSupported: string;
	outOfScope: string;
	stakeholders: string;
}

export interface RelatedConceptRef {
	title: string;
	definition: string;
}

export interface ConceptWriterContextInput {
	/** The active tab's language. */
	lang: string;
	/** Active tab's preferred label. */
	prefLabel: string;
	/** Active tab's current definition (may be empty). */
	definition: string;
	/** Active tab's current scope note (may be empty). */
	scopeNote: string;
	disambiguation: string;
	examples: string[];
	broader: RelatedConceptRef[];
	related: RelatedConceptRef[];
	scheme?: { name: string; scope: SchemeScope };
}

/** Fixed character budget the whole output is capped to — well under the backend's
 *  `conceptwriter.MaxContextChars` (20,000). */
export const MAX_CONTEXT_CHARS = 8_000;

function renderRelatedList(heading: string, items: RelatedConceptRef[]): string[] {
	if (items.length === 0) return [];
	const lines = [heading];
	for (const item of items) {
		lines.push(item.definition ? `- ${item.title}: ${item.definition}` : `- ${item.title}`);
	}
	return lines;
}

function render(input: ConceptWriterContextInput, maxBroader: number, maxRelated: number): string {
	const parts: string[] = [`# Concept\n\nTitle (${input.lang}): ${input.prefLabel}`];

	if (input.definition.trim()) parts.push(`## Current definition\n\n${input.definition.trim()}`);
	if (input.scopeNote.trim()) parts.push(`## Scope note\n\n${input.scopeNote.trim()}`);
	if (input.disambiguation.trim()) parts.push(`## Disambiguation\n\n${input.disambiguation.trim()}`);
	if (input.examples.length > 0) {
		parts.push(['## Examples', ...input.examples.map((e) => `- ${e}`)].join('\n'));
	}

	const broaderLines = renderRelatedList('## Broader concepts', input.broader.slice(0, maxBroader));
	if (broaderLines.length > 0) parts.push(broaderLines.join('\n'));

	const relatedLines = renderRelatedList('## Related concepts', input.related.slice(0, maxRelated));
	if (relatedLines.length > 0) parts.push(relatedLines.join('\n'));

	if (input.scheme) {
		const s = input.scheme.scope;
		const schemeLines = [`## Scheme: ${input.scheme.name}`];
		if (s.purpose.trim()) schemeLines.push(`Purpose: ${s.purpose.trim()}`);
		if (s.decisionsSupported.trim()) schemeLines.push(`Decisions supported: ${s.decisionsSupported.trim()}`);
		if (s.outOfScope.trim()) schemeLines.push(`Out of scope: ${s.outOfScope.trim()}`);
		if (s.stakeholders.trim()) schemeLines.push(`Stakeholders: ${s.stakeholders.trim()}`);
		if (schemeLines.length > 1) parts.push(schemeLines.join('\n'));
	}

	return parts.join('\n\n');
}

/**
 * Turns `input` into one bounded grounding text block for the concept writer, under
 * `MAX_CONTEXT_CHARS`. Omits every optional/empty section entirely rather than rendering an empty
 * heading. When the full text would exceed the budget, truncates the broader/related lists first
 * (fewer entries, most to least relevant/first-listed) — the concept's own title, definition, scope
 * note, disambiguation and examples are never cut.
 */
export function buildConceptWriterContext(input: ConceptWriterContextInput): string {
	const totalBroader = input.broader.length;
	const totalRelated = input.related.length;

	let maxBroader = totalBroader;
	let maxRelated = totalRelated;
	let text = render(input, maxBroader, maxRelated);

	while ((maxBroader > 0 || maxRelated > 0) && text.length > MAX_CONTEXT_CHARS) {
		if (maxRelated >= maxBroader && maxRelated > 0) maxRelated--;
		else if (maxBroader > 0) maxBroader--;
		else break;
		text = render(input, maxBroader, maxRelated);
	}

	return text;
}
