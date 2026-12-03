/**
 * Value facets of an attribute's property shape (ontologist sprint 5): allowed values (`sh:in`) and, in later stories,
 * `sh:nodeKind`, lengths, pattern, ranges and `sh:languageIn`. Pure: the attribute form validates through it and the
 * connector takes the SPARQL fragments from it. Every facet written here is also checked by the Go engine
 * (`backend/internal/validation`), so the UI never authors a constraint the report ignores.
 *
 * `undefined` facets mean "the caller does not manage facets": an update deletes nothing, so hand-written values survive.
 */
import { XSD_NAMESPACE, xsdIri, type XsdDatatype } from '#lib/utils/iri.js';
import { escapeSparqlString } from '#lib/utils/sparql-safe.js';

/** The local names of the SHACL node kinds, as `sh:nodeKind` takes them (`sh:Literal`, `sh:BlankNodeOrIRI`, ...). */
export const NODE_KINDS = [
	{ value: 'IRI', label: 'IRI' },
	{ value: 'Literal', label: 'Literal' },
	{ value: 'BlankNode', label: 'Blank node' },
	{ value: 'BlankNodeOrIRI', label: 'Blank node or IRI' },
	{ value: 'BlankNodeOrLiteral', label: 'Blank node or literal' },
	{ value: 'IRIOrLiteral', label: 'IRI or literal' }
] as const;

export type NodeKindName = (typeof NODE_KINDS)[number]['value'];

const NODE_KIND_SET: ReadonlySet<string> = new Set(NODE_KINDS.map((k) => k.value));

/** The node kind a read `sh:nodeKind` IRI stands for, or undefined for anything outside the six SHACL values. */
export function nodeKindFromIri(iri: string): NodeKindName | undefined {
	const local = iri.startsWith(SH) ? iri.slice(SH.length) : '';
	return NODE_KIND_SET.has(local) ? (local as NodeKindName) : undefined;
}

/** Whether a value of node kind `value` satisfies `kind`. The Go engine agrees (`testdata/golden/facets.json`). */
export function nodeKindAllows(kind: NodeKindName, value: 'iri' | 'literal' | 'blank'): boolean {
	return (
		(value === 'iri' && kind.includes('IRI')) ||
		(value === 'literal' && kind.includes('Literal')) ||
		(value === 'blank' && kind.includes('BlankNode'))
	);
}

export interface AttributeFacets {
	/** `sh:in`: the lexical forms of the allowed values, typed by the attribute's datatype. */
	allowedValues?: string[];
	/** `sh:nodeKind`: the kind of node every value must be; absent writes nothing. */
	nodeKind?: NodeKindName;
	/** `sh:minLength` / `sh:maxLength`: the shortest and longest text a value may have, in characters. */
	minLength?: number;
	maxLength?: number;
	/** `sh:pattern` and `sh:flags` (any of `i`, `s`, `m`): a regular expression every value must match somewhere. */
	pattern?: string;
	flags?: string;
	/** `sh:minInclusive` and friends: lexical bounds typed by the attribute's datatype (numbers and dates only). */
	minInclusive?: string;
	maxInclusive?: string;
	minExclusive?: string;
	maxExclusive?: string;
	/** `sh:languageIn`: language tags or the wildcard `*` every value's language must match (string attributes only). */
	languageIn?: string[];
}

const LANGUAGE_RANGE = /^(\*|[A-Za-z]{2,8}(-[A-Za-z0-9]{1,8})*)$/;

/** Whether `tag` is a language tag (or the wildcard range `*`). The Go engine agrees (`testdata/golden/facets.json`). */
export function validLanguageRange(tag: string): boolean {
	return LANGUAGE_RANGE.test(tag);
}

/** Adds `raw` (trimmed) to `list` unless it is not a language tag or already there (tags compare case-insensitively). */
export function addLanguage(list: string[], raw: string): { list: string[] } | { error: string } {
	const tag = raw.trim();
	if (!validLanguageRange(tag)) return { error: `"${tag}" is not a language tag (for example en, de-CH or *)` };
	if (list.some((t) => t.toLowerCase() === tag.toLowerCase())) return { error: `Already in the list: ${tag}` };
	return { list: [...list, tag] };
}

/** The four range facets in the order they are written and shown. */
export const RANGE_FIELDS = [
	{ key: 'minInclusive', label: 'Minimum (inclusive)' },
	{ key: 'maxInclusive', label: 'Maximum (inclusive)' },
	{ key: 'minExclusive', label: 'Minimum (exclusive)' },
	{ key: 'maxExclusive', label: 'Maximum (exclusive)' }
] as const;

export type RangeKey = (typeof RANGE_FIELDS)[number]['key'];

