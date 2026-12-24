/**
 * Namespace + named-graph configuration (spec/named-graphs/research.md §12 Decisions 1-3):
 * every namespace (this app's pre-existing default one included) is derived from a single base
 * IRI via `namespaceGraphs()`/`iri.ts`'s minting functions, rather than three independently
 * configured constants. The default namespace's base IRI is runtime configuration served by the
 * backend (`GET /api/config`, spec/static-frontend STORY-004/011) — a static build has no server
 * environment to read it from. It is fetched once, with a top-level await, so every module-level
 * constant derived from it (`iri.ts`, `turtle.ts`) sees the real value; tests and builds (no
 * browser) use the fallback below.
 */

import { apiUrl } from '#lib/utils/urls.js';

const FALLBACK_SCHEMA_NAMESPACE = 'http://ld.pageagent.com/rdf-schema-editor/schema#';

/** Drops a trailing `#`, then a trailing `/schema`, from a raw namespace value. */
export function defaultNamespaceBaseIriFrom(raw: string): string {
	const withoutFragment = raw.endsWith('#') ? raw.slice(0, -1) : raw;
	return withoutFragment.endsWith('/schema')
		? withoutFragment.slice(0, -'/schema'.length)
		: withoutFragment;
}

/** The external issue tracker the backend links to (`ISSUE_TRACKER_*`); the URL template stays server-side. */
export interface IssueTrackerConfig {
	name: string;
	enabled: boolean;
}

const NO_ISSUE_TRACKER: IssueTrackerConfig = { name: '', enabled: false };

/** The ServiceNow ticket integration (`serviceNow` in `/config`); with `enabled` false no ticket control renders. */
export interface ServiceNowConfig {
	enabled: boolean;
	name: string;
	/** The most tickets one bulk run creates; the rest is deferred. */
	bulkCap: number;
	/** False when automatic sync is paused (`SERVICENOW_SYNC_ENABLED=false`); manual creation still works. */
	syncEnabled: boolean;
}

const NO_SERVICE_NOW: ServiceNowConfig = { enabled: false, name: '', bulkCap: 0, syncEnabled: false };

export type RuntimeConfigResult =
	| {
			ok: true;
			defaultNamespaceBaseIri: string;
			devLoginEnabled: boolean;
			issueTracker: IssueTrackerConfig;
			/** How often the heartbeat poll (session-heartbeat STORY-004) checks for a gone-stale session. */
			sessionHeartbeatIntervalSeconds: number;
			serviceNow: ServiceNowConfig;
			translationEnabled: boolean;
			assistantEnabled: boolean;
			conceptWriterEnabled: boolean;
			questionWriterEnabled: boolean;
	  }
	| { ok: false; message: string };

/** Fetches and validates `/api/config`; never throws — a failure comes back as `{ ok: false }`. */
export async function loadRuntimeConfig(fetchFn: typeof fetch): Promise<RuntimeConfigResult> {
	try {
		const url = apiUrl('/config');
		const response = await fetchFn(url);
		if (!response.ok) return { ok: false, message: `GET ${url} returned ${response.status}` };
		const body = (await response.json()) as {
			defaultNamespaceBaseIri?: unknown;
			devLoginEnabled?: unknown;
			issueTracker?: { name?: unknown; enabled?: unknown } | null;
			sessionHeartbeatIntervalSeconds?: unknown;
			serviceNow?: { enabled?: unknown; name?: unknown; bulkCap?: unknown; syncEnabled?: unknown } | null;
			translation?: { enabled?: unknown } | null;
			assistant?: { enabled?: unknown } | null;
			conceptWriter?: { enabled?: unknown } | null;
			questionWriter?: { enabled?: unknown } | null;
		};
		if (typeof body.defaultNamespaceBaseIri !== 'string' || !body.defaultNamespaceBaseIri) {
			return { ok: false, message: `GET ${url} returned no defaultNamespaceBaseIri` };
		}
		return {
			ok: true,
			defaultNamespaceBaseIri: defaultNamespaceBaseIriFrom(body.defaultNamespaceBaseIri),
			devLoginEnabled: body.devLoginEnabled === true,
			issueTracker: {
				name: typeof body.issueTracker?.name === 'string' ? body.issueTracker.name : '',
				enabled: body.issueTracker?.enabled === true
			},
			sessionHeartbeatIntervalSeconds:
				typeof body.sessionHeartbeatIntervalSeconds === 'number' && body.sessionHeartbeatIntervalSeconds > 0
					? body.sessionHeartbeatIntervalSeconds
					: 600,
			serviceNow: {
				enabled: body.serviceNow?.enabled === true,
				name: typeof body.serviceNow?.name === 'string' ? body.serviceNow.name : '',
				bulkCap: typeof body.serviceNow?.bulkCap === 'number' ? body.serviceNow.bulkCap : 0,
				syncEnabled: body.serviceNow?.syncEnabled === true
			},
			translationEnabled: body.translation?.enabled === true,
			assistantEnabled: body.assistant?.enabled === true,
			conceptWriterEnabled: body.conceptWriter?.enabled === true,
			questionWriterEnabled: body.questionWriter?.enabled === true
		};
	} catch (e) {
		return { ok: false, message: e instanceof Error ? e.message : String(e) };
	}
}

