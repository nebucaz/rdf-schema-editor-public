/**
 * Pure model of the validation report (spec/validation-report-by-identity STORY-363): grouping,
 * sorting, counting and value text, shared by the view and the exports so both show the same thing.
 * No DOM, no fetch.
 */

/** One finding of `GET /validation/report` (`backend/internal/validation/check.go`'s `Violation`). */
export interface ValidationFinding {
	/** Stable finding id derived by the backend (`validation.FindingID`); never recomputed here. */
	id: string;
	individualIri: string;
	individualLabel: string;
	typeIri: string;
	path: string;
	constraint: string;
	message: string;
	ruleId: string;
	qualityDimension: string;
	shapeIri: string;
	/** The offending value; absent for minCount/maxCount and for a sh:sparql row without `?value`. */
	value?: string;
	/** `warning` or `info` (`sh:severity`); absent means Violation, the SHACL default. Not part of the finding id or `findingKey`. */
	severity?: FindingSeverity;
	/** IRI of the SHACL constraint component behind `constraint` (`sh:MinCountConstraintComponent`, ...), set by the engine. */
	sourceConstraintComponent?: string;
}

/** What the engine sends: Violation is the absence of the field. */
export type FindingSeverity = 'warning' | 'info';

/** Severity as shown and filtered: the three SHACL levels, most serious first. */
export type SeverityLevel = 'violation' | 'warning' | 'info';
export const SEVERITY_LEVELS: readonly SeverityLevel[] = ['violation', 'warning', 'info'];

const SH = 'http://www.w3.org/ns/shacl#';

/** Maps a `sh:severity` value to what a finding carries, like the engine's `validation.ParseSeverity`
 *  (vectors: `backend/testdata/golden/severity.json`). An unknown value is `known: false`: the finding stays a violation. */
export function parseSeverity(iri: string): { severity: FindingSeverity | ''; known: boolean } {
	if (iri === '' || iri === `${SH}Violation`) return { severity: '', known: true };
	if (iri === `${SH}Warning`) return { severity: 'warning', known: true };
	if (iri === `${SH}Info`) return { severity: 'info', known: true };
	return { severity: '', known: false };
}

/** The level of a finding; a missing or unrecognised value is a violation. */
export function severityLevel(f: { severity?: string }): SeverityLevel {
	return f.severity === 'warning' || f.severity === 'info' ? f.severity : 'violation';
}

export type ReportView = 'identity' | 'rule' | 'dimension' | 'none';

export interface FindingGroup {
	key: string;
	title: string;
	findings: ValidationFinding[];
}

export interface ReportSummary {
	findings: number;
	identities: number;
	byRule: { ruleId: string; count: number }[];
	byDimension: { dimension: string; count: number }[];
	/** Findings per severity level; `warning` and `info` only appear when a shape sets `sh:severity`. */
	bySeverity: Record<SeverityLevel, number>;
}

export interface ValueCell {
	kind: 'none' | 'literal' | 'iri' | 'datatype';
	text: string;
}

const compareText = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base' }) || (a < b ? -1 : a > b ? 1 : 0);

function bucket(findings: ValidationFinding[], keyOf: (f: ValidationFinding) => string): Map<string, ValidationFinding[]> {
	const out = new Map<string, ValidationFinding[]>();
	for (const f of findings) {
		const key = keyOf(f);
		const list = out.get(key);
		if (list) list.push(f);
		else out.set(key, [f]);
	}
	return out;
}

/** Named keys alphabetical, the empty key (shown as `emptyTitle`) last. */
function namedThenEmpty(map: Map<string, ValidationFinding[]>, emptyTitle: string): FindingGroup[] {
	const named = [...map.keys()].filter((k) => k !== '').sort(compareText);
	const keys = map.has('') ? [...named, ''] : named;
	return keys.map((key) => ({ key, title: key === '' ? emptyTitle : key, findings: map.get(key)! }));
}

export function groupFindings(findings: ValidationFinding[], view: ReportView): FindingGroup[] {
	if (findings.length === 0) return [];
	switch (view) {
		case 'none':
			return [{ key: 'all', title: 'All findings', findings: [...findings] }];
		case 'rule':
			return namedThenEmpty(bucket(findings, (f) => f.ruleId?.trim() ?? ''), 'No rule id');
		case 'dimension':
			return namedThenEmpty(bucket(findings, (f) => f.qualityDimension?.trim() ?? ''), 'Unspecified');
		case 'identity':
			return [...bucket(findings, (f) => f.individualIri)]
				.map(([key, rows]) => ({ key, title: rows[0].individualLabel || key, findings: rows }))
				.sort((a, b) => b.findings.length - a.findings.length || compareText(a.title, b.title) || compareText(a.key, b.key));
	}
}

function counts(keys: string[]): { key: string; count: number }[] {
	const map = new Map<string, number>();
	for (const key of keys) map.set(key, (map.get(key) ?? 0) + 1);
	return [...map].map(([key, count]) => ({ key, count })).sort((a, b) => b.count - a.count || compareText(a.key, b.key));
}

export function summarize(findings: ValidationFinding[]): ReportSummary {
	return {
		findings: findings.length,
		identities: new Set(findings.map((f) => f.individualIri)).size,
		byRule: counts(findings.map((f) => f.ruleId?.trim() ?? '')).map(({ key, count }) => ({ ruleId: key, count })),
		byDimension: counts(findings.map((f) => f.qualityDimension?.trim() ?? '')).map(({ key, count }) => ({ dimension: key, count })),
		bySeverity: {
			violation: findings.filter((f) => severityLevel(f) === 'violation').length,
			warning: findings.filter((f) => severityLevel(f) === 'warning').length,
			info: findings.filter((f) => severityLevel(f) === 'info').length
		}
	};
}

/** What the Value column shows. The view turns `iri` and `datatype` into CURIEs and quotes `literal`
 *  so that `""` and `"  "` are visible. */
export function valueCell(f: ValidationFinding): ValueCell {
	if (f.value === undefined) return { kind: 'none', text: '' };
	if (f.constraint === 'datatype') return { kind: 'datatype', text: f.value };
	if (f.constraint === 'class') return { kind: 'iri', text: f.value };
	return { kind: 'literal', text: f.value };
}

/** The stable key of a finding: never the value, the message or the label. */
export function findingKey(f: ValidationFinding): string {
	return [f.individualIri, f.ruleId, f.path, f.constraint].join('\u0000');
}

/** The findings of the chosen severity levels; an empty or complete selection shows everything (the default). */
export function filterBySeverity<T extends { severity?: string }>(findings: T[], levels: ReadonlySet<SeverityLevel>): T[] {
	if (levels.size === 0 || levels.size === SEVERITY_LEVELS.length) return findings;
	return findings.filter((f) => levels.has(severityLevel(f)));
}
