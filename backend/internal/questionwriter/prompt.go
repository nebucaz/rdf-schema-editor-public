package questionwriter

import (
	"encoding/json"
	"fmt"
	"strings"
)

const (
	// MaxContextChars bounds the grounding context block a caller may send to either operation —
	// generous enough for a question's checked elements (labels, definitions) or a question's own
	// text/expected-result shape/IRIs, but bounded so no single request can balloon unboundedly.
	// Same bound as conceptwriter.MaxContextChars.
	MaxContextChars = 20000
	// MaxInstructionsChars bounds the free-text use-case/capability description the editor pastes
	// in for GenerateQuestions. A dedicated, larger constant than conceptwriter.MaxInstructionsChars
	// (2000): a pasted external-doc use case runs longer than "what should the definition say".
	MaxInstructionsChars = 4000

	defaultMaxTokens      = 1536
	defaultQueryMaxTokens = 768
)

// BuildQuestionsPrompt instructs a chat-style LLM to write exactly AlternativeCount atomic,
// answerable competency questions — small enough to have one query and one expected result to
// check — grounded in context (the checked elements' labels/definitions) and honoring instructions
// (the editor's pasted use-case/capability text). An empty instructions still produces a
// well-formed prompt asking for general, useful questions for the context.
func BuildQuestionsPrompt(context, instructions string) string {
	var b strings.Builder
	fmt.Fprintf(&b, "Write exactly %d alternative competency questions for the ontology context "+
		"described below. Each question must be atomic and answerable: small enough to have one "+
		"query and one expected result to check, stated in plain language, and consistent with the "+
		"context given.\n\n", AlternativeCount)

	b.WriteString("Context (the checked elements this question may use):\n")
	b.WriteString(context)
	b.WriteString("\n\n")

	if strings.TrimSpace(instructions) != "" {
		b.WriteString("Use case / capability description from the editor:\n")
		b.WriteString(instructions)
		b.WriteString("\n\n")
	} else {
		b.WriteString("The editor gave no specific use case: propose general, useful questions for " +
			"this context.\n\n")
	}

	fmt.Fprintf(&b, "Respond with ONLY a JSON array of exactly %d alternative competency question "+
		"strings, with no other text, explanation, or markdown formatting.\n", AlternativeCount)
	return b.String()
}

// DefaultMaxTokens sizes a chat-completions response budget for a fixed AlternativeCount-question
// response — no per-item scaling needed, since the count never varies.
func DefaultMaxTokens() int {
	return defaultMaxTokens
}

// ParseQuestionAlternatives strips a markdown code fence around a chat model's response (models
// instructed to return bare JSON sometimes wrap it in ```json ... ``` anyway), unmarshals it as a
// JSON array of strings, and returns an error — never a panic, never a silently truncated/padded
// slice — when the array's length is not exactly AlternativeCount.
func ParseQuestionAlternatives(text string) ([]string, error) {
	payload := strings.TrimSpace(text)
	payload = strings.TrimPrefix(payload, "```json")
	payload = strings.TrimPrefix(payload, "```")
	payload = strings.TrimSuffix(payload, "```")
	payload = strings.TrimSpace(payload)

	var alternatives []string
	if err := json.Unmarshal([]byte(payload), &alternatives); err != nil {
		return nil, fmt.Errorf("model response is not a JSON array of strings: %w", err)
	}
	if len(alternatives) != AlternativeCount {
		return nil, fmt.Errorf("got %d alternatives, want %d", len(alternatives), AlternativeCount)
	}
	return alternatives, nil
}

// BuildQueryPrompt instructs a chat-style LLM to write exactly one SPARQL query (SELECT or ASK,
// inferred from the expected-result shape already described in context) answering the question
// described by context, using only the IRIs given in context — the model is explicitly told to
// never invent an IRI that is not listed above, per the retrofit-CQ research finding that a
// hallucinated IRI is the single biggest failure mode for this operation.
func BuildQueryPrompt(context string) string {
	var b strings.Builder
	b.WriteString("Write exactly one SPARQL query (SELECT or ASK, inferred from the expected-result " +
		"shape described below) that answers the competency question described below. Use only the " +
		"IRIs given in the context: never invent an IRI that is not listed above.\n\n")

	b.WriteString("Context (the question, its expected-result shape, and the real IRIs+labels of " +
		"every currently-checked linked element):\n")
	b.WriteString(context)
	b.WriteString("\n\n")

	b.WriteString("Respond with ONLY the SPARQL query text, no markdown formatting, no explanation.\n")
	return b.String()
}

// DefaultQueryMaxTokens sizes a chat-completions response budget for a single drafted SPARQL
// query — smaller than DefaultMaxTokens, no per-item scaling needed.
func DefaultQueryMaxTokens() int {
	return defaultQueryMaxTokens
}

// ParseQueryDraft strips a possible ```sparql ... ``` (or bare ```...```) fence, trims whitespace,
// and returns an error if the result is empty — never a panic, never silently returning the fenced
// markdown as-is.
func ParseQueryDraft(text string) (string, error) {
	payload := strings.TrimSpace(text)
	payload = strings.TrimPrefix(payload, "```sparql")
	payload = strings.TrimPrefix(payload, "```")
	payload = strings.TrimSuffix(payload, "```")
	payload = strings.TrimSpace(payload)

	if payload == "" {
		return "", fmt.Errorf("model response has no query text")
	}
	return payload, nil
}
