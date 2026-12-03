/**
 * `sh:severity` on a property shape (ontologist STORY-497): the picker's three levels and the SPARQL fragments the
 * connector writes. Violation is the SHACL default and is never written, so a shape without the triple stays
 * byte-identical on save. Reading goes through `parseSeverity` (shared vectors with the Go engine).
 */
import { parseSeverity, type SeverityLevel } from './validation-report-model';

export type ShapeSeverity = SeverityLevel;

const SH = 'http://www.w3.org/ns/shacl#';

/** The `sh:severity` triple a shape needs for `severity`, or null for Violation and for nothing chosen. */
export function severityConstraint(severity: ShapeSeverity | undefined): string | null {
	if (severity === 'warning') return 'sh:severity sh:Warning';
	if (severity === 'info') return 'sh:severity sh:Info';
	return null;
}

/** The severity a read `sh:severity` value stands for; absent or unknown values are Violation. */
export function severityFromIri(iri: string | undefined): ShapeSeverity {
	const { severity } = parseSeverity(iri ?? '');
	return severity === '' ? 'violation' : severity;
}

/**
 * The pieces of a `DELETE { } INSERT { } WHERE { }` update that replace a property shape's severity.
 * `undefined` means "the caller does not manage severity": nothing is deleted, so a hand-written value survives.
 * `violation` removes the triple; `warning` and `info` replace it.
 */
export function severityUpdate(severity: ShapeSeverity | undefined, node = '?propShape'): { del: string; insert: string; optional: string } {
	if (severity === undefined) return { del: '', insert: '', optional: '' };
	const constraint = severityConstraint(severity);
	return {
		del: `${node} sh:severity ?oldSeverity .`,
		insert: constraint ? `${node} ${constraint} .` : '',
		optional: `OPTIONAL { ${node} sh:severity ?oldSeverity }`
	};
}

export const SEVERITY_IRIS = { warning: `${SH}Warning`, info: `${SH}Info`, violation: `${SH}Violation` } as const;
