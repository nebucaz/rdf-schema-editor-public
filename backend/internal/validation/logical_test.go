package validation

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
)

func logicalSnapshot(c PropertyConstraint, values ...AssertedValue) ValidationSnapshot {
	s := pairSnapshot(c, values...)
	s.IndividualTypes["http://x/ada"] = []string{"http://x/Person"}
	s.IndividualTypes["http://x/acme"] = []string{"http://x/Company"}
	return s
}

func iriVal(v string) AssertedValue { return AssertedValue{Predicate: "p", IsIRI: true, Value: v} }

func TestLogical_NotFlagsAValueThatMatches(t *testing.T) {
	c := PropertyConstraint{Logical: []LogicalConstraint{{Kind: "not", Shapes: []InnerShape{{Class: "http://x/Company"}}}}}
	if got := CheckSnapshot(logicalSnapshot(c, iriVal("http://x/ada"))); len(got) != 0 {
		t.Errorf("a person is not a company: %+v", got)
	}
	got := CheckSnapshot(logicalSnapshot(c, iriVal("http://x/acme")))
	if countByConstraint(got, "not") != 1 || *got[0].Value != "http://x/acme" {
		t.Errorf("want one not finding: %+v", got)
	}
}

func TestLogical_AndNeedsEveryInnerShape(t *testing.T) {
	c := PropertyConstraint{Logical: []LogicalConstraint{{Kind: "and", Shapes: []InnerShape{{NodeKind: shNS + "IRI"}, {Class: "http://x/Person"}}}}}
	if got := CheckSnapshot(logicalSnapshot(c, iriVal("http://x/ada"))); len(got) != 0 {
		t.Errorf("ada is an IRI and a person: %+v", got)
	}
	if got := CheckSnapshot(logicalSnapshot(c, iriVal("http://x/acme"))); countByConstraint(got, "and") != 1 {
		t.Errorf("acme is no person: %+v", got)
	}
}

func TestLogical_XoneNeedsExactlyOne(t *testing.T) {
	c := PropertyConstraint{Logical: []LogicalConstraint{{Kind: "xone", Shapes: []InnerShape{{Class: "http://x/Person"}, {Class: "http://x/Company"}}}}}
	if got := CheckSnapshot(logicalSnapshot(c, iriVal("http://x/ada"), iriVal("http://x/acme"))); len(got) != 0 {
		t.Errorf("each matches exactly one: %+v", got)
	}
	if got := CheckSnapshot(logicalSnapshot(c, iriVal("http://x/nobody"))); countByConstraint(got, "xone") != 1 {
		t.Errorf("matching none fails: %+v", got)
	}
	both := PropertyConstraint{Logical: []LogicalConstraint{{Kind: "xone", Shapes: []InnerShape{{NodeKind: shNS + "IRI"}, {Class: "http://x/Person"}}}}}
	if got := CheckSnapshot(logicalSnapshot(both, iriVal("http://x/ada"))); countByConstraint(got, "xone") != 1 {
		t.Errorf("matching both fails: %+v", got)
	}
}

func TestLogical_InnerDatatypeAndIn(t *testing.T) {
	c := PropertyConstraint{Logical: []LogicalConstraint{{Kind: "not", Shapes: []InnerShape{{In: []Term{{Value: "x", Datatype: xsdString}}}}}}}
	if got := CheckSnapshot(logicalSnapshot(c, val("p", "x"))); countByConstraint(got, "not") != 1 {
		t.Errorf("x is listed: %+v", got)
	}
	if got := CheckSnapshot(logicalSnapshot(c, val("p", "y"))); len(got) != 0 {
		t.Errorf("y is not listed: %+v", got)
	}
	d := PropertyConstraint{Logical: []LogicalConstraint{{Kind: "and", Shapes: []InnerShape{{Datatype: xsdNS + "integer"}}}}}
	if got := CheckSnapshot(logicalSnapshot(d, num("p", "1"), val("p", "1"))); countByConstraint(got, "and") != 1 {
		t.Errorf("the string 1 is not an integer: %+v", got)
	}
}

