/**
 * RDF quad parsing/serialization for the "raw triples" view/editor (STORY-011/012), plus the pure
 * scope-selection logic shared by both the read (view) and write (save) paths so a selected
 * entity/relation's triples are computed identically everywhere. Uses `n3` (RDF/JS-compliant
 * terms/quads) as the one RDF representation in the codebase — chosen so STORY-013's validation
 * layer can operate on the same `Quad[]` without a second parsing pass.
 */
import { Parser, Writer, DataFactory, type Quad, type Quad_Object, type Term } from 'n3';
import { nodeShapeIri, SCHEMA_NAMESPACE, SHAPES_NAMESPACE, XSD_NAMESPACE } from '#lib/utils/iri.js';
import { namespaceGraphs, DEFAULT_NAMESPACE_BASE_IRI } from '#lib/config.js';
import type { SparqlBinding } from './sparql-connector';

export type { Quad };

// -- Vocabulary IRIs used by scope-selection and validation ------------------------------------

const RDF_NS = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#';
const RDFS_NS = 'http://www.w3.org/2000/01/rdf-schema#';
const OWL_NS = 'http://www.w3.org/2002/07/owl#';
export const SH_NS = 'http://www.w3.org/ns/shacl#';

export const RDF = {
	type: `${RDF_NS}type`,
	subject: `${RDF_NS}subject`,
	predicate: `${RDF_NS}predicate`,
	object: `${RDF_NS}object`,
	Statement: `${RDF_NS}Statement`
};
export const RDFS = {
	subClassOf: `${RDFS_NS}subClassOf`,
	domain: `${RDFS_NS}domain`,
	range: `${RDFS_NS}range`,
	label: `${RDFS_NS}label`,
	comment: `${RDFS_NS}comment`
};
export const OWL = {
	Class: `${OWL_NS}Class`,
	DatatypeProperty: `${OWL_NS}DatatypeProperty`,
	ObjectProperty: `${OWL_NS}ObjectProperty`,
	AnnotationProperty: `${OWL_NS}AnnotationProperty`,
	Ontology: `${OWL_NS}Ontology`
};
export const SH = {
	NodeShape: `${SH_NS}NodeShape`,
	property: `${SH_NS}property`,
	path: `${SH_NS}path`,
	targetClass: `${SH_NS}targetClass`,
	SPARQLConstraint: `${SH_NS}SPARQLConstraint`
};

/** DCAT/DCT/PROV vocabulary (data-catalog Story 001) — app-authored predicates the catalog
 *  generator writes as subject-position assertions, structurally like `OWL`/`SH` above rather
 *  than the reference-only `EXTERNAL_PREFIXES` mechanism (`iri.ts`). The sole source of truth for
 *  these IRIs across the codebase — no other file should hand-write a `dcat:`/`dct:`/`prov:` IRI
 *  string literal. Deliberately excluded from `VOCAB_FILTER`/`VOCAB_NAMESPACES` below: DCAT/DCT/PROV
 *  triples are app-authored data, not reasoner-injected vocabulary axioms, so they stay visible in
 *  the raw triples view. */
const DCAT_NS = 'http://www.w3.org/ns/dcat#';
const DCT_NS = 'http://purl.org/dc/terms/';
const PROV_NS = 'http://www.w3.org/ns/prov#';

export const DCAT = {
	Catalog: `${DCAT_NS}Catalog`,
	Dataset: `${DCAT_NS}Dataset`,
	Distribution: `${DCAT_NS}Distribution`,
	dataset: `${DCAT_NS}dataset`,
	distribution: `${DCAT_NS}distribution`,
	theme: `${DCAT_NS}theme`,
	keyword: `${DCAT_NS}keyword`,
	accessURL: `${DCAT_NS}accessURL`,
	mediaType: `${DCAT_NS}mediaType`
};
export const DCT = {
	title: `${DCT_NS}title`,
	description: `${DCT_NS}description`,
	identifier: `${DCT_NS}identifier`,
	publisher: `${DCT_NS}publisher`,
	creator: `${DCT_NS}creator`,
	rights: `${DCT_NS}rights`,
	license: `${DCT_NS}license`,
	created: `${DCT_NS}created`,
	modified: `${DCT_NS}modified`,
	conformsTo: `${DCT_NS}conformsTo`,
	format: `${DCT_NS}format`,
	/** Links a split dataset back to its parent entity's default dataset (data-catalog Story 020) —
	 *  "this dataset is part of that one," the DCT relation this codebase settled on over
	 *  `dct:hasPart`/`dct:source` for the split-dataset linkage. */
	isPartOf: `${DCT_NS}isPartOf`
};
export const PROV = {
	Agent: `${PROV_NS}Agent`,
	SoftwareAgent: `${PROV_NS}SoftwareAgent`,
	Activity: `${PROV_NS}Activity`,
	wasAttributedTo: `${PROV_NS}wasAttributedTo`,
	wasDerivedFrom: `${PROV_NS}wasDerivedFrom`,
	wasGeneratedBy: `${PROV_NS}wasGeneratedBy`,
	used: `${PROV_NS}used`,
	startedAtTime: `${PROV_NS}startedAtTime`,
	endedAtTime: `${PROV_NS}endedAtTime`
};

