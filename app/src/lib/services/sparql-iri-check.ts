/** Lightweight v1 hallucinated-IRI check for a drafted SPARQL candidate (competency-question-assistant
 *  STORY-010): no new fetch, no execution of the candidate query. Only absolute `<...>` IRIREFs are
 *  checked — a `prefix:local` form is out of scope and never flagged either way. */

/** Matches a bracketed IRIREF's inner text. The character class excludes `<`, `>` and whitespace, so
 *  match length is linear in input length — no catastrophic-backtracking risk even on an unmatched
 *  run of `<` characters. */
const IRI_PATTERN = /<([^<>\s]+)>/g;

/** Every absolute `<...>` IRIREF in `sparqlText`, deduplicated, in first-appearance order. */
export function extractAbsoluteIris(sparqlText: string): string[] {
	const seen = new Set<string>();
	const result: string[] = [];
	for (const match of sparqlText.matchAll(IRI_PATTERN)) {
		const iri = match[1];
		if (!seen.has(iri)) {
			seen.add(iri);
			result.push(iri);
		}
	}
	return result;
}

/** The subset of `extractAbsoluteIris(sparqlText)` not exactly present in `knownIris`, in the order
 *  they first appear in `sparqlText`. An empty `knownIris` flags everything found — the correct,
 *  honest answer when nothing is known yet. */
export function findUnknownIris(sparqlText: string, knownIris: string[]): string[] {
	const known = new Set(knownIris);
	return extractAbsoluteIris(sparqlText).filter((iri) => !known.has(iri));
}
