package conceptwriter

import (
	"encoding/json"
	"fmt"
	"strings"
)

const (
	// MaxContextChars bounds the grounding context block a caller may send — generous enough for a
	// concept's full context (title, definition, scope note, disambiguation, examples,
	// broader/related titles+definitions, scheme scope) but bounded so no single request can
	// balloon unboundedly.
	MaxContextChars = 20000
	// MaxInstructionsChars bounds the free-text editor instructions.
	MaxInstructionsChars = 2000

	defaultMaxTokens = 1536
)

// BuildPrompt instructs a chat-style LLM to write exactly AlternativeCount alternative definitions
// for the concept described by context, honoring instructions, favoring genus-plus-differentia
// style, and to respond with only a JSON array of the alternative definition strings — the same
// structured-output framing as translation.BuildChatPrompt. An empty instructions still produces a
// well-formed prompt asking for general improvement.
func BuildPrompt(context, instructions string) string {
	var b strings.Builder
	fmt.Fprintf(&b, "Write exactly %d alternative definitions for the concept described below. "+
		"Each definition should favor a genus-plus-differentia style (state the broader category the "+
		"concept belongs to, then what distinguishes it within that category), stay consistent with "+
		"the concept's own context and the owning vocabulary's stated boundaries, and be a single "+
		"self-contained definition.\n\n", AlternativeCount)

	b.WriteString("Concept context:\n")
	b.WriteString(context)
	b.WriteString("\n\n")

	if strings.TrimSpace(instructions) != "" {
		b.WriteString("Instructions from the editor about what the definition should be or what to change:\n")
		b.WriteString(instructions)
		b.WriteString("\n\n")
	} else {
		b.WriteString("The editor gave no specific instructions: propose general improvements to the " +
			"current definition, or a well-formed first definition if none exists yet.\n\n")
	}

	fmt.Fprintf(&b, "Respond with ONLY a JSON array of exactly %d alternative definition strings, "+
		"with no other text, explanation, or markdown formatting.\n", AlternativeCount)
	return b.String()
}

// DefaultMaxTokens sizes a chat-completions response budget for a fixed AlternativeCount-alternative
// response — no per-item scaling needed, unlike translation.DefaultMaxTokens(itemCount), since the
// count here never varies.
func DefaultMaxTokens() int {
	return defaultMaxTokens
}

// ParseAlternatives strips a markdown code fence around a chat model's response (models instructed
// to return bare JSON sometimes wrap it in ```json ... ``` anyway), unmarshals it as a JSON array of
// strings, and returns an error — never a panic, never a silently truncated/padded slice — when the
// array's length is not exactly AlternativeCount.
func ParseAlternatives(text string) ([]string, error) {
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