/** Prefixes for the human-facing Turtle view (STORY-011) — matches `semantic-crm`'s
 *  `gcrm-shema.ttl`/`gcrm-shapes.ttl` style, including a suffixed shapes prefix. Used as the
 *  default when no registered-namespace list is available; `buildDisplayPrefixes` (STORY-048)
 *  supersedes this with one `rse`/`rse_sh`/`rse_i`-shaped triple per registered namespace.
 *  `rse_i` (STORY-062) is the plain instances base individuals mint under — without it, a
 *  correctly-minted individual IRI has no matching prefix and falls back to a full absolute IRI.
 *  Suffix separator is `_`, not `-`: both are valid in a Turtle/SPARQL prefix name, but `-` isn't a
 *  `\w` word character, so generic identifier-based syntax highlighters (most editors/IDE
 *  extensions, e.g. VS Code's Stardog RDF Grammars) split a hyphenated prefix into broken tokens —
 *  this app's own hand-rolled `turtle-highlight.ts` handles `-` fine, but generated Turtle is read
 *  in plenty of tools that don't. */
const DISPLAY_PREFIXES = {
	rdf: RDF_NS,
	rdfs: RDFS_NS,
	owl: OWL_NS,
	xsd: XSD_NAMESPACE,
	sh: SH_NS,
	dcat: DCAT_NS,
	dct: DCT_NS,
	prov: PROV_NS,
	rse: SCHEMA_NAMESPACE,
	rse_sh: SHAPES_NAMESPACE,
	rse_i: `${DEFAULT_NAMESPACE_BASE_IRI}#`
};

/**
 * Builds the full display-prefix map (STORY-048): standard vocabulary prefixes plus, for every
 * registered namespace, two prefixes mirroring the default namespace's own `rse`/`rse_sh` pair —
 * `<prefix>` for its schema vocabulary IRI, `<prefix>_sh` for its shapes vocabulary IRI, and
 * `<prefix>_i` for its plain instances-base vocabulary IRI (STORY-062, individuals mint under the
 * namespace's plain base — without this entry they'd have no matching prefix and would render as
 * full absolute IRIs) — so the raw Turtle view can show and accept e.g. `core:BusinessProcess` for
 * any registered namespace, not just the default one. The default namespace is expected to already
 * be among `namespaces` (`fetchNamespaces()` includes it), so no separate `rse`/`rse_sh`/`rse_i`
 * entry is added here. Suffix separator is `_`, not `-` — see `DISPLAY_PREFIXES`'s doc comment.
 *
 * `externalVocabularies` (STORY-050) adds one flat prefix per entry — unlike a registered
 * namespace, an external vocabulary (e.g. `gist`, STORY-046) is only ever *referenced* (as an
 * `rdfs:subClassOf` target, say), never a graph this app writes to, so there's no schema/shapes
 * split to mirror. A namespace's own prefix always wins over a same-named external vocabulary
 * entry, since namespaces are this app's authoritative, locally-owned data.
 */
export function buildDisplayPrefixes(
	namespaces: { prefix: string; baseIri: string }[],
	externalVocabularies: { prefix: string; baseIri: string }[] = []
): Record<string, string> {
	const prefixes: Record<string, string> = {
		rdf: RDF_NS,
		rdfs: RDFS_NS,
		owl: OWL_NS,
		xsd: XSD_NAMESPACE,
		sh: SH_NS,
		dcat: DCAT_NS,
		dct: DCT_NS,
		prov: PROV_NS
	};
	for (const vocab of externalVocabularies) {
		if (!vocab.prefix) continue;
		prefixes[vocab.prefix] = vocab.baseIri;
	}
	for (const ns of namespaces) {
		if (!ns.prefix) continue;
		const graphs = namespaceGraphs(ns.baseIri);
		prefixes[ns.prefix] = `${graphs.schema}#`;
		prefixes[`${ns.prefix}_sh`] = `${graphs.shapes}#`;
		prefixes[`${ns.prefix}_i`] = `${graphs.instances}#`;
	}
	return prefixes;
}

export function isRdfType(q: Quad, typeIri: string): boolean {
	return q.predicate.value === RDF.type && q.object.value === typeIri;
}

/** Parses Turtle text into quads. Throws with the parser's own message, which includes
 *  line/column info (e.g. "Undefined prefix ... on line 3") — surfaced as-is to the editor UI. */
export function parseTurtle(text: string): Quad[] {
	return new Parser().parse(text);
}

