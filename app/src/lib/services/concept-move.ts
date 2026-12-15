/**
 * Moving a concept to another vocabulary namespace (move-concept STORY-652). Pure: builds a `MovePlan`
 * that inventories every incoming reference before anything is written; the connector applies it in one
 * update (STORY-653). Unlike `concept-merge.ts`'s survivor/duplicate, there is only one concept here —
 * its own outgoing triples (labels, definitions, scheme membership, its own `skos:broader`/`related`/
 * mappings) travel with it automatically once the connector relocates everything with the old IRI as
 * subject, so this plan only inventories what points AT the concept from elsewhere: class links,
 * concept-valued property values, other concepts' incoming relations, and collection membership.
 */
import { conceptTitle, type Concept, type MappingKind } from './skos-concept';
import { RELATION_KINDS, isMappingKind } from './concept-relations';
import { CLASS_DEFINED_BY_CONCEPT_PREDICATE_IRI, SKOS, conceptIri } from '#lib/utils/iri.js';
import type { SkosCollection } from './skos-collection';

export interface IncomingReference {
	subjectIri: string;
	predicateIri: string;
}

export interface MoveInput {
	/** Every concept of the vocabulary the moved one belongs to; used to look it up and to title a
	 *  retargeted relation's other end in the preview text. */
	concepts: Concept[];
	/** Every class with a label, for the display label of a retargeted `rse:definedByConcept` link. */
	classes: { iri: string; label: string }[];
	/** IRIs of every concept-valued property (STORY-652: only the predicate matters for classification —
	 *  its domain class isn't needed since property IRIs are minted uniquely per property). */
	conceptPropertyIris: string[];
	collections: SkosCollection[];
	concept: string;
	currentNamespaceBaseIri: string;
	targetNamespaceBaseIri: string;
	/** Base IRIs of every namespace flagged `rse:vocabularyNamespace true`. */
	vocabularyNamespaces: string[];
	/** `fetchIncomingReferences(concept)` — everything in the repository pointing at the concept's current IRI. */
	incomingReferences: IncomingReference[];
}

export interface MovePlan {
	concept: string;
	targetNamespaceBaseIri: string;
	/** The IRI the concept will get in the target namespace; `''` when `error` is set. */
	newIri: string;
	/** Why the move cannot be done at all; the rest of the plan is then empty. */
	error: string | null;
	classLinks: { classIri: string; label: string }[];
	individualValues: { individualIri: string; predicateIri: string }[];
	/** Concepts whose `skos:broader` is the moved concept. */
	incomingBroader: string[];
	/** Concepts that state `skos:related` to the moved concept — the other direction (the moved concept's
	 *  own outgoing `skos:related`) is its own triple and travels with it; it needs no entry here. */
	incomingRelated: string[];
	incomingMappings: { concept: string; kind: MappingKind }[];
	/** Collections that hold the concept, with their members retargeted to the new IRI. */
	collections: { iri: string; ordered: boolean; members: string[] }[];
	/** An incoming reference this plan could not classify, left for the user to resolve manually. */
	warnings: string[];
	/** Human text for everything that moves, for the preview. */
	moves: string[];
}

function emptyPlan(input: Pick<MoveInput, 'concept' | 'targetNamespaceBaseIri'>, error: string): MovePlan {
	return {
		concept: input.concept, targetNamespaceBaseIri: input.targetNamespaceBaseIri, newIri: '', error,
		classLinks: [], individualValues: [], incomingBroader: [], incomingRelated: [], incomingMappings: [],
		collections: [], warnings: [], moves: []
	};
}

export function planMoveConcept(input: MoveInput): MovePlan {
	const { concept: conceptIriValue, concepts, targetNamespaceBaseIri, currentNamespaceBaseIri, vocabularyNamespaces } = input;
	if (!vocabularyNamespaces.includes(targetNamespaceBaseIri)) {
		return emptyPlan(input, 'The target namespace is not a vocabulary namespace');
	}
	if (targetNamespaceBaseIri === currentNamespaceBaseIri) {
		return emptyPlan(input, 'The concept is already in that namespace');
	}
	const concept = concepts.find((x) => x.iri === conceptIriValue);
	if (!concept) return emptyPlan(input, 'Concept not found');

	const label = concept.prefLabels.find((l) => l.text.trim())?.text.trim() ?? '';
	const newIri = conceptIri(label, concept.disambiguation, targetNamespaceBaseIri);
	const title = (otherIri: string) => {
		const found = concepts.find((x) => x.iri === otherIri);
		return found ? conceptTitle(found) : otherIri;
	};

	// `RELATION_KINDS` is `['related', ...MAPPING_KINDS]` (concept-relations.ts) — `skos:broader` has no
	// entry there (it's handled on its own below), mirroring that module's own related/mapping split.
	const relationKindByPredicate = new Map<string, (typeof RELATION_KINDS)[number]>(RELATION_KINDS.map((k) => [SKOS[k], k]));
	const conceptPropertySet = new Set(input.conceptPropertyIris);

	const classLinks: MovePlan['classLinks'] = [];
	const individualValues: MovePlan['individualValues'] = [];
	const incomingBroader: string[] = [];
	const incomingRelated: string[] = [];
	const incomingMappings: MovePlan['incomingMappings'] = [];
	const warnings: string[] = [];
	const moves: string[] = [];

	for (const ref of input.incomingReferences) {
		if (ref.predicateIri === CLASS_DEFINED_BY_CONCEPT_PREDICATE_IRI) {
			const clsLabel = input.classes.find((x) => x.iri === ref.subjectIri)?.label ?? ref.subjectIri;
			classLinks.push({ classIri: ref.subjectIri, label: clsLabel });
			moves.push(`Class "${clsLabel}" is now defined by the moved concept`);
			continue;
		}
		if (ref.predicateIri === SKOS.member) continue; // ordered/unordered membership: handled via `collections` below
		if (ref.predicateIri === SKOS.broader) {
			incomingBroader.push(ref.subjectIri);
			moves.push(`Narrower concept "${title(ref.subjectIri)}" retargeted`);
			continue;
		}
		const kind = relationKindByPredicate.get(ref.predicateIri);
		if (kind === 'related') {
			incomingRelated.push(ref.subjectIri);
			moves.push(`Related concept "${title(ref.subjectIri)}" retargeted`);
			continue;
		}
		if (kind && isMappingKind(kind)) {
			incomingMappings.push({ concept: ref.subjectIri, kind });
			moves.push(`Incoming ${kind} mapping from "${title(ref.subjectIri)}" retargeted`);
			continue;
		}
		if (conceptPropertySet.has(ref.predicateIri)) {
			individualValues.push({ individualIri: ref.subjectIri, predicateIri: ref.predicateIri });
			moves.push(`Property value on "${title(ref.subjectIri)}" retargeted`);
			continue;
		}
		warnings.push(`Unrecognized reference from <${ref.subjectIri}> via <${ref.predicateIri}> is not rewritten`);
	}

	const collections = input.collections
		.filter((col) => col.members.includes(conceptIriValue))
		.map((col) => {
			moves.push(`Membership of collection "${col.prefLabels[0]?.text ?? col.iri}"`);
			return { iri: col.iri, ordered: col.ordered, members: col.members.map((m) => (m === conceptIriValue ? newIri : m)) };
		});

	return {
		concept: conceptIriValue, targetNamespaceBaseIri, newIri, error: null,
		classLinks, individualValues, incomingBroader, incomingRelated, incomingMappings, collections, warnings, moves
	};
}
