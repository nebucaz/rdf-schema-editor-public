/** Whether a canvas class shows the "no concept" badge (ontology-pipeline STORY-325). */
export function showNoConceptBadge(input: {
	/** The user's toggle. */
	enabled: boolean;
	/** A namespace is marked as the vocabulary namespace; without one there is nothing to link to. */
	vocabularyExists: boolean;
	definedByConcept: string | undefined;
}): boolean {
	return input.enabled && input.vocabularyExists && !input.definedByConcept;
}

/** Whether any namespace is flagged as a vocabulary namespace (STORY-643) — `≥1`, not a singular pick, so
 *  the badge stays available once more than one namespace carries `rse:vocabularyNamespace true`. */
export function hasVocabularyNamespace(namespaces: { vocabulary: boolean }[]): boolean {
	return namespaces.some((n) => n.vocabulary);
}