/** Default datatype IRIs `n3.Writer` renders as a bare quoted literal (no `^^type` suffix) — a
 *  plain string literal's/`@lang` literal's *implicit* datatype is one of these, so treating them
 *  as "the datatype IRI is referenced" would mark `xsd`/`rdf` used by every schema regardless of
 *  whether any literal actually renders an explicit `^^xsd:...` suffix. Used only by
 *  `filterUsedPrefixes` below. */
const DEFAULT_LITERAL_DATATYPES = new Set([`${XSD_NAMESPACE}string`, `${RDF_NS}langString`]);

/**
 * Narrows a display-prefix map down to the entries a given quad set actually renders (a `@prefix`
 * a reader can't match to any triple in the body is just noise, and `buildDisplayPrefixes` always
 * returns one entry per *registered* namespace/external vocabulary regardless of whether this
 * particular export scope touches it). A prefix is "used" if its base IRI is a prefix of some
 * subject/predicate/object IRI, or of an explicit (non-default) literal datatype IRI, appearing in
 * `quads`. Over-inclusive by design when two entries share a base-IRI prefix relationship (e.g. a
 * namespace's plain base vs. its `/schema#` base) — picking the *rendered* prefix for a given term
 * is `n3.Writer`'s own job; this only decides whether an entry is dropped entirely.
 */
function filterUsedPrefixes(quads: Quad[], prefixes: Record<string, string>): Record<string, string> {
	const entries = Object.entries(prefixes);
	const used = new Set<string>();
	const checkIri = (iri: string) => {
		for (const [name, baseIri] of entries) {
			if (!used.has(name) && iri.startsWith(baseIri)) used.add(name);
		}
	};
	for (const q of quads) {
		if (used.size === entries.length) break;
		if (q.subject.termType === 'NamedNode') checkIri(q.subject.value);
		if (q.predicate.termType === 'NamedNode') checkIri(q.predicate.value);
		if (q.object.termType === 'NamedNode') checkIri(q.object.value);
		else if (q.object.termType === 'Literal' && !DEFAULT_LITERAL_DATATYPES.has(q.object.datatype.value)) {
			checkIri(q.object.datatype.value);
		}
	}
	return Object.fromEntries(entries.filter(([name]) => used.has(name)));
}

/** Serializes quads as human-facing Turtle with standard prefixes (STORY-011's view), plus
 *  whichever registered-namespace prefixes `prefixes` supplies (STORY-048's `buildDisplayPrefixes`)
 *  — defaults to the static `rse`/`rse_sh`-only map when no registered-namespace list is available.
 *  Only the subset of `prefixes` actually referenced by `quads` is emitted (`filterUsedPrefixes`). */
export function quadsToTurtle(quads: Quad[], prefixes: Record<string, string> = DISPLAY_PREFIXES): Promise<string> {
	return new Promise((resolve, reject) => {
		const writer = new Writer({ prefixes: filterUsedPrefixes(quads, prefixes) });
		writer.addQuads(quads);
		writer.end((err, result) => (err ? reject(err) : resolve(result)));
	});
}

/** Serializes quads as ground N-Triples with no prefixes — used inside a SPARQL `INSERT DATA`
 *  block, matching the rest of `sparql-connector.ts`'s style of always using full `<IRI>` forms. */
export function quadsToGroundTriples(quads: Quad[]): Promise<string> {
	return new Promise((resolve, reject) => {
		const writer = new Writer({ format: 'N-Triples' });
		writer.addQuads(quads);
		writer.end((err, result) => (err ? reject(err) : resolve(result)));
	});
}

/** Serializes quads as N-Quads (STORY-036's "Export quads" download) — each quad's graph term
 *  (set by `bindingToQuad`'s `graph` argument) is written out per line, unlike
 *  `quadsToGroundTriples`'s N-Triples which drops it. */
export function quadsToNQuads(quads: Quad[]): Promise<string> {
	return new Promise((resolve, reject) => {
		const writer = new Writer({ format: 'N-Quads' });
		writer.addQuads(quads);
		writer.end((err, result) => (err ? reject(err) : resolve(result)));
	});
}

// -- Schema/shapes partitioning (STORY-014) -----------------------------------------------------

/**
 * Splits a mixed `Quad[]` into the schema (`owl:Class`/`owl:*Property`/individuals), shapes
 * (`sh:NodeShape`/`sh:property`), and instances (reified-statement, relation-assertions Sprint 2)
 * buckets, per `research.md` §4.1: predicate-based (any `sh:*` predicate), blank-node-based (every
 * `sh:property` shape is a blank node), or an explicit `a sh:NodeShape` type declaration — the last
 * of these catches a `NodeShape` subject's own `rdf:type` triple regardless of which namespace it
 * was minted under (STORY-048 fix: the old `SHAPES_NAMESPACE`-prefix check only matched the
 * *default* namespace's shapes IRIs, so a non-default namespace's `<...core/shapes#FooShape> a
 * sh:NodeShape` triple fell through to the schema bucket — and, once round-tripped through a scoped
 * save, got written into that namespace's *schema* graph instead of its shapes graph). A reified
 * statement's subject is named, not blank (relation-assertions plan.md, "Reification pattern"),
 * so without a dedicated rule it would fall through to the schema bucket and clutter the Schema
 * tab of `TriplesPanel` alongside real TBox content (relation-assertions Story 004) — routed by
 * `rdf:subject`/`rdf:predicate`/`rdf:object` predicates or an `a rdf:Statement` type declaration.
 * Every input quad appears in exactly one output bucket.
 */
