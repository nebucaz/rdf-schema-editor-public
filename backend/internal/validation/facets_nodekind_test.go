package validation

import (
	"context"
	"encoding/json"
	"os"
	"testing"

	"github.com/nebucaz/rdf-schema-editor/backend/internal/config"
	"github.com/nebucaz/rdf-schema-editor/backend/internal/graphdb"
)

var (
	literalValue = AssertedValue{Predicate: "p", Value: "x", Datatype: xsdString}
	iriValue     = AssertedValue{Predicate: "p", IsIRI: true, Value: "http://ns#a"}
	blankValue   = AssertedValue{Predicate: "p", IsBlank: true, Value: "b0"}
)

func nodeKindSnapshot(kind string, values ...AssertedValue) ValidationSnapshot {
	return ValidationSnapshot{
		OwnConstraints:   map[string][]PropertyConstraint{"T": {{Path: "p", ShapeIri: "S", NodeKind: kind}}},
		IndividualTypes:  map[string][]string{"i": {"T"}},
		IndividualValues: map[string][]AssertedValue{"i": values},
	}
}

func TestCheckSnapshot_NodeKindFlagsMismatchingValue(t *testing.T) {
	got := CheckSnapshot(nodeKindSnapshot(shNS+"Literal", literalValue, iriValue))
	if countByConstraint(got, "nodeKind") != 1 {
		t.Fatalf("got %+v, want one nodeKind violation", got)
	}
	if got[0].Value == nil || *got[0].Value != "http://ns#a" {
		t.Errorf("finding value = %v, want the offending IRI", got[0].Value)
	}
}

func TestCheckSnapshot_NodeKindUnionsAcceptEitherKind(t *testing.T) {
	cases := []struct {
		kind    string
		accepts []AssertedValue
		refuses []AssertedValue
	}{
		{"IRI", []AssertedValue{iriValue}, []AssertedValue{literalValue, blankValue}},
		{"Literal", []AssertedValue{literalValue}, []AssertedValue{iriValue, blankValue}},
		{"BlankNode", []AssertedValue{blankValue}, []AssertedValue{literalValue, iriValue}},
		{"BlankNodeOrIRI", []AssertedValue{blankValue, iriValue}, []AssertedValue{literalValue}},
		{"BlankNodeOrLiteral", []AssertedValue{blankValue, literalValue}, []AssertedValue{iriValue}},
		{"IRIOrLiteral", []AssertedValue{iriValue, literalValue}, []AssertedValue{blankValue}},
	}
	for _, c := range cases {
		for _, v := range c.accepts {
			if got := CheckSnapshot(nodeKindSnapshot(shNS+c.kind, v)); len(got) != 0 {
				t.Errorf("%s accepts %+v, got %+v", c.kind, v, got)
			}
		}
		for _, v := range c.refuses {
			if got := CheckSnapshot(nodeKindSnapshot(shNS+c.kind, v)); countByConstraint(got, "nodeKind") != 1 {
				t.Errorf("%s refuses %+v, got %+v", c.kind, v, got)
			}
		}
	}
}

func TestCheckSnapshot_UnknownNodeKindIsNotCheckedNotAViolation(t *testing.T) {
	result := CheckSnapshotDetailed(nodeKindSnapshot("http://ns#Weird", literalValue))
	if len(result.Violations) != 0 {
		t.Errorf("violations = %+v", result.Violations)
	}
	if len(result.NotChecked) != 1 || result.NotChecked[0].Construct != "sh:nodeKind" {
		t.Errorf("NotChecked = %+v, want one sh:nodeKind entry", result.NotChecked)
	}
}

func TestFetchOwnConstraints_ReadsNodeKind(t *testing.T) {
	server, _ := newCapturingServer(t, func(query string) string {
		if len(query) > 0 && containsStr(query, "rdf-syntax-ns#rest") {
			return `{"results":{"bindings":[]}}`
		}
		return `{"results":{"bindings":[{"class":{"type":"uri","value":"http://ns#T"},"shape":{"type":"uri","value":"http://ns#S"},"path":{"type":"uri","value":"http://ns#p"},"nodeKind":{"type":"uri","value":"http://www.w3.org/ns/shacl#Literal"},"maxLength":{"type":"literal","value":"9"}}]}}`
	})
	defer server.Close()
	gdb := graphdb.NewClient(config.Config{GraphDBEndpointURL: server.URL})
	own, err := fetchOwnConstraints(context.Background(), gdb)
	if err != nil {
		t.Fatal(err)
	}
	if own["http://ns#T"][0].NodeKind != shNS+"Literal" {
		t.Errorf("NodeKind = %q", own["http://ns#T"][0].NodeKind)
	}
}

func containsStr(s, sub string) bool {
	for i := 0; i+len(sub) <= len(s); i++ {
		if s[i:i+len(sub)] == sub {
			return true
		}
	}
	return false
}

func TestNodeKind_Golden(t *testing.T) {
	raw, err := os.ReadFile("../../testdata/golden/facets.json")
	if err != nil {
		t.Fatal(err)
	}
	var golden struct {
		NodeKind []struct {
			Name     string `json:"name"`
			Kind     string `json:"kind"`
			Value    string `json:"value"` // "iri", "literal" or "blank"
			Accepted bool   `json:"accepted"`
		} `json:"nodeKind"`
	}
	if err := json.Unmarshal(raw, &golden); err != nil {
		t.Fatal(err)
	}
	if len(golden.NodeKind) == 0 {
		t.Fatal("no vectors")
	}
	byName := map[string]AssertedValue{"iri": iriValue, "literal": literalValue, "blank": blankValue}
	for _, v := range golden.NodeKind {
		got := CheckSnapshot(nodeKindSnapshot(shNS+v.Kind, byName[v.Value]))
		if (len(got) == 0) != v.Accepted {
			t.Errorf("%s: accepted = %v, want %v", v.Name, len(got) == 0, v.Accepted)
		}
	}
}
