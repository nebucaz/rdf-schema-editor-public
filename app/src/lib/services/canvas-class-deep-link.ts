/**
 * Pure resolution for the schema canvas's `?class=<iri>` deep link (class-instances STORY-693): the
 * Identities resource page's "Edit" action for a class row. No GraphDB, no Svelte — the caller
 * (`routes/+page.svelte`) does the actual join-the-workspace-then-open-edit-dialog side effects.
 */
export interface ClassDeepLinkTarget {
	iri: string;
	/** `false` when the class isn't yet a member of the active Workspace — the caller must add it
	 *  (`handleAddElementToWorkspace`) before a node, and so an edit dialog, can exist for it. */
	alreadyMember: boolean;
}

/** Resolves what `?class=<iri>` should do: `null` for a missing param or an IRI that isn't a
 *  declared `owl:Class` in the already-fetched schema (an invalid/unreachable value must degrade to
 *  a no-op, never a blocking error, per the story's AC) — otherwise the target class plus whether
 *  it's already on the active Workspace. */
export function resolveClassDeepLink(
	classIri: string | null,
	declaredClasses: readonly { iri: string }[],
	workspaceMemberIris: ReadonlySet<string>
): ClassDeepLinkTarget | null {
	if (!classIri) return null;
	if (!declaredClasses.some((c) => c.iri === classIri)) return null;
	return { iri: classIri, alreadyMember: workspaceMemberIris.has(classIri) };
}
