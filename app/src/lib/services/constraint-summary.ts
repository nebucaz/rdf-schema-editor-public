/**
 * Plain-words summary of one property shape (ontologist STORY-507, hints from STORY-508): "Required, one value, text,
 * 3-20 characters, one of: a, b". Pure and deterministic; constructs without a sentence form are passed through
 * verbatim as `unsupported` lines, never hidden.
 */
import { NODE_KINDS, type AttributeFacets } from './shape-facets';
import type { ShapeSeverity } from './shape-severity';

export interface ConstraintSummaryInput {
	/** Local name of the XSD datatype (`string`, `integer`, ...). */
	datatype?: string;
	/** For a relation: the class the values must belong to. */
	targetClassName?: string;
	minCount?: number;
	maxCount?: number;
	severity?: ShapeSeverity;
	facets?: AttributeFacets;
	/** `sh:name` and `sh:description` hints. */
	name?: string;
	description?: string;
	/** Triples of the shape that this app has no sentence for, as predicate/value text. */
	unsupported?: { predicate: string; value: string }[];
}

export interface ConstraintSummary {
	sentence: string;
	name?: string;
	description?: string;
	unsupported: string[];
}

const TYPE_WORDS: Record<string, string> = {
	string: 'text',
	integer: 'whole number',
	decimal: 'decimal number',
	boolean: 'yes/no',
	date: 'date',
	dateTime: 'date and time',
	anyURI: 'URI'
};

function cardinality(min: number | undefined, max: number | undefined): string[] {
	const lead = (min ?? 0) >= 1 ? 'Required' : 'Optional';
	if (max === undefined) return [lead, 'any number of values'];
	if (max === 1) return [lead, 'one value'];
	if (min !== undefined && min === max) return [lead, `exactly ${max} values`];
	if (min !== undefined && min > 1) return [lead, `${min} to ${max} values`];
	return [lead, `up to ${max} values`];
}

function lengths(min: number | undefined, max: number | undefined): string | null {
	if (min !== undefined && max !== undefined) return min === max ? `exactly ${min} characters` : `${min}-${max} characters`;
	if (min !== undefined) return `at least ${min} characters`;
	if (max !== undefined) return `at most ${max} characters`;
	return null;
}

export function summarizeConstraint(input: ConstraintSummaryInput): ConstraintSummary {
	const f = input.facets ?? {};
	const parts = cardinality(input.minCount, input.maxCount);
	if (input.targetClassName) parts.push(`a ${input.targetClassName}`);
	else if (input.datatype) parts.push(TYPE_WORDS[input.datatype] ?? input.datatype);
	if (f.nodeKind) parts.push(NODE_KINDS.find((k) => k.value === f.nodeKind)?.label ?? f.nodeKind);
	const length = lengths(f.minLength, f.maxLength);
	if (length) parts.push(length);
	if (f.pattern) parts.push(`matching /${f.pattern}/${f.flags ?? ''}`);
	if (f.minInclusive !== undefined) parts.push(`at least ${f.minInclusive}`);
	if (f.minExclusive !== undefined) parts.push(`more than ${f.minExclusive}`);
	if (f.maxInclusive !== undefined) parts.push(`at most ${f.maxInclusive}`);
	if (f.maxExclusive !== undefined) parts.push(`less than ${f.maxExclusive}`);
	if (f.languageIn?.length) parts.push(`language: ${f.languageIn.join(', ')}`);
	if (f.allowedValues?.length) parts.push(`one of: ${f.allowedValues.join(', ')}`);
	let sentence = parts.join(', ');
	if (input.severity === 'warning') sentence += ' (Warning)';
	else if (input.severity === 'info') sentence += ' (Info)';
	return {
		sentence,
		...(input.name ? { name: input.name } : {}),
		...(input.description ? { description: input.description } : {}),
		unsupported: (input.unsupported ?? []).map((u) => `${u.predicate} ${u.value}`)
	};
}
