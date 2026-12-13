/**
 * Scheme ids (skos-support STORY-427, multi-namespace STORY-636): the `?scheme=` value of `/review/scheme`,
 * built like the report ids of `report-id.ts`: the local name for a scheme in one of the known vocab
 * namespaces, else `~` + base64url(IRI). The id is only ever compared with the IRIs of fetched schemes; it
 * is never interpolated into a query.
 *
 * With more than one vocab namespace, a bare local name alone can't say which namespace it came from (two
 * namespaces can each have a scheme called "Workforce"). The rule this module keeps both sides of: the
 * *earliest* namespace in `vocabBaseIris` order that owns a scheme with a given local name keeps the bare
 * id; every other namespace's same-named scheme falls back to `~base64` so it can never collide with that
 * first one. `resolveScheme` mirrors this on the way back — for a bare id it tries each namespace's
 * `<base>#id` in the same order and returns whichever one is actually among the fetched schemes, so the
 * single-namespace case (and the "no other namespace defines the same name" case) needs no `?ns=` at all.
 */
import { fromBase64Url, toBase64Url } from '../utils/base64url';

const LOCAL_NAME = /^[A-Za-z0-9_-]+$/;
const ENCODED = /^~[A-Za-z0-9_-]+$/;

/** `knownSchemeIris` is every scheme IRI currently known across *all* vocab namespaces, not just this
 *  one — needed to tell whether some earlier namespace in `vocabBaseIris` already claimed this local name. */
export function schemeIdForIri(iri: string, vocabBaseIris: readonly string[], knownSchemeIris: readonly string[] = []): string {
	const ownerIndex = vocabBaseIris.findIndex((base) => iri.startsWith(`${base}#`) && LOCAL_NAME.test(iri.slice(base.length + 1)));
	if (ownerIndex === -1) return `~${toBase64Url(iri)}`;
	const local = iri.slice(vocabBaseIris[ownerIndex].length + 1);
	const claimedByEarlierNamespace = vocabBaseIris.slice(0, ownerIndex).some((earlier) => knownSchemeIris.includes(`${earlier}#${local}`));
	return claimedByEarlierNamespace ? `~${toBase64Url(iri)}` : local;
}

/** Every IRI a bare local-name id could mean, one per known vocab namespace in order — the caller
 *  (`resolveScheme`) picks whichever one is actually among the fetched schemes. `[]` for anything that is
 *  not a well-formed scheme id. A `~base64` id needs no guessing: it already encodes one exact IRI. */
export function iriForSchemeId(id: string, vocabBaseIris: readonly string[]): string[] {
	if (LOCAL_NAME.test(id)) return vocabBaseIris.map((base) => `${base}#${id}`);
	if (!ENCODED.test(id)) return [];
	const iri = fromBase64Url(id.slice(1));
	return iri && /^https?:\/\/[^\s<>"{}|\\^`]+$/.test(iri) ? [iri] : [];
}

/** The scheme an id names among the fetched ones, searching every candidate namespace in order; `null`
 *  when the id is malformed or names none of them. */
export function resolveScheme<T extends { iri: string }>(schemes: readonly T[], id: string, vocabBaseIris: readonly string[]): T | null {
	for (const iri of iriForSchemeId(id, vocabBaseIris)) {
		const found = schemes.find((s) => s.iri === iri);
		if (found) return found;
	}
	return null;
}