const inBrowser = typeof window !== 'undefined' && import.meta.env.MODE !== 'test';
const loaded: RuntimeConfigResult | null = inBrowser ? await loadRuntimeConfig(fetch) : null;

/** Set when the browser could not load `/api/config`; the root layout turns it into a blocking error. */
export const runtimeConfigError: string | null = loaded && !loaded.ok ? loaded.message : null;

/** Whether the backend offers the dev login (`POST /api/auth/dev-login`); false until loaded. */
export const DEV_LOGIN_ENABLED: boolean = loaded?.ok ? loaded.devLoginEnabled : false;

/** The external issue tracker issues link to; disabled until loaded and in tests and builds. */
export const ISSUE_TRACKER: IssueTrackerConfig = loaded?.ok ? loaded.issueTracker : NO_ISSUE_TRACKER;

/** How often the session-heartbeat poll (session-heartbeat STORY-004) checks `GET /me` for a
 *  gone-stale session, in seconds; falls back to the backend's own default (600) until loaded and
 *  in tests/builds. */
export const SESSION_HEARTBEAT_INTERVAL_SECONDS: number = loaded?.ok ? loaded.sessionHeartbeatIntervalSeconds : 600;

/** The ServiceNow ticket integration; off until loaded and in tests and builds. */
export const SERVICE_NOW: ServiceNowConfig = loaded?.ok ? loaded.serviceNow : NO_SERVICE_NOW;

/** Whether a translation provider is configured (`POST /api/translation/translate`); false until loaded and in tests/builds. */
export const TRANSLATION_ENABLED: boolean = loaded?.ok ? loaded.translationEnabled : false;

/** Whether the chat assistant is configured (`POST /api/assistant/chat`); false until loaded and in tests/builds. */
export const ASSISTANT_ENABLED: boolean = loaded?.ok ? loaded.assistantEnabled : false;

/** Whether the AI concept writer is configured (`POST /api/conceptwriter/generate`); false until loaded and in tests/builds. */
export const CONCEPT_WRITER_ENABLED: boolean = loaded?.ok ? loaded.conceptWriterEnabled : false;

/** Whether the AI competency-question writer is configured (`POST /api/questionwriter/generate-questions`,
 *  `POST /api/questionwriter/generate-query`); false until loaded and in tests/builds. */
export const QUESTION_WRITER_ENABLED: boolean = loaded?.ok ? loaded.questionWriterEnabled : false;

/**
 * The default (pre-existing, backend-configured) namespace's base IRI — the single seed value every
 * namespace-aware feature derives its three storage graphs (`namespaceGraphs()`) and IRI-minting
 * prefix (`iri.ts`) from (STORY-025). Replaces the old independent `SCHEMA_NAMESPACE`/
 * `SHAPES_NAMESPACE`/`SCHEMA_GRAPH` constants.
 */
export const DEFAULT_NAMESPACE_BASE_IRI = loaded?.ok
	? loaded.defaultNamespaceBaseIri
	: defaultNamespaceBaseIriFrom(FALLBACK_SCHEMA_NAMESPACE);

export interface NamespaceGraphs {
	/** Graph individuals/instance data lives in — the namespace's base IRI itself. */
	instances: string;
	/** Graph classes and properties (TBox) live in. */
	schema: string;
	/** Graph SHACL shapes live in. */
	shapes: string;
	/** Graph generated DCAT/PROV catalog triples live in (data-catalog Story 002). */
	catalog: string;
	/** Graph SKOS concepts live in (ontology-pipeline STORY-321). Present only for the core
	 *  namespace marked `vocabularyNamespace`; every other namespace has no vocab graph. */
	vocab?: string;
}

