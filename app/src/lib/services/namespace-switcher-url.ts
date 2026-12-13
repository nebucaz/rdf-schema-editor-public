/**
 * The `?ns=` URL parameter shared by every vocab-namespace-aware page (STORY-634): which vocabulary
 * namespace is active. Pure — no SvelteKit, no connector — so `/vocabulary` and, from STORY-635 on,
 * `/taxonomy` can both drive their own `goto()`/`page.url` with it. The namespace's own base IRI is
 * used as-is: `URLSearchParams` already percent-encodes/decodes it, so no separate short-id scheme
 * (like `scheme-id.ts`'s) is needed here.
 */

type ParamsLike = { get(name: string): string | null; toString(): string };

/** The namespace that should be active: `requested` when it's one of `available`, else the first
 *  available one (`null` when there are none). The same resolution a reload or shared link must
 *  reproduce, so a page's `load()` and its switcher's `onSelect` can share it. */
export function resolveActiveNamespace(requested: string | null, available: readonly string[]): string | null {
	if (requested !== null && available.includes(requested)) return requested;
	return available[0] ?? null;
}

/** `current` with `?ns=` set to `baseIri`, or removed when `baseIri` is `defaultBaseIri` (the first
 *  available namespace) — so a single-namespace repository's URL stays exactly as it was before this
 *  story. Every other parameter is kept untouched. */
export function withNamespaceParam(current: ParamsLike, baseIri: string, defaultBaseIri: string | null): URLSearchParams {
	const next = new URLSearchParams(current.toString());
	if (baseIri === defaultBaseIri) next.delete('ns');
	else next.set('ns', baseIri);
	return next;
}

/** The namespaces an id lookup should search (STORY-636, `/review/*`): just `requested` when it names one
 *  of `available` (a fast path, and a disambiguator when two namespaces could produce the same short id);
 *  otherwise every available namespace, since an id with no `?ns=` must still resolve by searching all of
 *  them. Unlike `resolveActiveNamespace`, there is no "first" fallback — nothing requested, or a namespace
 *  that no longer exists, both mean "search everything," not "pick one." */
export function scopeToRequestedNamespace(requested: string | null, available: readonly string[]): string[] {
	return requested !== null && available.includes(requested) ? [requested] : [...available];
}
