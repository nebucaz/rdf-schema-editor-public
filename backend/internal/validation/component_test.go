package validation

import (
	"encoding/json"
	"os"
	"testing"
)

// goldenReport is backend/testdata/golden/validation-report-turtle.json: the mapping from a finding's constraint to
// its SHACL constraint component, shared with the Vitest export spec (ontologist STORY-509).
type goldenReport struct {
	Components []struct {
		Constraint string `json:"constraint"`
		Component  string `json:"component"`
	} `json:"components"`
	Export struct {
		Findings []struct {
			Constraint string `json:"constraint"`
			Component  string `json:"sourceConstraintComponent"`
		} `json:"findings"`
	} `json:"export"`
}

func loadGoldenReport(t *testing.T) goldenReport {
	t.Helper()
	raw, err := os.ReadFile("../../testdata/golden/validation-report-turtle.json")
	if err != nil {
		t.Fatal(err)
	}
	var g goldenReport
	if err := json.Unmarshal(raw, &g); err != nil {
		t.Fatal(err)
	}
	return g
}

func TestConstraintComponentIri_Golden(t *testing.T) {
	g := loadGoldenReport(t)
	if len(g.Components) < 14 {
		t.Fatalf("expected a vector per constraint kind, got %d", len(g.Components))
	}
	for _, v := range g.Components {
		if got := ConstraintComponentIri(v.Constraint); got != v.Component {
			t.Errorf("%s: got %q, want %q", v.Constraint, got, v.Component)
		}
	}
	for _, f := range g.Export.Findings {
		if got := ConstraintComponentIri(f.Constraint); got != f.Component {
			t.Errorf("export finding %s: component %q disagrees with the engine's %q", f.Constraint, f.Component, got)
		}
	}
}

func TestConstraintComponentIri_UnknownIsEmpty(t *testing.T) {
	if got := ConstraintComponentIri("somethingNew"); got != "" {
		t.Errorf("got %q, want empty", got)
	}
}

func TestFindingsCarryTheirConstraintComponent(t *testing.T) {
	violations := []Violation{{IndividualIri: "http://x/i", Constraint: "minCount"}, {IndividualIri: "http://x/i", Constraint: "sparql"}}
	assignFindingIDs(violations)
	if violations[0].SourceConstraintComponent != shNS+"MinCountConstraintComponent" {
		t.Errorf("minCount: %q", violations[0].SourceConstraintComponent)
	}
	if violations[1].SourceConstraintComponent != shNS+"SPARQLConstraintComponent" {
		t.Errorf("sparql: %q", violations[1].SourceConstraintComponent)
	}
	b, _ := json.Marshal(violations[0])
	var m map[string]any
	_ = json.Unmarshal(b, &m)
	if m["sourceConstraintComponent"] != shNS+"MinCountConstraintComponent" {
		t.Errorf("json field missing: %s", b)
	}
}
