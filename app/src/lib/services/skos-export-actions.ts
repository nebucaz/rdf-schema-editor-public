/**
 * What the Vocabulary page's export dialog asks for, turned into the files to download (skos-support STORY-414).
 * Pure: the page loads the data and hands the files to the browser; nothing is written anywhere.
 */
import { serializeSkosCsv } from './skos-export-csv';
import { serializeSkosTurtle, type SkosVocabulary } from './skos-export';
import { SKOS_SHAPES_TURTLE } from './skos-shapes';
import { primaryText, type Concept, type ConceptScheme } from './skos-concept';
import type { SkosCollection } from './skos-collection';

export interface ExportSettings {
	format: 'turtle' | 'csv';
	/** `''` exports every scheme. */
	schemeIri: string;
	/** Which vocab namespace to export (STORY-640); narrows alongside `schemeIri`, which is scoped to
	 *  this namespace's own schemes. `''` only while no vocab namespace is known yet. */
	namespaceBaseIri: string;
	includeEditorialNotes: boolean;
	includeProjectPredicates: boolean;
	classExactMatch: boolean;
	/** A companion `.shapes.ttl`; Turtle only. */
	includeShapes: boolean;
}

export const DEFAULT_EXPORT_SETTINGS: ExportSettings = {
	format: 'turtle',
	schemeIri: '',
	namespaceBaseIri: '',
	includeEditorialNotes: false,
	includeProjectPredicates: false,
	classExactMatch: false,
	includeShapes: false
};

export interface ExportFile {
	name: string;
	mime: string;
	content: string;
}

const slug = (text: string) =>
	text
		.normalize('NFD')
		.replace(/[̀-ͯ]/g, '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '');

export function buildExportFiles(vocab: SkosVocabulary, settings: ExportSettings, now: Date = new Date()): ExportFile[] {
	const scheme = vocab.schemes.find((s) => s.iri === settings.schemeIri);
	const base = `${(scheme && slug(primaryText(scheme.name))) || 'vocabulary'}-${now.toISOString().slice(0, 10)}`;
	const schemeIri = settings.schemeIri || undefined;
	if (settings.format === 'csv') {
		return [{ name: `${base}.csv`, mime: 'text/csv;charset=utf-8', content: serializeSkosCsv(vocab, { schemeIri }) }];
	}
	const files: ExportFile[] = [
		{
			name: `${base}.ttl`,
			mime: 'text/turtle',
			content: serializeSkosTurtle(vocab, {
				schemeIri,
				includeEditorialNotes: settings.includeEditorialNotes,
				includeProjectPredicates: settings.includeProjectPredicates,
				classExactMatch: settings.classExactMatch
			})
		}
	];
	if (settings.includeShapes) files.push({ name: `${base}.shapes.ttl`, mime: 'text/turtle', content: SKOS_SHAPES_TURTLE });
	return files;
}

export interface ExportLoadDeps {
	fetchConceptSchemes: (baseIri: string) => Promise<ConceptScheme[]>;
	fetchConcepts: (baseIri: string) => Promise<Concept[]>;
	fetchCollections: (baseIri: string) => Promise<SkosCollection[]>;
	/** Only called when `settings.classExactMatch` is set. */
	fetchClassLinks: () => Promise<{ classIri: string; conceptIri: string }[]>;
}

/** Loads `settings.namespaceBaseIri`'s own vocabulary and builds its export files (STORY-640) — the
 *  counterpart of `applyImport` on the import side: `buildExportFiles` stays pure and directly testable
 *  on an already-loaded vocabulary, this adds the one IO step the page used to do itself, always scoped
 *  to the chosen namespace rather than whichever one happened to be active. */
export async function runVocabularyExport(deps: ExportLoadDeps, settings: ExportSettings, now: Date = new Date()): Promise<ExportFile[]> {
	const [schemes, concepts, collections, classLinks] = await Promise.all([
		deps.fetchConceptSchemes(settings.namespaceBaseIri),
		deps.fetchConcepts(settings.namespaceBaseIri),
		deps.fetchCollections(settings.namespaceBaseIri),
		settings.classExactMatch ? deps.fetchClassLinks() : Promise.resolve([])
	]);
	return buildExportFiles({ schemes, concepts, collections, classLinks }, settings, now);
}
