/**
 * Hierarchical Group/Term/Definition spreadsheet import (schemes-lang STORY-625): a name-indirected taxonomy
 * (a row's parent is *named* in its `Group` cell, not positioned, and a blank `Group` cell inherits the nearest
 * non-blank `Group` above it -- Excel fill-down) read into the same `ParsedImport` shape the Turtle and flat/
 * indented CSV readers already produce, so `buildImportPlan`/`selectImportWrites`/`applyImport` need no changes.
 * Pure: takes a pre-parsed `string[][]` of rows (header included), same shape `parseCsv` produces for a `.csv`
 * file and STORY-627's `.xlsx` reader will also produce. Validation checks (missing definition, conflicting
 * parent, self-reference, cycle, in-file near-duplicates) are STORY-626, added inside this same module.
 */
import { conceptIri, conceptSchemeIri } from '#lib/utils/iri.js';
import { findSimilarConcepts } from './skos-concept';
import { DEFAULT_IMPORT_LIMITS, ImportRefused, type ImportIssue, type ImportLimits, type ImportedConcept, type ImportedScheme, type ParsedImport, type SimilarEntry } from './skos-import';

const HEADER_ALIASES: Record<string, 'group' | 'term' | 'definition'> = {
	group: 'group',
	term: 'term',
	definition: 'definition',
	beschreibung: 'definition',
	description: 'definition',
	desc: 'definition'
};

function classifyHeader(header: string): 'group' | 'term' | 'definition' | null {
	return HEADER_ALIASES[header.trim().toLowerCase()] ?? null;
}

/** Whether `headers` looks like the Group/Term/Definition hierarchy format (both `Group` and `Term` present). */
export function isHierarchyCsvHeader(headers: string[]): boolean {
	const classified = new Set(headers.map(classifyHeader));
	return classified.has('group') && classified.has('term');
}

/** Splits a trailing "Label (Qualifier)" into its label and disambiguation: `validateConceptDraft`
 *  (`skos-concept.ts`) refuses a preferred label containing parentheses, and `rse:disambiguation` is
 *  exactly the field for that qualifier, so a name written that way (e.g. "Hypervisor (ESX)") imports as
 *  label "Hypervisor" with disambiguation "ESX" instead of being rejected. Only one well-formed trailing
 *  parenthetical is split; anything else (nested or stray parentheses, or nothing before the parenthesis)
 *  is left as the plain name, which still surfaces as today's "not imported" rejection on Apply. */
function splitDisambiguation(name: string): { label: string; disambiguation: string } {
	const m = /^(.+?)\s*\(([^()]+)\)\s*$/.exec(name);
	if (!m || !m[1].trim()) return { label: name, disambiguation: '' };
	return { label: m[1].trim(), disambiguation: m[2].trim() };
}

export interface HierarchyCsvOptions {
	/** The core vocabulary namespace; concept and scheme IRIs are minted under it. */
	coreBaseIri: string;
	/** Name of the one new scheme this import creates (the import dialog's taxonomy-name field). */
	taxonomyName: string;
	/** Tags every emitted `prefLabel`/`definition`/the scheme name; untagged when omitted. */
	language?: string;
	limits?: Partial<ImportLimits>;
}

interface DataRow {
	row: number;
	group: string;
	term: string;
	definition: string;
}

