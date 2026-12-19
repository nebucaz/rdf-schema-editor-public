package conceptwriter

import (
	"strings"
	"testing"
)

func TestBuildPromptIncludesContextInstructionsAndStructuredOutputFraming(t *testing.T) {
	prompt := BuildPrompt("Concept: Widget\nDefinition: a thing", "make it shorter")

	if !strings.Contains(prompt, "Concept: Widget\nDefinition: a thing") {
		t.Errorf("prompt does not include the context verbatim: %q", prompt)
	}
	if !strings.Contains(prompt, "make it shorter") {
		t.Errorf("prompt does not include the instructions verbatim: %q", prompt)
	}
	if !strings.Contains(prompt, "3") {
		t.Errorf("prompt does not mention the fixed alternative count: %q", prompt)
	}
	if !strings.Contains(prompt, "JSON array") {
		t.Errorf("prompt does not ask for a JSON array: %q", prompt)
	}
}

func TestBuildPromptWithEmptyInstructionsIsStillWellFormed(t *testing.T) {
	prompt := BuildPrompt("Concept: Widget\nDefinition: a thing", "")

	if !strings.Contains(prompt, "Concept: Widget\nDefinition: a thing") {
		t.Errorf("prompt does not include the context verbatim: %q", prompt)
	}
	if !strings.Contains(prompt, "JSON array") {
		t.Errorf("prompt does not ask for a JSON array: %q", prompt)
	}
}

func TestParseAlternativesAcceptsBareJSONArrayOfThree(t *testing.T) {
	got, err := ParseAlternatives(`["one", "two", "three"]`)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	want := []string{"one", "two", "three"}
	if len(got) != len(want) {
		t.Fatalf("got %v, want %v", got, want)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Errorf("got[%d] = %q, want %q", i, got[i], want[i])
		}
	}
}

func TestParseAlternativesAcceptsMarkdownFencedArray(t *testing.T) {
	got, err := ParseAlternatives("```json\n[\"one\", \"two\", \"three\"]\n```")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if len(got) != 3 {
		t.Fatalf("got %v, want 3 alternatives", got)
	}
}

func TestParseAlternativesRejectsWrongLength(t *testing.T) {
	if _, err := ParseAlternatives(`["one", "two"]`); err == nil {
		t.Error("expected an error for a 2-item array")
	}
	if _, err := ParseAlternatives(`["one", "two", "three", "four"]`); err == nil {
		t.Error("expected an error for a 4-item array")
	}
}

func TestParseAlternativesRejectsNonJSON(t *testing.T) {
	if _, err := ParseAlternatives("not json at all"); err == nil {
		t.Error("expected an error for non-JSON text")
	}
}

func TestAlternativeCountIsThree(t *testing.T) {
	if AlternativeCount != 3 {
		t.Errorf("AlternativeCount = %d, want 3", AlternativeCount)
	}
}

func TestDefaultMaxTokensIsPositive(t *testing.T) {
	if DefaultMaxTokens() <= 0 {
		t.Errorf("DefaultMaxTokens() = %d, want > 0", DefaultMaxTokens())
	}
}
