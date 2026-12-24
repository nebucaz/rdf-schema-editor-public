/**
 * Resolves a class's canvas display name/description from its linked `skos:Concept`, when linked
 * (vocabulary-integration STORY-697). Pure; no GraphDB access, no store.
 */

import { primaryText, textIn, type Concept } from '#lib/services/skos-concept.js';

export interface ClassDisplay {
	displayName: string;
	ownDescription: string | null;
	conceptDescription: string | null;
}

export function resolveClassDisplay(
	cls: { label: string; comment: string | null },
	linkedConcept: Concept | null,
	preferredLang: string | undefined
): ClassDisplay {
	const conceptLabel = linkedConcept && preferredLang !== undefined ? textIn(linkedConcept.prefLabels, preferredLang) : '';
	const displayName = conceptLabel || cls.label;

	const conceptDescription = linkedConcept
		? primaryText(linkedConcept.definitions, preferredLang) || null
		: null;

	return {
		displayName,
		ownDescription: cls.comment,
		conceptDescription
	};
}
