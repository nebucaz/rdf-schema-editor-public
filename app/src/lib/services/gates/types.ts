/**
 * Quality gates (ontology-pipeline STORY-319). A gate is a pure function over the loaded schema that
 * returns findings. Gates only report: they never block a save or disable anything.
 */
import type { CompetencyQuestion, CompetencyQuestionRun } from '../competency-question';
import type { Governance } from '../governance';
import type { SkosCollection } from '../skos-collection';
import type { Concept } from '../skos-concept';
import type { FetchedSchema } from '../sparql-connector';

export const PIPELINE_STAGES = [
	'vocabulary',
	'metadata',
	'taxonomy',
	'thesaurus',
	'ontology',
	'knowledgeGraph',
	'governance'
] as const;

export type PipelineStage = (typeof PIPELINE_STAGES)[number];

export type GateSeverity = 'warning' | 'info';

/** A change the report can offer for a finding; applying it is the caller's decision. */
export interface GateFix {
	kind: 'retarget-concept';
	classIri: string;
	namespaceBaseIri: string;
	/** The concept the class should point to instead. */
	conceptIri: string;
	conceptLabel: string;
}

export interface GateFinding {
	gateId: string;
	stage: PipelineStage;
	severity: GateSeverity;
	/** The class, property, shape or individual the finding is about; the report links to it. */
	elementIri: string;
	message: string;
	fix?: GateFix;
	/** The languages this finding is about, in the same order as named in `message` (auto-translate-voc
	 *  STORY-674); only `incomplete-language-coverage` sets it today, so `gates/links.ts` can deep-link
	 *  into the Translate action pre-filled with the first one. Every other gate leaves it absent. */
	missingLanguages?: string[];
}

export interface GateOptions {
	/** Only run gates of these stages. Names that are no stage are ignored. */
	stages?: string[];
	/** The core vocabulary's concepts, for the vocabulary gates; without them those gates report nothing. */
	concepts?: Concept[];
	/** The vocabulary's collections. They group concepts without a hierarchy, so no gate may report them. */
	collections?: SkosCollection[];
	/** The vocabulary's concept schemes, for the type disjointness gate (concepts' own scheme links are used as well). */
	schemes?: { iri: string }[];
	/** The core namespace's governance settings; without them the governance gate reports nothing. */
	governance?: (Governance & { namespaceIri: string }) | null;
	/** The competency questions, for the question review gate; without them it reports nothing. */
	questions?: CompetencyQuestion[];
	/** The competency question runs, for the failing-question gate; without them it reports nothing. */
	runs?: CompetencyQuestionRun[];
	/** Months after which an untouched concept is stale; without it the stale-concept gate reports nothing. */
	staleAfterMonths?: number;
	/** Months between question reviews; defaults to a quarter. */
	reviewPeriodMonths?: number;
	/** The date to measure review ages from; defaults to now. */
	now?: Date;
}

export interface Gate {
	id: string;
	stage: PipelineStage;
	/** The schema variant the gate reads; `full` adds individuals. Absent means `schema` is enough. A gate given a
	 *  schema without what it needs reports nothing. */
	needs?: 'schema' | 'full';
	run(schema: FetchedSchema, options: GateOptions): GateFinding[];
}
