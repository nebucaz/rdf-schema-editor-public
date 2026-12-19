// Package questionwriter defines the "draft competency questions and their checking SPARQL"
// provider boundary behind the AI-assisted competency-question feature
// (spec/competency-question-assistant): a question's own grounding context (the checked linked
// elements' labels/definitions, plus free-text editor instructions) in, either a fixed number of
// alternative question strings out, or — a genuinely different, second operation — one drafted
// SPARQL query text grounded in the question's already-chosen real IRIs.
//
// It is a sibling of internal/conceptwriter, internal/translation and internal/assistant, not an
// addition to any of them: conceptwriter.Provider is a single one-shot operation
// (context+instructions in, AlternativeCount alternatives out); this package needs two distinct
// shapes instead — GenerateQuestions mirrors that same shape, but GenerateQuery is a single-text,
// no-alternatives operation, since a drafted query is grounded in real IRIs rather than composed
// freely. The llm and compat sub-packages here reuse translation.LLMSettings/
// translation.CompatSettings as-is (same API key, same model, same base URL as Translate and
// conceptwriter) but implement this package's own Provider interface.
package questionwriter

import "context"

// AlternativeCount is the fixed number of alternative competency questions requested and returned
// by every GenerateQuestions call — not a caller-supplied parameter anywhere in this package or its
// route. GenerateQuery has no alternative count: it always returns exactly one drafted query.
const AlternativeCount = 3

// Provider composes alternative competency questions for a use case, and drafts the checking
// SPARQL query for an already-chosen question.
type Provider interface {
	// GenerateQuestions returns AlternativeCount alternative competency questions grounded in
	// context (the checked linked elements' labels/definitions), honoring instructions (the
	// editor's pasted use-case/capability text; an empty instructions string is a general
	// "propose useful questions for this context" request).
	GenerateQuestions(ctx context.Context, context string, instructions string) ([]string, error)
	// GenerateQuery returns a single drafted SPARQL query answering the question described by
	// context, which already carries the question's text, its expected-result shape, and the
	// real IRIs+labels of every currently-checked linked element — the model is never asked to
	// invent an IRI.
	GenerateQuery(ctx context.Context, context string) (string, error)
}