export function partitionQuads(quads: Quad[]): { schema: Quad[]; shapes: Quad[]; instances: Quad[] } {
	const schema: Quad[] = [];
	const shapes: Quad[] = [];
	const instances: Quad[] = [];
	// A NodeShape's own annotations (e.g. `arm-s:id`, `arm-s:qualityDimension`) stay with the shape.
	const nodeShapeSubjects = new Set(quads.filter((q) => isRdfType(q, SH.NodeShape)).map((q) => q.subject.value));
	for (const q of quads) {
		const isReifiedStatement =
			q.predicate.value === RDF.subject ||
			q.predicate.value === RDF.predicate ||
			q.predicate.value === RDF.object ||
			isRdfType(q, RDF.Statement);
		if (isReifiedStatement) {
			instances.push(q);
			continue;
		}
		const isShapesBucket =
			q.predicate.value.startsWith(SH_NS) ||
			q.subject.termType === 'BlankNode' ||
			nodeShapeSubjects.has(q.subject.value);
		(isShapesBucket ? shapes : schema).push(q);
	}
	return { schema, shapes, instances };
}

// -- Deterministic schema ordering (STORY-015) ---------------------------------------------------

/**
 * Orders the schema partition as: class, then that class's own properties, then (once STORY-019's
 * individuals land) that class's own individuals — then the next class, and so on — matching
 * `example-schema.ttl`/`gcrm-shema.ttl`'s layout instead of arrival order (`research.md` §4.5(a)).
 * Pure serialize-time computation: recomputed fresh on every call, nothing stored. Same-subject
 * quads end up adjacent so `n3.Writer` collapses them into one `;`-block.
 */
export function groupSchemaQuads(schemaQuads: Quad[]): Quad[] {
	/** `rdf:type` first, then alphabetically by predicate — so a subject's own quads sort the same
	 *  way no matter what order GraphDB happened to return them in (there's no `ORDER BY` on
	 *  `fetchWholeGraphQuads`, per `research.md` §4.6). */
	function predicateSortKey(q: Quad): string {
		return q.predicate.value === RDF.type ? '' : q.predicate.value;
	}

	const bySubject = new Map<string, Quad[]>();
	for (const q of schemaQuads) {
		const key = q.subject.value;
		const list = bySubject.get(key) ?? [];
		list.push(q);
		bySubject.set(key, list);
	}
	for (const list of bySubject.values()) {
		list.sort((a, b) => predicateSortKey(a).localeCompare(predicateSortKey(b)));
	}

	// Sorting subject keys themselves (rather than trusting arrival order, which
	// `fetchWholeGraphQuads` doesn't guarantee stable) is what makes the whole grouping a pure
	// function of the graph's *content* — required for AC 3's "byte-identical regardless of arrival
	// order", since first-appearance order is otherwise just a reflection of input order.
	const allSubjectKeys = [...bySubject.keys()].sort((a, b) => a.localeCompare(b));

	const classIris = allSubjectKeys.filter((key) =>
		(bySubject.get(key) ?? []).some((q) => isRdfType(q, OWL.Class))
	);
	const classIriSet = new Set(classIris);

	/** A subject's owning class: its `rdfs:domain` for a property, its `rdf:type` object for an
	 *  individual (STORY-019) — `undefined` for a class itself or anything without either. */
	function owningClass(key: string): string | undefined {
		const quads = bySubject.get(key) ?? [];
		const domainQuad = quads.find((q) => q.predicate.value === RDFS.domain);
		if (domainQuad) return domainQuad.object.value;
		const typeQuad = quads.find((q) => q.predicate.value === RDF.type && classIriSet.has(q.object.value));
		if (typeQuad) return typeQuad.object.value;
		return undefined;
	}

	const ownedBy = new Map<string, string[]>();
	const unowned: string[] = [];
	for (const key of allSubjectKeys) {
		if (classIriSet.has(key)) continue;
		const owner = owningClass(key);
		if (owner && classIriSet.has(owner)) {
			const list = ownedBy.get(owner) ?? [];
			list.push(key);
			ownedBy.set(owner, list);
		} else {
			unowned.push(key);
		}
	}

	const ordered: Quad[] = [];
	for (const classKey of classIris) {
		ordered.push(...(bySubject.get(classKey) ?? []));
		for (const ownedKey of ownedBy.get(classKey) ?? []) {
			ordered.push(...(bySubject.get(ownedKey) ?? []));
		}
	}
	for (const key of unowned) {
		ordered.push(...(bySubject.get(key) ?? []));
	}

	return ordered;
}

