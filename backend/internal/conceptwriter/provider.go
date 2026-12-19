// Package conceptwriter defines the "compose alternative SKOS definitions" provider boundary
// behind the AI-assisted concept definitions feature (spec/ai-writer): a concept's own context
// (title, current definition, scope note, disambiguation, examples, broader/related concepts, the
// owning scheme's stated purpose/boundaries) plus free-text editor instructions in, a fixed number
// of alternative definition strings out.
//
// It is a sibling of internal/translation and internal/assistant, not an addition to either:
// translation.Provider is a batch-of-short-strings-in, same-count-strings-out contract (Translate),
// assistant.Provider is a multi-turn chat contract (Graph Assistant), and this feature is a
// genuinely different, one-shot shape — one context, one instructions string, a fixed AlternativeCount
// alternatives back. The llm and compat sub-packages here reuse translation.LLMSettings/
// translation.CompatSettings as-is (same API key, same model, same base URL as Translate) but
// implement this package's own Provider interface, not translation.Provider or assistant.Provider.
package conceptwriter

import "context"

// AlternativeCount is the fixed number of alternative definitions requested and returned by every
// Generate call — not a caller-supplied parameter anywhere in this package or its route.
const AlternativeCount = 3

// Provider composes AlternativeCount alternative definitions for the concept described by context,
// honoring instructions (what the definition should be or what to change; an empty instructions
// string is a general-improvement request).
type Provider interface {
	Generate(ctx context.Context, context string, instructions string) ([]string, error)
}