/**
 * Derive a namespace's four storage graphs from its base IRI alone (research.md §12 Decision 1;
 * `catalog` added by data-catalog Story 002). Path-segment suffixes (`/schema`, `/shapes`,
 * `/catalog`), not fragment suffixes (`#schema`, `#shapes`, `#catalog`) — reserves `#` exclusively
 * for a resource's local name within the namespace, so e.g. a class literally named "catalog" can
 * never mint an IRI textually identical to the catalog graph's own identifier. Normalizes away a
 * trailing slash on `baseIri` so callers can pass either form without producing a `//schema`
 * double-slash. `{ vocab: true }` opts in the fourth `/vocab` graph, which only the one core
 * namespace carries (STORY-321); callers learn that from the namespace's marker, never guess it.
 */
export function namespaceGraphs(baseIri: string, options?: { vocab?: boolean }): NamespaceGraphs {
	const base = baseIri.endsWith('/') ? baseIri.slice(0, -1) : baseIri;
	return {
		instances: base,
		schema: `${base}/schema`,
		shapes: `${base}/shapes`,
		catalog: `${base}/catalog`,
		...(options?.vocab ? { vocab: `${base}/vocab` } : {})
	};
}

/** The reverse of `namespaceGraphs(base, { vocab: true }).vocab` (move-concept STORY-650): given a
 *  graph IRI, returns its owning namespace's base IRI if it is a `/vocab` graph, else `null` — used
 *  to report a `skos:Concept` row's owning namespace instead of the raw vocab graph it was found in. */
export function namespaceOfVocabGraph(graphIri: string): string | null {
	const suffix = '/vocab';
	return graphIri.endsWith(suffix) ? graphIri.slice(0, -suffix.length) : null;
}

/** The reverse of `namespaceGraphs(base).schema`/`.shapes` (class-instances STORY-689/690): given a
 *  graph IRI, returns its owning namespace's base IRI if it is a `/schema` or `/shapes` graph, else
 *  `null` — mirrors `namespaceOfVocabGraph`, used to report a class/property/node-shape row's owning
 *  namespace instead of the raw TBox/shapes graph it was found in. */
export function namespaceOfConstructGraph(graphIri: string): string | null {
	for (const suffix of ['/schema', '/shapes']) {
		if (graphIri.endsWith(suffix)) return graphIri.slice(0, -suffix.length);
	}
	return null;
}

/** A concept/scheme/collection IRI (`<base>/vocab#Local`, minted by `conceptIri`/`conceptSchemeIri`/
 *  `collectionIri` in `iri.ts`) already encodes its owning vocabulary namespace, so the ConceptPicker
 *  (ontology-pipeline STORY-664) can show which vocabulary a merged concept came from without a server
 *  round trip. `null` when the IRI has no `#` (so no `/vocab` graph can be recovered from it). */
export function namespaceOfConceptIri(conceptIri: string): string | null {
	const hashIndex = conceptIri.indexOf('#');
	return hashIndex === -1 ? null : namespaceOfVocabGraph(conceptIri.slice(0, hashIndex));
}

const DEFAULT_GRAPHS = namespaceGraphs(DEFAULT_NAMESPACE_BASE_IRI);

/**
 * The default namespace's IRI-minting prefixes — `<base>#LocalName` per resource kind (research.md
 * §12 Decision 2). Equivalent to the old `SCHEMA_NAMESPACE`/`SHAPES_NAMESPACE` constants' values,
 * now derived from `DEFAULT_NAMESPACE_BASE_IRI` instead of being read from `.env` independently.
 */
export const SCHEMA_NAMESPACE = `${DEFAULT_GRAPHS.schema}#`;
export const SHAPES_NAMESPACE = `${DEFAULT_GRAPHS.shapes}#`;

/**
 * The named graph the default namespace's pre-migration mixed schema+shapes triples still live in
 * (issue #1) — every query in `sparql-connector.ts` is scoped to this graph via `FROM`/`WITH`/
 * `GRAPH`, until STORY-028 migrates the default namespace onto the three-graph layout above.
 */
export const SCHEMA_GRAPH = `${DEFAULT_NAMESPACE_BASE_IRI}/graph`;