// -- Nested blank-node shapes serialization (STORY-016) ------------------------------------------

/**
 * Serializes the shapes partition with `sh:property` blank nodes nested inline
 * (`sh:property [ sh:path ...; sh:minCount 1 ]`) instead of `n3.Writer`'s default flat,
 * disconnected `_:b0` statement (`research.md` §4.3 spike). A blank-node subject referenced as the
 * object of exactly one other triple is pulled out of the top-level list and re-attached via
 * `writer.blank(...)`, recursively (arbitrary nesting depth). A blank node shared across more than
 * one reference (hand-edit-only case) can't be nested at more than one place, so it falls back to
 * ordinary labeled `_:` top-level output for that node only — the rest of the serialize still
 * succeeds.
 *
 * `n3.Writer.end()`'s callback fires synchronously when writing to a string (no stream target) —
 * confirmed against the installed `n3@1.26.0` — so this can return `string` directly rather than a
 * `Promise`, unlike `quadsToTurtle`.
 *
 * `prefixes` mirrors `quadsToTurtle`'s parameter (STORY-048) — defaults to the static
 * `rse`/`rse_sh`-only map when no registered-namespace list is available. Like `quadsToTurtle`,
 * only the subset of `prefixes` actually referenced by `quads` is emitted (`filterUsedPrefixes`).
 */
export function nestBlankNodes(quads: Quad[], prefixes: Record<string, string> = DISPLAY_PREFIXES): string {
	const bySubject = new Map<string, Quad[]>();
	for (const q of quads) {
		const key = `${q.subject.termType}|${q.subject.value}`;
		const list = bySubject.get(key) ?? [];
		list.push(q);
		bySubject.set(key, list);
	}

	const blankRefCount = new Map<string, number>();
	for (const q of quads) {
		if (q.object.termType === 'BlankNode') {
			blankRefCount.set(q.object.value, (blankRefCount.get(q.object.value) ?? 0) + 1);
		}
	}

	const writer = new Writer({ prefixes: filterUsedPrefixes(quads, prefixes) });
	const isNestable = (blankValue: string) => (blankRefCount.get(blankValue) ?? 0) === 1;

	function buildObject(term: Quad_Object): Quad_Object {
		if (term.termType === 'BlankNode' && isNestable(term.value)) {
			const own = bySubject.get(`BlankNode|${term.value}`) ?? [];
			return writer.blank(own.map((q) => ({ predicate: q.predicate, object: buildObject(q.object) })));
		}
		return term;
	}

	for (const subjectQuads of bySubject.values()) {
		const subject = subjectQuads[0].subject;
		if (subject.termType === 'BlankNode' && isNestable(subject.value)) continue; // nested elsewhere
		for (const q of subjectQuads) {
			writer.addQuad(q.subject, q.predicate, buildObject(q.object), q.graph);
		}
	}

	let result = '';
	writer.end((err, res) => {
		if (err) throw err;
		result = res;
	});
	return result;
}

// -- External dependency closure (workspace-export STORY-089) -----------------------------------

/** How many external dependency IRIs `resolveExternalDependencyClosure` will discover before
 *  stopping — a named cap (research.md §5's "dependency-closure cost") rather than a magic number,
 *  so a very densely cross-referenced schema can't make a workspace export grow unbounded. */
export const EXTERNAL_DEPENDENCY_CLOSURE_CAP = 200;

/**
 * Finds every class/property IRI referenced from `memberIris`' own `selectScope('schema')` output
 * (e.g. an `rdfs:subClassOf` superclass, or an individual's own ABox assertion pointing at another
 * declared resource) that is (a) locally declared somewhere in `allQuads` — per the caller-supplied
 * `declaredClassIris` — and (b) not already one of `memberIris`, so a workspace export
 * (`resolveExternalDependencyClosure`'s only caller, STORY-090) is self-contained enough to open in
 * an empty target repository.
 *
 * Computed to a fixpoint: a discovered dependency's own referenced dependencies are pulled in too,
 * transitively, by re-running the same scan against each newly discovered IRI. A cycle (two
 * external resources referencing each other, neither a workspace member) terminates correctly
 * rather than looping, since a dependency already in the closure is never re-queued. Stops
 * discovering further dependencies once `cap` is reached (`EXTERNAL_DEPENDENCY_CLOSURE_CAP` by
 * default) — the caller is responsible for surfacing that the cap was hit, not this function.
 *
 * Pure: operates entirely on the already-fetched `allQuads`, consistent with `selectScope`'s own
 * "single SPARQL round-trip" contract — never mutates or re-fetches.
 */