/** Range facets make sense for datatypes the engine can order: numbers, dates and dateTimes. */
export function supportsRange(datatype: XsdDatatype): boolean {
	return datatype === 'integer' || datatype === 'decimal' || datatype === 'date' || datatype === 'dateTime';
}

const NUMERIC_TYPES = new Set([
	'integer', 'decimal', 'double', 'float', 'int', 'long', 'short', 'byte', 'nonNegativeInteger', 'positiveInteger',
	'negativeInteger', 'nonPositiveInteger', 'unsignedInt', 'unsignedLong', 'unsignedShort', 'unsignedByte'
]);

function zoneOffsetMs(zone: string | undefined): number {
	if (!zone || zone === 'Z') return 0;
	const sign = zone[0] === '-' ? -1 : 1;
	return sign * (Number(zone.slice(1, 3)) * 60 + Number(zone.slice(4, 6))) * 60_000;
}

/** A literal on a comparable scale: its family (numbers, dates and dateTimes never compare with each other) and value. */
function literalKey(l: { value: string; datatype: string }): { family: string; n: number } | null {
	if (!l.datatype.startsWith(XSD_NAMESPACE)) return null;
	const local = l.datatype.slice(XSD_NAMESPACE.length);
	if (NUMERIC_TYPES.has(local)) {
		const lex = l.value.trim();
		return /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(lex) ? { family: 'number', n: Number(lex) } : null;
	}
	if (local === 'date') {
		const m = DATE.exec(l.value);
		return m && validDay(+m[1], +m[2], +m[3]) ? { family: 'date', n: Date.UTC(+m[1], +m[2] - 1, +m[3]) - zoneOffsetMs(m[4]) } : null;
	}
	if (local === 'dateTime') {
		const m = DATE_TIME.exec(l.value);
		if (!m || !validDay(+m[1], +m[2], +m[3]) || +m[4] > 23 || +m[5] > 59 || +m[6] > 59) return null;
		return { family: 'dateTime', n: Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) - zoneOffsetMs(m[8]) };
	}
	return null;
}

/** Orders two typed literals (-1, 0, 1), or null when they cannot be compared. The Go engine agrees (`facets.json`). */
export function compareLiterals(
	a: { value: string; datatype: string },
	b: { value: string; datatype: string }
): -1 | 0 | 1 | null {
	const x = literalKey(a);
	const y = literalKey(b);
	if (!x || !y || x.family !== y.family) return null;
	return x.n < y.n ? -1 : x.n > y.n ? 1 : 0;
}

/** The message for range bounds that cannot be stored or that leave no value, or null. */
export function validateRange(facets: AttributeFacets, datatype: XsdDatatype): string | null {
	if (!supportsRange(datatype)) return null;
	for (const { key, label } of RANGE_FIELDS) {
		const value = facets[key];
		if (value === undefined) continue;
		const problem = validateAllowedValue(value, datatype);
		if (problem) return `${label}: ${problem}`;
	}
	const type = xsdIri(datatype);
	const lower = facets.minInclusive !== undefined ? { v: facets.minInclusive, strict: false } : facets.minExclusive !== undefined ? { v: facets.minExclusive, strict: true } : null;
	const upper = facets.maxInclusive !== undefined ? { v: facets.maxInclusive, strict: false } : facets.maxExclusive !== undefined ? { v: facets.maxExclusive, strict: true } : null;
	if (lower && upper) {
		const order = compareLiterals({ value: lower.v, datatype: type }, { value: upper.v, datatype: type });
		if (order !== null && (order > 0 || (order === 0 && (lower.strict || upper.strict)))) return 'The lower bound leaves no value below the upper bound';
	}
	return null;
}

/** The `sh:flags` the engine supports, with the label the form shows. */
export const PATTERN_FLAGS = [
	{ value: 'i', label: 'Ignore case (i)' },
	{ value: 's', label: 'Dot matches newline (s)' },
	{ value: 'm', label: 'Multiline anchors (m)' }
] as const;

/** The message for a length pair that cannot be stored, or null. Lengths are whole numbers of at least 0. */
export function validateLengths(min: number | undefined, max: number | undefined): string | null {
	for (const n of [min, max]) {
		if (n === undefined) continue;
		if (!Number.isInteger(n)) return 'A length must be a whole number';
		if (n < 0) return 'A length must be 0 or more';
	}
	if (min !== undefined && max !== undefined && min > max) return 'The minimum length must be at most the maximum length';
	return null;
}