export function parseHierarchyCsv(rows: string[][], options: HierarchyCsvOptions): ParsedImport {
	const cap = { ...DEFAULT_IMPORT_LIMITS, ...options.limits };
	const errors: ImportIssue[] = [];
	const info: ImportIssue[] = [];
	const lang = options.language ?? '';

	const headers = (rows[0] ?? []).map((h) => h.trim());
	const columnIndex: Partial<Record<'group' | 'term' | 'definition', number>> = {};
	headers.forEach((h, i) => {
		const field = classifyHeader(h);
		if (field && columnIndex[field] === undefined) columnIndex[field] = i;
	});

	const dataRows: DataRow[] = [];
	for (let r = 1; r < rows.length; r++) {
		const cells = rows[r] ?? [];
		if (cells.every((c) => !c?.trim())) continue;
		const cell = (field: 'group' | 'term' | 'definition') => {
			const i = columnIndex[field];
			return i === undefined ? '' : (cells[i] ?? '').trim();
		};
		dataRows.push({ row: r + 1, group: cell('group'), term: cell('term'), definition: cell('definition') });
	}

	// Resolve blank `Group` cells by fill-down: a running "current group", updated by any row's non-blank
	// `Group`, used to fill any row whose `Group` is blank -- it persists across several consecutive blank rows.
	let currentGroup = '';
	const resolved: DataRow[] = dataRows.map((r, i) => {
		let group = r.group;
		if (!group) {
			if (i === 0) info.push({ code: 'blank-group-first-row', row: r.row, message: `Row ${r.row}: the first row's Group is blank, so there is nothing to fill down from` });
			group = currentGroup;
		} else {
			currentGroup = group;
		}
		return { ...r, group };
	});

	const names = new Set<string>();
	const firstRowOf = new Map<string, number>();
	const noteName = (name: string, row: number) => {
		if (!name) return;
		names.add(name);
		if (!firstRowOf.has(name)) firstRowOf.set(name, row);
	};
	const parentOf = new Map<string, string>();
	const definitionOf = new Map<string, string>();
	/** Every row naming a `Term` under a parent other than itself, for the conflicting-parent check. */
	const termOccurrences = new Map<string, { group: string; row: number }[]>();

	for (const r of resolved) {
		noteName(r.group, r.row);
		noteName(r.term, r.row);
		if (r.term) {
			if (r.term === r.group) {
				errors.push({ code: 'self-reference', row: r.row, message: `Row ${r.row}: "${r.term}" is its own group` });
			} else {
				if (!parentOf.has(r.term)) parentOf.set(r.term, r.group);
				(termOccurrences.get(r.term) ?? termOccurrences.set(r.term, []).get(r.term)!).push({ group: r.group, row: r.row });
			}
			if (r.definition) definitionOf.set(r.term, r.definition);
		} else if (r.group && r.definition) {
			definitionOf.set(r.group, r.definition);
		}
	}

	for (const [term, occurrences] of termOccurrences) {
		const groups = new Set(occurrences.map((o) => o.group));
		if (groups.size > 1) {
			const rowsText = occurrences.map((o) => o.row).join(' and ');
			errors.push({ code: 'conflicting-parent', row: occurrences[0].row, message: `Rows ${rowsText}: "${term}" has different parents (${[...groups].join(', ')})` });
		}
	}

	// Cycle: walking parentOf links from any name revisits a name already on the current path.
	const determined = new Set<string>();
	for (const name of names) {
		if (determined.has(name)) continue;
		const path: string[] = [];
		let cur: string | undefined = name;
		while (cur !== undefined && !determined.has(cur)) {
			const onPathAt = path.indexOf(cur);
			if (onPathAt >= 0) {
				const cycle = path.slice(onPathAt);
				errors.push({ code: 'cycle', message: `Cycle: ${[...cycle, cur].join(' → ')}` });
				cycle.forEach((n) => determined.add(n));
				break;
			}
			path.push(cur);
			cur = parentOf.get(cur);
		}
		path.forEach((n) => determined.add(n));
	}

	for (const name of names) {
		if (!definitionOf.get(name)?.trim()) {
			errors.push({ code: 'missing-definition', row: firstRowOf.get(name), message: `Row ${firstRowOf.get(name)}: "${name}" has no definition` });
		}
	}

	if (names.size > cap.maxConcepts) throw new ImportRefused(`The file has more than ${cap.maxConcepts} concepts`);

	const schemeIri = conceptSchemeIri(options.taxonomyName, options.coreBaseIri);
	const splitOf = new Map([...names].map((name) => [name, splitDisambiguation(name)]));
	const iriOf = new Map<string, string>(
		[...names].map((name) => {
			const { label, disambiguation } = splitOf.get(name)!;
			return [name, conceptIri(label, disambiguation, options.coreBaseIri)];
		})
	);
	for (const name of names) {
		const { label, disambiguation } = splitOf.get(name)!;
		if (disambiguation) {
			info.push({
				code: 'label-disambiguation-split',
				row: firstRowOf.get(name),
				message: `Row ${firstRowOf.get(name)}: "${name}" is imported as "${label}" with disambiguation "${disambiguation}" (a preferred label cannot contain parentheses)`
			});
		}
	}

	const concepts: ImportedConcept[] = [...names].map((name) => {
		const parent = parentOf.get(name);
		const { label, disambiguation } = splitOf.get(name)!;
		return {
			iri: iriOf.get(name)!,
			prefLabels: [{ text: label, lang }],
			disambiguation,
			altLabels: [],
			hiddenLabels: [],
			definitions: [{ text: definitionOf.get(name) ?? '', lang }],
			scopeNotes: [],
			notation: [],
			example: [],
			editorialNote: [],
			schemeIri,
			topConcept: !parent,
			broader: parent ? [iriOf.get(parent)!] : [],
			related: [],
			mappings: []
		};
	});

	const scheme: ImportedScheme = {
		iri: schemeIri,
		name: options.taxonomyName.trim() ? [{ text: options.taxonomyName.trim(), lang }] : [],
		description: [],
		title: '',
		creator: '',
		publisher: '',
		rights: ''
	};

	// In-file near-duplicates (e.g. "Clud-Plattform" vs. a "Cloud-Plattform" also present in the file): the same
	// edit-distance/normalisation logic `findSimilarConcepts` already uses against the loaded vocabulary,
	// against the other names of this file instead. Deduplicated so a pair is reported only once.
	const similar: SimilarEntry[] = [];
	const seenPairs = new Set<string>();
	for (const name of names) {
		const others = [...names].filter((n) => n !== name).map((n) => ({ iri: iriOf.get(n)!, prefLabels: [{ text: n, lang: '' }], altLabels: [] }));
		for (const m of findSimilarConcepts(name, others)) {
			const key = [iriOf.get(name)!, m.iri].sort().join('|');
			if (seenPairs.has(key)) continue;
			seenPairs.add(key);
			similar.push({ importedIri: iriOf.get(name)!, existingIri: m.iri, match: m.match, via: m.via, label: m.label });
		}
	}

	return { schemes: [scheme], concepts, collections: [], skipped: [], errors, info, similar };
}
