package validation

import (
	"encoding/json"
	"os"
	"testing"
)

func lengthSnapshot(c PropertyConstraint, values ...AssertedValue) ValidationSnapshot {
	c.Path = "p"
	c.ShapeIri = "S"
	return ValidationSnapshot{
		OwnConstraints:   map[string][]PropertyConstraint{"T": {c}},
		IndividualTypes:  map[string][]string{"i": {"T"}},
		IndividualValues: map[string][]AssertedValue{"i": values},
	}
}

func text(s string) AssertedValue {
	return AssertedValue{Predicate: "p", Value: s, Datatype: xsdString}
}

func TestCheckSnapshot_MaxLengthFlagsLongValue(t *testing.T) {
	got := CheckSnapshot(lengthSnapshot(PropertyConstraint{MaxLength: intPtr(3)}, text("abc"), text("abcd")))
	if countByConstraint(got, "maxLength") != 1 {
		t.Fatalf("got %+v, want one maxLength violation", got)
	}
	if got[0].Value == nil || *got[0].Value != "abcd" {
		t.Errorf("finding value = %v, want abcd", got[0].Value)
	}
}

func TestCheckSnapshot_MaxLengthCountsCharactersNotBytes(t *testing.T) {
	if got := CheckSnapshot(lengthSnapshot(PropertyConstraint{MaxLength: intPtr(3)}, text("äöü"))); len(got) != 0 {
		t.Errorf("three characters fit maxLength 3, got %+v", got)
	}
	if got := CheckSnapshot(lengthSnapshot(PropertyConstraint{MaxLength: intPtr(0)}, text(""))); len(got) != 0 {
		t.Errorf("the empty string fits maxLength 0, got %+v", got)
	}
}

func TestCheckSnapshot_MaxLengthReadsIRIsAsTextAndRejectsBlankNodes(t *testing.T) {
	iri := AssertedValue{Predicate: "p", IsIRI: true, Value: "http://ns#abcdef"}
	if got := CheckSnapshot(lengthSnapshot(PropertyConstraint{MaxLength: intPtr(5)}, iri)); countByConstraint(got, "maxLength") != 1 {
		t.Errorf("an IRI is measured by its text: %+v", got)
	}
	blank := AssertedValue{Predicate: "p", IsBlank: true, Value: "b0"}
	if got := CheckSnapshot(lengthSnapshot(PropertyConstraint{MaxLength: intPtr(50)}, blank)); countByConstraint(got, "maxLength") != 1 {
		t.Errorf("a blank node has no length and always fails: %+v", got)
	}
}

func TestIgnoredPropertyKeys_MaxLengthIsEvaluated(t *testing.T) {
	if !isIgnoredPropertyKey(shMaxLength) {
		t.Error("sh:maxLength is checked now")
	}
}

// Shared with the TypeScript suite (facet-golden.spec.ts): the same patterns and flags match the same text on both sides.
func TestPattern_Golden(t *testing.T) {
	raw, err := os.ReadFile("../../testdata/golden/facets.json")
	if err != nil {
		t.Fatal(err)
	}
	var golden struct {
		Pattern []struct {
			Name    string `json:"name"`
			Pattern string `json:"pattern"`
			Flags   string `json:"flags"`
			Value   string `json:"value"`
			Matches bool   `json:"matches"`
		} `json:"pattern"`
		PatternDialect []struct {
			Name       string `json:"name"`
			Pattern    string `json:"pattern"`
			GoCompiles bool   `json:"goCompiles"`
		} `json:"patternDialect"`
	}
	if err := json.Unmarshal(raw, &golden); err != nil {
		t.Fatal(err)
	}
	if len(golden.Pattern) == 0 || len(golden.PatternDialect) == 0 {
		t.Fatal("no vectors")
	}
	for _, v := range golden.Pattern {
		got := CheckSnapshot(lengthSnapshot(PropertyConstraint{Pattern: v.Pattern, Flags: v.Flags}, text(v.Value)))
		if (len(got) == 0) != v.Matches {
			t.Errorf("%s: matches = %v, want %v", v.Name, len(got) == 0, v.Matches)
		}
	}
	for _, v := range golden.PatternDialect {
		result := CheckSnapshotDetailed(lengthSnapshot(PropertyConstraint{Pattern: v.Pattern}, text("x")))
		if compiles := len(result.NotChecked) == 0; compiles != v.GoCompiles {
			t.Errorf("%s: compiles = %v, want %v (%+v)", v.Name, compiles, v.GoCompiles, result.NotChecked)
		}
	}
}
