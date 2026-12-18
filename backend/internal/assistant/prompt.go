package assistant

import "fmt"

// MaxMessages is the most messages one chat request may carry (STORY-004's handler and STORY-006's
// frontend context-builder both read this constant so neither drifts from the other). Sized
// generously for a multi-turn chat session without letting a single request balloon unboundedly.
const MaxMessages = 40

// MaxMessageContentChars is the most characters one message's content may hold.
const MaxMessageContentChars = 8000

// MaxChatTokens is the fixed response-size budget every chat provider (llm, compat) requests for a
// single conversational answer. Unlike translation.DefaultMaxTokens, a chat answer's token budget
// doesn't scale with anything in the request the same way a translation batch's item count does, so
// this is one fixed, generous constant rather than a formula.
const MaxChatTokens = 4096

// BuildSystemPrompt builds the fixed grounding instruction every chat request is sent with,
// appending context (the frontend-assembled ontology/vocabulary text, STORY-006) verbatim after it.
// It mirrors translation.BuildChatPrompt's role in the sibling package: a shared, single place that
// decides the exact wording every provider (llm, compat) sends, so grounding behavior can't drift
// between them. The instruction tells the model to answer only from context — classes, properties,
// SHACL shapes, SKOS concepts/schemes, never instance data, since none is ever included for v1 — and
// to say so plainly when the answer isn't in it, rather than inventing graph content.
func BuildSystemPrompt(context string) string {
	return fmt.Sprintf(
		"You are an assistant answering questions about an organization's RDF Schema ontology and "+
			"SKOS vocabulary — its classes, properties, SHACL shapes, and concepts/schemes. Answer "+
			"ONLY using the context given below. If the answer isn't contained in the context, say so "+
			"plainly rather than guessing or inventing graph content that isn't there. The context "+
			"never includes instance data (individuals), so never claim knowledge of specific instance "+
			"values.\n\n--- CONTEXT ---\n%s\n--- END CONTEXT ---",
		context,
	)
}