export function resolveExternalDependencyClosure(
	allQuads: Quad[],
	memberIris: Iterable<string>,
	declaredClassIris: Set<string>,
	cap: number = EXTERNAL_DEPENDENCY_CLOSURE_CAP
): Set<string> {
	const members = new Set(memberIris);
	const closure = new Set<string>();
	let frontier = [...members];

	while (frontier.length > 0 && closure.size < cap) {
		const nextFrontier: string[] = [];
		outer: for (const iri of frontier) {
			const scopeQuads = selectScope(allQuads, iri, 'schema');
			for (const q of scopeQuads) {
				if (q.object.termType !== 'NamedNode') continue;
				const target = q.object.value;
				if (members.has(target) || closure.has(target)) continue;
				if (!declaredClassIris.has(target)) continue;
				closure.add(target);
				nextFrontier.push(target);
				if (closure.size >= cap) break outer;
			}
		}
		frontier = nextFrontier;
	}

	return closure;
}

// -- Catalog scope selection (data-catalog Story 008/009) ---------------------------------------

/**
 * Selects the triples belonging to one `AuthoritativeEntity` subclass's generated catalog entry,
 * out of a namespace's whole `graphs.catalog` content — the catalog-graph analogue of
 * `selectScope`'s class-scope selection, but simpler: a dataset's own triples, plus (one hop) the
 * triples of anything it points at via `dcat:distribution`/`prov:wasGeneratedBy` (its Distribution
 * and Activity nodes). Deliberately excludes the shared `dcat:Catalog` container and any
 * `prov:Agent`/`SystemOfWork` individual a `prov:wasAttributedTo`/`wasDerivedFrom` triple points
 * at — those are either shared across every class in the namespace or owned by another namespace
 * entirely, not this one dataset's own scope.
 *
 * Also pulls in any attribute-level-override split dataset (data-catalog Story 020) — a
 * `dcat:Dataset` whose `dct:isPartOf` points back at `datasetIriValue` — plus its own one-hop
 * distribution/activity references, so a split dataset round-trips through the Catalog tab's
 * generate/edit/save loop the same way its parent dataset does.
 */
export function selectCatalogScope(catalogQuads: Quad[], datasetIriValue: string): Quad[] {
	const ownRefIris = (subject: string): string[] =>
		catalogQuads
			.filter(
				(q) =>
					q.subject.value === subject &&
					(q.predicate.value === DCAT.distribution || q.predicate.value === PROV.wasGeneratedBy) &&
					q.object.termType === 'NamedNode'
			)
			.map((q) => q.object.value);

	const own = catalogQuads.filter((q) => q.subject.value === datasetIriValue);
	const splitDatasetIris = [
		...new Set(
			catalogQuads
				.filter((q) => q.predicate.value === DCT.isPartOf && q.object.value === datasetIriValue)
				.map((q) => q.subject.value)
		)
	];
	const splitOwn = catalogQuads.filter((q) => splitDatasetIris.includes(q.subject.value));

	const refIris = new Set<string>([...ownRefIris(datasetIriValue), ...splitDatasetIris.flatMap(ownRefIris)]);
	const refQuads = catalogQuads.filter((q) => refIris.has(q.subject.value));
	return [...own, ...splitOwn, ...refQuads];
}

function termKey(term: Term): string {
	if (term.termType === 'Literal') {
		return `L|${term.value}|${term.datatype.value}|${term.language}`;
	}
	return `${term.termType}|${term.value}`;
}

/** Stable identity key for a quad *within one originating fetch* — safe for set membership and
 *  diffing since blank node labels are only meaningful relative to the query that produced them
 *  (see `selectScope`'s doc comment). Not meaningful across two independent SPARQL round-trips. */
export function quadKey(q: Quad): string {
	return `${termKey(q.subject)}|${termKey(q.predicate)}|${termKey(q.object)}`;
}

/** Converts one SPARQL-JSON `?s ?p ?o` result row into a quad, using the plain SPARQL 1.1 results
 *  JSON term types (`uri`/`literal`/`bnode`). `graph` (STORY-036) tags the quad with its originating
 *  named graph IRI — omitted (the default), the quad carries `DefaultGraph`, preserving every
 *  pre-existing call site's behavior (scope-selection/validation never look at the graph term). */
export function bindingToQuad(b: SparqlBinding, graph?: string): Quad {
	const s = b.s,
		p = b.p,
		o = b.o;
	const subject = s.type === 'bnode' ? DataFactory.blankNode(s.value) : DataFactory.namedNode(s.value);
	const predicate = DataFactory.namedNode(p.value);
	let object: Term;
	if (o.type === 'bnode') {
		object = DataFactory.blankNode(o.value);
	} else if (o.type === 'literal' || o.type === 'typed-literal') {
		object = o.datatype
			? DataFactory.literal(o.value, DataFactory.namedNode(o.datatype))
			: DataFactory.literal(o.value, o['xml:lang']);
	} else {
		object = DataFactory.namedNode(o.value);
	}
	return DataFactory.quad(subject, predicate, object, graph ? DataFactory.namedNode(graph) : undefined);
}

