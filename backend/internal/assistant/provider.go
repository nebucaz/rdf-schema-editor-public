// Package assistant defines the chat-shaped provider boundary behind the Graph Assistant feature
// (spec/graph-assistant): a signed-in user's free-form question about the graph's ontology and
// vocabulary, answered by the same LLM connection translation.Settings already configures.
//
// It is a sibling of internal/translation, not an addition to it: translation.Provider is a
// batch-of-short-strings-in, same-count-strings-out contract (Translate), while this feature needs
// messages in, one freeform text answer out — a genuinely different shape. The llm and compat
// sub-packages here reuse translation.LLMSettings/translation.CompatSettings as-is (same API key,
// same model, same base URL as Translate) but implement this package's own Provider interface, not
// translation.Provider.
package assistant

import "context"

// Message is one turn of a chat conversation. Role is "user" or "assistant" for every message a
// caller supplies; the handler (STORY-004) prepends one leading Message{Role: "system", ...} built
// from BuildSystemPrompt before calling Ask.
type Message struct {
	Role    string
	Content string
}

// Provider answers one full conversation turn: the whole message history in, one freeform text
// answer out.
type Provider interface {
	Ask(ctx context.Context, messages []Message) (string, error)
}