func TestLogical_UnsupportedIsNotChecked(t *testing.T) {
	c := PropertyConstraint{LogicalUnsupported: []NotChecked{{Construct: "sh:not", Reason: "the inner shape uses sh:minCount"}}}
	res := CheckSnapshotDetailed(logicalSnapshot(c, val("p", "a")))
	ok := false
	for _, n := range res.NotChecked {
		ok = ok || (n.Construct == "sh:not" && strings.Contains(n.Reason, "sh:minCount"))
	}
	if !ok {
		t.Errorf("got %+v", res.NotChecked)
	}
}

func TestLogical_KeysAreEvaluated(t *testing.T) {
	for _, k := range []string{shNot, shAnd, shXone} {
		if !isIgnoredPropertyKey(k) {
			t.Errorf("%s is evaluated now", k)
		}
	}
}

func TestAddLogicalConstraints_ReadsSimpleInnerShapesAndFlagsTheRest(t *testing.T) {
	row := func(kind, inner, p, o, otype string) string {
		return `{"class":{"type":"uri","value":"T"},"shape":{"type":"uri","value":"S"},"path":{"type":"uri","value":"p"},"kind":{"type":"literal","value":"` + kind + `"},"inner":{"type":"bnode","value":"` + inner + `"},"p":{"type":"uri","value":"` + p + `"},"o":{"type":"` + otype + `","value":"` + o + `"}}`
	}
	rows := []string{
		row("not", "b1", shClass, "http://x/Company", "uri"),
		row("and", "b2", shNodeKind, shNS+"IRI", "uri"),
		row("and", "b3", shNS+"minCount", "1", "literal"),
		row("xone", "b4", shNS+"not", "b9", "bnode"),
	}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/sparql-results+json")
		_, _ = w.Write([]byte(`{"head":{"vars":[]},"results":{"bindings":[` + strings.Join(rows, ",") + `]}}`))
	}))
	defer server.Close()
	own := map[string][]PropertyConstraint{"T": {{ShapeIri: "S", Path: "p"}}}
	if err := addLogicalConstraints(context.Background(), testClient(server.URL), own); err != nil {
		t.Fatal(err)
	}
	c := own["T"][0]
	if len(c.Logical) != 1 || c.Logical[0].Kind != "not" || c.Logical[0].Shapes[0].Class != "http://x/Company" {
		t.Errorf("supported not: %+v", c.Logical)
	}
	if len(c.LogicalUnsupported) != 2 {
		t.Fatalf("want sh:and and sh:xone unsupported, got %+v", c.LogicalUnsupported)
	}
	if !strings.Contains(c.LogicalUnsupported[0].Reason, "sh:minCount") && !strings.Contains(c.LogicalUnsupported[1].Reason, "sh:minCount") {
		t.Errorf("reason should name the inner predicate: %+v", c.LogicalUnsupported)
	}
}

// Shared with the TypeScript suite (logical-golden.spec.ts): node-kind rules and the engine's findings per case.
func TestLogical_Golden(t *testing.T) {
	raw, err := os.ReadFile("../../testdata/golden/logical-constraints.json")
	if err != nil {
		t.Fatal(err)
	}
	var g struct {
		Cases []struct {
			Name   string `json:"name"`
			Kind   string `json:"kind"`
			Shapes []struct {
				Class    string `json:"class"`
				NodeKind string `json:"nodeKind"`
				Datatype string `json:"datatype"`
			} `json:"shapes"`
			Values []struct {
				Value    string `json:"value"`
				Datatype string `json:"datatype"`
				IRI      bool   `json:"iri"`
			} `json:"values"`
			Findings int `json:"findings"`
		} `json:"cases"`
	}
	if err := json.Unmarshal(raw, &g); err != nil || len(g.Cases) == 0 {
		t.Fatal(err, len(g.Cases))
	}
	for _, c := range g.Cases {
		lc := LogicalConstraint{Kind: c.Kind}
		for _, s := range c.Shapes {
			lc.Shapes = append(lc.Shapes, InnerShape{Class: s.Class, NodeKind: s.NodeKind, Datatype: s.Datatype})
		}
		var values []AssertedValue
		for _, v := range c.Values {
			values = append(values, AssertedValue{Predicate: "p", Value: v.Value, Datatype: v.Datatype, IsIRI: v.IRI})
		}
		got := CheckSnapshot(logicalSnapshot(PropertyConstraint{Logical: []LogicalConstraint{lc}}, values...))
		if n := countByConstraint(got, c.Kind); n != c.Findings {
			t.Errorf("%s: %d findings, want %d", c.Name, n, c.Findings)
		}
	}
}
