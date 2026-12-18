package translation

import (
	"encoding/json"
	"fmt"
	"strings"
)

// BuildChatPrompt instructs a chat-style LLM to translate every numbered item and return only a
// JSON array of the translated strings, in the same order — a structured-output instruction, not
// free prose. Shared by every chat-completions-shaped provider (llm, compat) so translation wording
// and failure behavior stay identical across them instead of drifting between two copies. Exported
// so the llm and compat sub-packages can call it; not part of the Provider/Item public contract.
func BuildChatPrompt(items []Item, sourceLang, targetLang string) string {
	var b strings.Builder
	fmt.Fprintf(&b, "Translate each of the following %d items from %s to %s. Preserve domain "+
		"terminology and keep the tone appropriate for a vocabulary/glossary entry.\n\n", len(items), sourceLang, targetLang)
	b.WriteString("Respond with ONLY a JSON array of the translated strings, in the exact same order " +
		"as the input, with no other text, explanation, or markdown formatting.\n\n")
	for i, it := range items {
		fmt.Fprintf(&b, "%d. %q\n", i+1, it.Text)
	}
	return b.String()
}

const (
	baseMaxTokens         = 1024
	perItemMaxTokenBudget = 256
)

// DefaultMaxTokens sizes a chat-completions response budget to the batch: a fixed base plus a
// per-item allowance. Shared by every chat-completions-shaped provider (llm, compat) so their
// response-size behavior can't drift apart the way BuildChatPrompt/ParseChatTranslations already
// keep prompt and parsing behavior from drifting.
func DefaultMaxTokens(itemCount int) int {
	return baseMaxTokens + perItemMaxTokenBudget*itemCount
}

// ParseChatTranslations strips a markdown code fence around a chat model's response (models
// instructed to return bare JSON sometimes wrap it in ```json ... ``` anyway), unmarshals it as a
// JSON array of strings, and checks its length matches items before building the output batch.
func ParseChatTranslations(text string, items []Item) ([]Item, error) {
	payload := strings.TrimSpace(text)
	payload = strings.TrimPrefix(payload, "```json")
	payload = strings.TrimPrefix(payload, "```")
	payload = strings.TrimSuffix(payload, "```")
	payload = strings.TrimSpace(payload)

	var translated []string
	if err := json.Unmarshal([]byte(payload), &translated); err != nil {
		return nil, fmt.Errorf("model response is not a JSON array of strings: %w", err)
	}
	if len(translated) != len(items) {
		return nil, fmt.Errorf("got %d translations for %d items", len(translated), len(items))
	}

	out := make([]Item, len(items))
	for i, it := range items {
		out[i] = Item{ID: it.ID, Text: translated[i]}
	}
	return out, nil
}