/** The message for a pattern or flags that cannot be stored, or null. An empty pattern means "no pattern". */
export function validatePattern(pattern: string, flags: string): string | null {
	const unsupported = [...flags].find((f) => !'ism'.includes(f));
	if (unsupported) return `The flag "${unsupported}" is not supported (use i, s or m)`;
	if (pattern === '') return null;
	try {
		new RegExp(pattern, flags);
		return null;
	} catch {
		return `"${pattern}" is not a valid regular expression`;
	}
}

/**
 * The engine runs Go's RE2, the browser JavaScript's engine: they differ on lookaround and backreferences (RE2 has
 * neither) and on which characters `.` skips. A pattern the engine cannot compile is listed as not checked, so say so
 * before saving. The vectors in `testdata/golden/facets.json` pin the shared part.
 */
export function patternDialectWarning(pattern: string): string | null {
	return /\(\?(=|!|<=|<!)|\\[1-9]/.test(pattern)
		? 'The validation engine cannot check this pattern (lookahead, lookbehind and backreferences are not supported); it will be listed as not checked.'
		: null;
}

/** Whether `value` matches the pattern somewhere (unanchored, like `sh:pattern`); null when the pattern does not compile. */
export function patternMatches(pattern: string, flags: string, value: string): boolean | null {
	try {
		return new RegExp(pattern, flags).test(value);
	} catch {
		return null;
	}
}

/** One RDF term as the shared golden vectors write it (`backend/testdata/golden/facets.json`). */
export interface FacetTerm {
	iri?: boolean;
	value: string;
	datatype?: string;
	lang?: string;
}

const XSD_STRING = `${XSD_NAMESPACE}string`;
const SH = 'http://www.w3.org/ns/shacl#';

/** RDF term equality, as SHACL's `sh:in` compares: kind, text, datatype and (case-insensitive) language. The Go engine agrees. */
export function termsEqual(a: FacetTerm, b: FacetTerm): boolean {
	if (!!a.iri || !!b.iri) return !!a.iri && !!b.iri && a.value === b.value;
	if (a.value !== b.value) return false;
	if ((a.lang ?? '').toLowerCase() !== (b.lang ?? '').toLowerCase()) return false;
	if (a.lang) return true;
	return (a.datatype ?? XSD_STRING) === (b.datatype ?? XSD_STRING);
}

const INTEGER = /^[+-]?\d+$/;
const DECIMAL = /^[+-]?(\d+(\.\d*)?|\.\d+)$/;
const DATE = /^(\d{4})-(\d{2})-(\d{2})(Z|[+-]\d{2}:\d{2})?$/;
const DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(\.\d+)?(Z|[+-]\d{2}:\d{2})?$/;

function validDay(year: number, month: number, day: number): boolean {
	const d = new Date(Date.UTC(year, month - 1, day));
	return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

/** The message for a lexical value that is not valid for `datatype`, or null when it is. */
export function validateAllowedValue(value: string, datatype: XsdDatatype): string | null {
	switch (datatype) {
		case 'string':
			return value === '' ? 'A value must not be empty' : null;
		case 'integer':
			return INTEGER.test(value) ? null : `"${value}" is not an integer`;
		case 'decimal':
			return DECIMAL.test(value) ? null : `"${value}" is not a decimal number`;
		case 'boolean':
			return ['true', 'false', '1', '0'].includes(value) ? null : 'A boolean value is true or false';
		case 'date': {
			const m = DATE.exec(value);
			return m && validDay(+m[1], +m[2], +m[3]) ? null : `"${value}" is not a date (YYYY-MM-DD)`;
		}
		case 'dateTime': {
			const m = DATE_TIME.exec(value);
			const ok = m && validDay(+m[1], +m[2], +m[3]) && +m[4] < 24 && +m[5] < 60 && +m[6] < 60;
			return ok ? null : `"${value}" is not a date and time (YYYY-MM-DDThh:mm:ss)`;
		}
		case 'anyURI':
			return value === '' || /[\s<>"{}|\\^`]/.test(value) ? `"${value}" is not a valid URI` : null;
	}
}

/** The SPARQL term for one allowed value: a plain literal for `string`, otherwise typed by `datatype`. */
export function allowedValueLiteral(value: string, datatype: XsdDatatype): string {
	const text = `"${escapeSparqlString(value)}"`;
	return datatype === 'string' ? text : `${text}^^xsd:${datatype}`;
}

/** Adds `raw` (trimmed) to `list` unless it is invalid for the datatype or already there (compared as a typed term). */
export function addAllowedValue(
	list: string[],
	raw: string,
	datatype: XsdDatatype
): { list: string[] } | { error: string } {
	const value = raw.trim();
	const invalid = validateAllowedValue(value, datatype);
	if (invalid) return { error: invalid };
	if (list.some((existing) => sameValue(existing, value, datatype))) return { error: `Already in the list: ${value}` };
	return { list: [...list, value] };
}

function sameValue(a: string, b: string, datatype: XsdDatatype): boolean {
	if (datatype === 'integer' || datatype === 'decimal') {
		const x = Number(a);
		const y = Number(b);
		return Number.isFinite(x) && x === y;
	}
	if (datatype === 'boolean') return (a === 'true' || a === '1') === (b === 'true' || b === '1');
	return a === b;
}

/** The `sh:…` constraint strings a property shape needs for `facets` (INSERT DATA / Turtle style, joined by ` ; `). */
export function facetConstraints(facets: AttributeFacets | undefined, datatype: XsdDatatype): string[] {
	const out: string[] = [];
	if (facets?.allowedValues?.length) {
		out.push(`sh:in ( ${facets.allowedValues.map((v) => allowedValueLiteral(v, datatype)).join(' ')} )`);
	}
	if (facets?.nodeKind) out.push(`sh:nodeKind sh:${facets.nodeKind}`);
	if (datatype === 'string' && facets?.languageIn?.length) {
		out.push(`sh:languageIn ( ${facets.languageIn.map((t) => `"${escapeSparqlString(t)}"`).join(' ')} )`);
	}
	if (supportsRange(datatype)) {
		for (const { key } of RANGE_FIELDS) {
			const value = facets?.[key];
			if (value !== undefined) out.push(`sh:${key} ${allowedValueLiteral(value, datatype)}`);
		}
	}
	if (facets?.minLength !== undefined) out.push(`sh:minLength ${facets.minLength}`);
	if (facets?.maxLength !== undefined) out.push(`sh:maxLength ${facets.maxLength}`);
	if (facets?.pattern) {
		out.push(`sh:pattern "${escapeSparqlString(facets.pattern)}"`);
		if (facets.flags) out.push(`sh:flags "${escapeSparqlString(facets.flags)}"`);
	}
	return out;
}

/**
 * The pieces of a `DELETE { } INSERT { } WHERE { }` update that replace a property shape's facets. `undefined` leaves
 * every facet alone; an object (even `{}`) replaces them all: the old `sh:in` list cells go, the new ones are written.
 */
export function facetUpdate(
	facets: AttributeFacets | undefined,
	datatype: XsdDatatype,
	node = '?propShape'
): { del: string; insert: string; optional: string } {
	if (facets === undefined) return { del: '', insert: '', optional: '' };
	return {
		del: `${node} sh:in ?oldIn . ?inCell rdf:first ?inItem ; rdf:rest ?inNext .\n${node} sh:nodeKind ?oldNodeKind .\n${node} sh:minLength ?oldMinLength .\n${node} sh:maxLength ?oldMaxLength .\n${node} sh:pattern ?oldPattern .\n${node} sh:flags ?oldFlags .\n${node} sh:languageIn ?oldLanguageIn . ?langCell rdf:first ?langItem ; rdf:rest ?langNext .\n${node} sh:minInclusive ?oldMinInclusive .\n${node} sh:maxInclusive ?oldMaxInclusive .\n${node} sh:minExclusive ?oldMinExclusive .\n${node} sh:maxExclusive ?oldMaxExclusive .`,
		insert: facetConstraints(facets, datatype)
			.map((c) => `${node} ${c} .`)
			.join('\n'),
		optional: [
			`OPTIONAL { ${node} sh:in ?oldIn . ?oldIn rdf:rest* ?inCell . ?inCell rdf:first ?inItem ; rdf:rest ?inNext }`,
			`OPTIONAL { ${node} sh:nodeKind ?oldNodeKind }`,
			`OPTIONAL { ${node} sh:minLength ?oldMinLength }`,
			`OPTIONAL { ${node} sh:maxLength ?oldMaxLength }`,
			`OPTIONAL { ${node} sh:pattern ?oldPattern }`,
			`OPTIONAL { ${node} sh:flags ?oldFlags }`,
			`OPTIONAL { ${node} sh:languageIn ?oldLanguageIn . ?oldLanguageIn rdf:rest* ?langCell . ?langCell rdf:first ?langItem ; rdf:rest ?langNext }`,
			`OPTIONAL { ${node} sh:minInclusive ?oldMinInclusive }`,
			`OPTIONAL { ${node} sh:maxInclusive ?oldMaxInclusive }`,
			`OPTIONAL { ${node} sh:minExclusive ?oldMinExclusive }`,
			`OPTIONAL { ${node} sh:maxExclusive ?oldMaxExclusive }`
		].join('\n')
	};
}

/** Lexical forms of the rows of an `sh:in` read, without duplicates, in the order read. */
export function allowedValuesFromRows(rows: { value: string; datatype?: string }[]): string[] {
	return [...new Set(rows.map((r) => r.value))];
}
