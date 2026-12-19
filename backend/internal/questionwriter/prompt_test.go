package questionwriter

import (
	"strings"
	"testing"
)

func TestBuildQuestionsPromptIncludesContextInstructionsAndStructuredOutputFraming(t *testing.T) {
	prompt := BuildQuestionsPrompt("Class: Employee\nAttribute: name", "cover onboarding")

	if !strings.Contains(prompt, "Class: Employee\nAttribute: name") {
		t.Errorf("prompt does not include the context verbatim: %q", prompt)
	}
	if !strings.Contains(prompt, "cover onboarding") {
		t.Errorf("prompt does not include the instructions verbatim: %q", prompt)
	}
	if !strings.Contains(prompt, "3") {
		t.Errorf("prompt does not mention the fixed alternative count: %q", prompt)
	}
	if !strings.Contains(prompt, "JSON array") {
		t.Errorf("prompt does not ask for a JSON array: %q", prompt)
	}
}

func TestBuildQuestionsPromptWithEmptyInstructionsIsStillWellFormed(t *testing.T) {
	prompt := BuildQuestionsPrompt("Class: Employee\nAttribute: name", "")

	if !strings.Contains(prompt, "Class: Employee\nAttribute: name") {
		t.Errorf("prompt does not include the context verbatim: %q", prompt)
	}
	if !strings.Contains(prompt, "JSON array") {
		t.Errorf("prompt does not ask for a JSON array: %q", prompt)
	}
}

func TestParseQuestionAlternativesAcceptsBareJSONArrayOfThree(t *testing.T) {
	got, err := ParseQuestionAlternatives(`["one", "two", "three"]`)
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

func TestParseQuestionAlternativesAcceptsMarkdownFencedArray(t *testing.T) {
	got, err := ParseQuestionAlternatives("```json\n[\"one\", \"two\", \"three\"]\n```")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if len(got) != 3 {
		t.Fatalf("got %v, want 3 alternatives", got)
	}
}

func TestParseQuestionAlternativesRejectsWrongLength(t *testing.T) {
	if _, err := ParseQuestionAlternatives(`["one", "two"]`); err == nil {
		t.Error("expected an error for a 2-item array")
	}
	if _, err := ParseQuestionAlternatives(`["one", "two", "three", "four"]`); err == nil {
		t.Error("expected an error for a 4-item array")
	}
}

func TestParseQuestionAlternativesRejectsNonJSON(t *testing.T) {
	if _, err := ParseQuestionAlternatives("not json at all"); err == nil {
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

func TestBuildQueryPromptIncludesContextNeverInventIriAndStructuredOutputFraming(t *testing.T) {
	prompt := BuildQueryPrompt("Question: How many employees?\nElements: <https://example.com/o#Employee>")

	if !strings.Contains(prompt, "Question: How many employees?\nElements: <https://example.com/o#Employee>") {
		t.Errorf("prompt does not include the context verbatim: %q", prompt)
	}
	if !strings.Contains(prompt, "never invent an IRI") {
		t.Errorf("prompt does not tell the model never to invent an IRI: %q", prompt)
	}
	if !strings.Contains(prompt, "SPARQL") {
		t.Errorf("prompt does not mention SPARQL: %q", prompt)
	}
	if !strings.Contains(prompt, "no markdown formatting") || !strings.Contains(prompt, "no explanation") {
		t.Errorf("prompt does not ask for bare query text: %q", prompt)
	}
}

func TestParseQueryDraftAcceptsBareSparqlText(t *testing.T) {
	got, err := ParseQueryDraft("SELECT ?s WHERE { ?s a <https://example.com/o#Employee> }")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if got != "SELECT ?s WHERE { ?s a <https://example.com/o#Employee> }" {
		t.Errorf("got %q", got)
	}
}

func TestParseQueryDraftAcceptsMarkdownFencedSparql(t *testing.T) {
	got, err := ParseQueryDraft("```sparql\nSELECT ?s WHERE { ?s a <https://example.com/o#Employee> }\n```")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if got != "SELECT ?s WHERE { ?s a <https://example.com/o#Employee> }" {
		t.Errorf("got %q", got)
	}
}

func TestParseQueryDraftRejectsEmptyResult(t *testing.T) {
	if _, err := ParseQueryDraft("   \n```sparql\n\n```   "); err == nil {
		t.Error("expected an error for an empty query")
	}
	if _, err := ParseQueryDraft(""); err == nil {
		t.Error("expected an error for an empty string")
	}
}

func TestDefaultQueryMaxTokensIsPositive(t *testing.T) {
	if DefaultQueryMaxTokens() <= 0 {
		t.Errorf("DefaultQueryMaxTokens() = %d, want > 0", DefaultQueryMaxTokens())
	}
}

func TestMaxInstructionsCharsIsDedicatedAndDistinctFromConceptwriter(t *testing.T) {
	if MaxInstructionsChars != 4000 {
		t.Errorf("MaxInstructionsChars = %d, want 4000", MaxInstructionsChars)
	}
}

func TestMaxContextCharsMatchesConceptwriterBound(t *testing.T) {
	if MaxContextChars != 20000 {
		t.Errorf("MaxContextChars = %d, want 20000", MaxContextChars)
	}
}