/** Which bucket of a scope's triples to select/save — `'all'` (default) preserves STORY-012/013's
 *  combined behavior; `'schema'`/`'shapes'` filter the same selection through STORY-014's
 *  `partitionQuads` rule (STORY-017), letting the Schema and Shapes tabs (STORY-018) save
 *  independently. */
/**
 * Triples-tabs STORY-601: one tab per graph. `'schema'` = `<base>/schema` (TBox), `'instances'` =
 * `<base>` (individuals + reified statements), `'shapes'` = `<base>/shapes`, `'vocab'` =
 * `<base>/vocab` (read-only; never part of a whole-graph selection), `'all'` = the first three.
 */
export type Partition = 'schema' | 'instances' | 'shapes' | 'vocab' | 'all';

/** Vocabulary types that mark a subject as schema/shapes metadata rather than an enumerated
 *  individual: anything typed one of these is a class/property/shape declaration. */
const META_TYPES = new Set<string>([OWL.Class, OWL.DatatypeProperty, OWL.ObjectProperty, SH.NodeShape]);

/** True if `subjectIri` (given its own quads within some already-scoped `Quad[]`) looks like an
 *  enumerated individual (STORY-019): it carries an `rdf:type` whose object isn't a meta type, and
 *  no meta type at all (so `a owl:DatatypeProperty, owl:FunctionalProperty` stays schema). */
export function looksLikeIndividual(quads: Quad[], subjectIri: string): boolean {
	const types = quads
		.filter((q) => q.subject.value === subjectIri && q.predicate.value === RDF.type)
		.map((q) => q.object.value);
	return types.some((t) => !META_TYPES.has(t)) && !types.some((t) => META_TYPES.has(t));
}

/** Splits `partitionQuads()`'s schema bucket (classes/properties **and** individuals) into
 *  individuals vs. TBox, grouped by subject so a multi-triple individual moves as one unit. */
export function splitInstancesFromSchema(schemaBucket: Quad[]): { instances: Quad[]; schema: Quad[] } {
	const bySubject = new Map<string, Quad[]>();
	for (const q of schemaBucket) {
		const key = `${q.subject.termType}|${q.subject.value}`;
		const list = bySubject.get(key) ?? [];
		list.push(q);
		bySubject.set(key, list);
	}
	const instances: Quad[] = [];
	const schema: Quad[] = [];
	for (const quads of bySubject.values()) {
		(looksLikeIndividual(quads, quads[0].subject.value) ? instances : schema).push(...quads);
	}
	return { instances, schema };
}

/** The strict tab ↔ graph classification: every quad lands in exactly one of the three graphs. */
export function partitionByGraph(quads: Quad[]): { schema: Quad[]; instances: Quad[]; shapes: Quad[] } {
	const { schema: mixed, shapes, instances: reified } = partitionQuads(quads);
	const { instances, schema } = splitInstancesFromSchema(mixed);
	return { schema, instances: [...instances, ...reified], shapes };
}

/**
 * Selects the triples in scope for a given canvas selection, out of the full set of quads for the
 * whole graph (STORY-011's scoping rule, reused unchanged for STORY-012's save-time "old scope"
 * computation so both paths agree on exactly the same triples):
 *
 * - `iri === null`: the whole graph.
 * - `iri` is an `owl:Class`: its own triples, plus its `sh:NodeShape`'s own triples, plus every
 *   `sh:property` blank node hanging off that shape (and *their* triples), plus its own individuals
 *   (STORY-019 — every `rdf:type <iri>` subject's own triples).
 * - `iri` is an `owl:DatatypeProperty`/`owl:ObjectProperty`: its own triples, plus (if found) the
 *   single `sh:property` blank node under its domain class's shape whose `sh:path` is this `iri`.
 *
 * `partition` (STORY-017) applies STORY-014's schema/shapes split as a final filter over this same
 * selection, rather than a second, independent selection algorithm — `'all'` (default) returns the
 * selection unfiltered.
 *
 * Must only ever be called with `allQuads` from a *single* SPARQL round-trip — blank node labels
 * are only guaranteed consistent within one query's result set, not across separate queries.
 */
export function selectScope(allQuads: Quad[], iri: string | null, partition: Partition = 'all'): Quad[] {
	const scoped = selectScopeUnfiltered(allQuads, iri);
	if (partition === 'all') return scoped;
	if (partition === 'vocab') return [];
	return partitionByGraph(scoped)[partition];
}

/**
 * The set of IRIs whose *incoming* relations belong to `classIri`'s own scope (Story 001):
 * `classIri` itself, plus every one of its own attributes (`owl:DatatypeProperty`/
 * `owl:ObjectProperty` with `rdfs:domain` = `classIri`) — e.g. `gov:itam gov:isMasterFor
 * core:applicationName` is surfaced directly from `core:Application`'s own scope rather than
 * requiring a user to check `core:applicationName`'s own scope, per this story's ADR. `quads` only
 * needs to contain `classIri`'s own namespace's triples (its attributes' `rdfs:domain` triples
 * live there) — computing this is independent of which namespace(s) the *incoming* relations
 * themselves live in, which is what makes it reusable for both the same-namespace case (inline
 * below) and the cross-namespace case (`SparqlConnector.fetchCrossNamespaceIncomingRelationQuads`).
 */
