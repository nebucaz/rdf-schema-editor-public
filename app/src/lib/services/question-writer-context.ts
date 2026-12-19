/** Turns the Competency Questions form's already-loaded state into the two bounded grounding text
 *  blocks the question writer (competency-question-assistant STORY-004) expects. Pure — no I/O, no
 *  GraphDB access — mirroring `concept-writer-context.ts`'s role, but for two distinct operations
 *  instead of one. Callers turn the form's checked elements into `GroundingElement[]` themselves. */

import type { ExpectedResult } from './competency-question.js';

/** One checked element in the picker, with the information either grounding block needs. A
 *  concept's own definition, when available, is included; classes/properties carry none. */
export interface GroundingElement {
	iri: string;
	label: string;
	kind: 'class' | 'attribute' | 'relation' | 'concept';
	definition?: string;
}

/** Fixed character budget `buildQuestionsContext`'s output is capped to — well under the backend's
 *  `questionwriter.MaxContextChars` (20,000), same margin `concept-writer-context.ts` keeps. */
export const MAX_QUESTIONS_CONTEXT_CHARS = 8_000;

/** Fixed character budget `buildQueryContext`'s output is capped to. */
export const MAX_QUERY_CONTEXT_CHARS = 8_000;

export interface QueryContextInput {
	question: string;
	expected: ExpectedResult;
	elements: GroundingElement[];
}

const KIND_HEADINGS: { kind: GroundingElement['kind']; heading: string }[] = [
	{ kind: 'concept', heading: '## Concepts' },
	{ kind: 'class', heading: '## Classes' },
	{ kind: 'attribute', heading: '## Attributes' },
	{ kind: 'relation', heading: '## Relations' }
];

const KIND_SUFFIX = /\s+\((class|attribute|relation|concept)\)$/;

/** Resolves the picker's currently-checked IRIs against its `{iri, label}` options (as produced by
 *  `competencyElementOptions`, whose label always carries a `(class)`/`(attribute)`/`(relation)`/
 *  `(concept)` suffix) into `GroundingElement[]` for either grounding builder above — shared by both
 *  assist actions (competency-question-assistant STORY-011/012) rather than duplicated per caller. A
 *  checked IRI absent from `options` (a deleted element) is silently skipped; an option whose label
 *  carries no recognizable suffix falls back to `'class'`. `definitions` (STORY-003's concept
 *  definitions, keyed by IRI) is consulted only for a resolved `'concept'` element. */
export function resolveGroundingElements(
	linkedIris: string[],
	options: { iri: string; label: string }[],
	definitions: Record<string, string> = {}
): GroundingElement[] {
	const byIri = new Map(options.map((o) => [o.iri, o]));
	const result: GroundingElement[] = [];
	for (const iri of linkedIris) {
		const option = byIri.get(iri);
		if (!option) continue;
		const match = KIND_SUFFIX.exec(option.label);
		const kind = (match?.[1] as GroundingElement['kind'] | undefined) ?? 'class';
		const label = match ? option.label.slice(0, match.index) : option.label;
		const definition = kind === 'concept' ? definitions[iri] : undefined;
		result.push(definition !== undefined ? { iri, label, kind, definition } : { iri, label, kind });
	}
	return result;
}

function groupByKind(elements: GroundingElement[]): Map<GroundingElement['kind'], GroundingElement[]> {
	const groups = new Map<GroundingElement['kind'], GroundingElement[]>();
	for (const el of elements) {
		const list = groups.get(el.kind);
		if (list) list.push(el);
		else groups.set(el.kind, [el]);
	}
	return groups;
}

function renderQuestionsSection(heading: string, elements: GroundingElement[]): string {
	const lines = [heading];
	for (const el of elements) {
		lines.push(el.definition ? `- ${el.label}: ${el.definition}` : `- ${el.label}`);
	}
	return lines.join('\n');
}

function renderQuestions(groups: Map<GroundingElement['kind'], GroundingElement[]>, limits: Map<GroundingElement['kind'], number>): string {
	const parts: string[] = [];
	for (const { kind, heading } of KIND_HEADINGS) {
		const all = groups.get(kind);
		if (!all || all.length === 0) continue;
		const limit = limits.get(kind) ?? all.length;
		parts.push(renderQuestionsSection(heading, all.slice(0, limit)));
	}
	if (parts.length === 0) return 'No elements selected.';
	return parts.join('\n\n');
}

/**
 * Turns `elements` into one bounded Markdown-ish grounding block for the "Suggest questions" action,
 * under `MAX_QUESTIONS_CONTEXT_CHARS`. Groups elements under a heading per kind present, in
 * Concepts/Classes/Attributes/Relations order; a concept with a definition renders it inline. An
 * empty `elements` array renders a short "No elements selected." line instead of an empty string, so
 * the backend's "context is required" check still has something non-empty to reject meaningfully.
 * When over budget, truncates the longest-populated kind's list first, one entry at a time, never
 * dropping a whole kind while any of its elements remain.
 */
export function buildQuestionsContext(elements: GroundingElement[]): string {
	const groups = groupByKind(elements);
	const limits = new Map<GroundingElement['kind'], number>();
	for (const { kind } of KIND_HEADINGS) {
		const all = groups.get(kind);
		if (all) limits.set(kind, all.length);
	}

	let text = renderQuestions(groups, limits);
	while (text.length > MAX_QUESTIONS_CONTEXT_CHARS) {
		let longestKind: GroundingElement['kind'] | null = null;
		let longestCount = 0;
		for (const [kind, count] of limits) {
			if (count > longestCount) {
				longestCount = count;
				longestKind = kind;
			}
		}
		if (longestKind === null || longestCount === 0) break;
		limits.set(longestKind, longestCount - 1);
		text = renderQuestions(groups, limits);
	}

	return text;
}

function formatExpectedResultForHumans(e: ExpectedResult): string {
	if (e.kind === 'ask') return `Expected: ASK is ${e.value ? 'true' : 'false'}`;
	if (e.kind === 'minRows') return `Expected: at least ${e.count} rows`;
	return `Expected: rows contain these values: ${e.values.join(', ')}`;
}

function renderQueryElements(groups: Map<GroundingElement['kind'], GroundingElement[]>): string {
	const parts: string[] = [];
	for (const { kind, heading } of KIND_HEADINGS) {
		const all = groups.get(kind);
		if (!all || all.length === 0) continue;
		const lines = [heading, ...all.map((el) => `- ${el.label}: ${el.iri}`)];
		parts.push(lines.join('\n'));
	}
	return parts.join('\n\n');
}

/**
 * Turns `input` into one bounded grounding block for the "Draft the query" action, under
 * `MAX_QUERY_CONTEXT_CHARS`: the question text, a plain-language restatement of the expected-result
 * shape, and the real IRIs of every checked element grouped by kind — the one thing
 * `buildQuestionsContext` never needs to expose but this builder must, since the query-drafting
 * prompt explicitly forbids inventing an IRI.
 */
export function buildQueryContext(input: QueryContextInput): string {
	const groups = groupByKind(input.elements);
	const parts = [
		`## Question\n\n${input.question}`,
		`## Expected result\n\n${formatExpectedResultForHumans(input.expected)}`
	];
	const elementsBlock = renderQueryElements(groups);
	if (elementsBlock) parts.push(elementsBlock);

	const text = parts.join('\n\n');
	return text.length > MAX_QUERY_CONTEXT_CHARS ? text.slice(0, MAX_QUERY_CONTEXT_CHARS) : text;
}
