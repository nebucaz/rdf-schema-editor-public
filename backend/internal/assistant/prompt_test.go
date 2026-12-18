package assistant

import "testing"

func TestBuildSystemPromptIncludesContextVerbatim(t *testing.T) {
	context := "Class: EmploymentAssignment\nProperty: hasEmployee"
	got := BuildSystemPrompt(context)

	if !contains(got, context) {
		t.Errorf("BuildSystemPrompt(%q) = %q, want it to contain the context verbatim", context, got)
	}
}

func TestBuildSystemPromptIncludesTheGroundingInstruction(t *testing.T) {
	got := BuildSystemPrompt("Class: Foo")
	if got == "" {
		t.Fatal("BuildSystemPrompt returned an empty string")
	}
	if !contains(got, "ONLY") {
		t.Errorf("BuildSystemPrompt(%q) = %q, want a grounding instruction mentioning answering only from context", "Class: Foo", got)
	}
}

func TestBuildSystemPromptWithEmptyContextIsWellFormed(t *testing.T) {
	got := BuildSystemPrompt("")
	if got == "" {
		t.Fatal("BuildSystemPrompt(\"\") returned an empty string, want a well-formed prompt even with no context")
	}
}

func contains(s, substr string) bool {
	for i := 0; i+len(substr) <= len(s); i++ {
		if s[i:i+len(substr)] == substr {
			return true
		}
	}
	return len(substr) == 0
}
