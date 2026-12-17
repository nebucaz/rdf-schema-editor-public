/**
 * Serializers for the Change Log export (spec/governance STORY-658): pure functions from what is on
 * screen to a string, mirroring `validation-report-export.ts`. Nothing is persisted or sent anywhere.
 * Entries are already filtered by the caller (the active Term/Question/Version filter), so an export
 * naturally reflects what is on screen.
 */
import { toCsv } from '#lib/utils/csv.js';
import type { ChangeLogItem } from './change-log.js';

export type ExportKind = 'csv' | 'json' | 'md';

export function exportFilename(kind: ExportKind, asOf: Date): string {
	return `change-log-${asOf.toISOString().slice(0, 10)}.${kind}`;
}

const CSV_COLUMNS = ['when', 'who', 'kind', 'summary', 'rationale', 'term', 'question', 'changeKind', 'version'];

export function changeLogToCsv(entries: ChangeLogItem[]): string {
	const rows = entries.map((e) => [e.changedAt, e.changedBy, e.kind, e.summary, e.rationale, e.term, e.question, e.changeKind, e.version]);
	return toCsv(CSV_COLUMNS, rows);
}

export function changeLogToJson(entries: ChangeLogItem[]): string {
	return JSON.stringify(entries, null, 2);
}

/** Escapes text for a Markdown table cell: pipes and newlines, as `validation-report-export.ts` does. */
function cell(text: string): string {
	return text.replace(/[\\`*[\]|]/g, (c) => `\\${c}`).replace(/\r?\n|\r/g, ' ');
}

export function changeLogToMarkdown(entries: ChangeLogItem[]): string {
	const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
	const lines = ['# Change log', '', plural(entries.length, 'entry', 'entries'), ''];
	if (entries.length === 0) {
		lines.push('No entries.');
		return lines.join('\n') + '\n';
	}
	const head = ['When', 'Who', 'Kind', 'What', 'Why', 'Term', 'Question', 'Version'];
	lines.push(`| ${head.join(' | ')} |`, `| ${head.map(() => '---').join(' | ')} |`);
	for (const e of entries) {
		const cols = [
			e.changedAt.slice(0, 16).replace('T', ' '),
			cell(e.changedBy),
			e.kind,
			cell(e.summary),
			cell(e.rationale),
			cell(e.term),
			cell(e.question),
			cell(e.version)
		];
		lines.push(`| ${cols.join(' | ')} |`);
	}
	return lines.join('\n') + '\n';
}