export function classIncomingRelationTargets(quads: Quad[], classIri: string): Set<string> {
	const ownAttributeIds = quads
		.filter(
			(q) =>
				q.predicate.value === RDFS.domain &&
				q.object.value === classIri &&
				quads.some(
					(t) =>
						t.subject.value === q.subject.value &&
						(isRdfType(t, OWL.DatatypeProperty) || isRdfType(t, OWL.ObjectProperty))
				)
		)
		.map((q) => q.subject.value);
	return new Set([classIri, ...ownAttributeIds]);
}

/**
 * Picks out ground triples in `quads` that assert one of `targets` as their object via a declared
 * `owl:ObjectProperty`/`owl:DatatypeProperty` predicate (Story 001) — an individual-sourced, ABox
 * assertion, e.g. `gov:itam gov:isMasterFor core:Application`. Restricting to predicates declared
 * *within this same `quads` set* naturally excludes RDFS/OWL/SH structural predicates
 * (`rdfs:subClassOf`, `rdfs:domain`, `rdfs:range`, `sh:*`, ...) — those are never declared with `a
 * owl:ObjectProperty`/`owl:DatatypeProperty` — so schema-level class-to-class relations (out of
 * scope for this story) never leak in even when the target resource's own `rdf:type` triple isn't
 * present in `quads`. `excludeSubjectIds` skips subjects already covered elsewhere (e.g. the
 * class-scope branch's own `individualIds`, to avoid duplicating triples `individualQuads` already
 * includes in full).
 */
export function filterIncomingRelationQuads(
	quads: Quad[],
	targets: Set<string>,
	excludeSubjectIds: Iterable<string> = []
): Quad[] {
	const excluded = new Set(excludeSubjectIds);
	const isUserDefinedProperty = (predicateValue: string) =>
		quads.some(
			(q) =>
				q.subject.value === predicateValue &&
				(isRdfType(q, OWL.ObjectProperty) || isRdfType(q, OWL.DatatypeProperty))
		);
	return quads.filter(
		(q) =>
			q.object.termType === 'NamedNode' &&
			targets.has(q.object.value) &&
			!excluded.has(q.subject.value) &&
			isUserDefinedProperty(q.predicate.value)
	);
}

function selectScopeUnfiltered(allQuads: Quad[], iri: string | null): Quad[] {
	if (iri === null) return allQuads;

	const own = allQuads.filter((q) => q.subject.value === iri);
	const isClass = own.some((q) => isRdfType(q, OWL.Class));

	if (isClass) {
		const shapeIri = nodeShapeIri(iri);
		const shapeOwn = allQuads.filter((q) => q.subject.value === shapeIri);
		const propertyShapeIds = shapeOwn
			.filter((q) => q.predicate.value === SH.property)
			.map((q) => q.object.value);
		const propertyShapeQuads = allQuads.filter((q) => propertyShapeIds.includes(q.subject.value));
		const individualIds = allQuads
			.filter((q) => isRdfType(q, iri))
			.map((q) => q.subject.value);
		const individualQuads = allQuads.filter((q) => individualIds.includes(q.subject.value));

		// Story 001: widen this class's scope to *incoming* relations too, within this same quad
		// set (typically one namespace's own triples) — cross-namespace incoming relations are
		// merged in separately by the connector (`fetchCrossNamespaceIncomingRelationQuads`), since
		// they live in triples this function is never given in the first place.
		const incomingTargets = classIncomingRelationTargets(allQuads, iri);
		const incomingRelationQuads = filterIncomingRelationQuads(allQuads, incomingTargets, individualIds);

		return [...own, ...shapeOwn, ...propertyShapeQuads, ...individualQuads, ...incomingRelationQuads];
	}

	const isProperty = own.some(
		(q) => isRdfType(q, OWL.DatatypeProperty) || isRdfType(q, OWL.ObjectProperty)
	);
	if (isProperty) {
		const domainQuad = own.find((q) => q.predicate.value === RDFS.domain);
		if (!domainQuad) return own;
		const shapeIri = nodeShapeIri(domainQuad.object.value);
		const propertyShapeIds = allQuads
			.filter((q) => q.subject.value === shapeIri && q.predicate.value === SH.property)
			.map((q) => q.object.value);
		const matchingId = propertyShapeIds.find((bnodeId) =>
			allQuads.some(
				(q) => q.subject.value === bnodeId && q.predicate.value === SH.path && q.object.value === iri
			)
		);
		if (!matchingId) return own;
		const propShapeQuads = allQuads.filter((q) => q.subject.value === matchingId);
		return [...own, ...propShapeQuads];
	}

	return own;
}
