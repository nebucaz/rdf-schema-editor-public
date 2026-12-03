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

func pairSnapshot(c PropertyConstraint, values ...AssertedValue) ValidationSnapshot {
	c.Path = "p"
	c.ShapeIri = "S"
	return ValidationSnapshot{
		OwnConstraints:   map[string][]PropertyConstraint{"T": {c}},
		IndividualTypes:  map[string][]string{"i": {"T"}},
		IndividualValues: map[string][]AssertedValue{"i": values},
	}
}

func val(pred, v string) AssertedValue {
	return AssertedValue{Predicate: pred, Value: v, Datatype: xsdString}
}
func num(pred, v string) AssertedValue {
	return AssertedValue{Predicate: pred, Value: v, Datatype: xsdNS + "integer"}
}

func TestPairs_EqualsFlagsAValueOnlyOneSideHas(t *testing.T) {
	c := PropertyConstraint{Equals: []string{"q"}}
	if got := CheckSnapshot(pairSnapshot(c, val("p", "a"), val("p", "b"), val("q", "b"), val("q", "a"))); len(got) != 0 {
		t.Errorf("equal sets conform, got %+v", got)
	}
	got := CheckSnapshot(pairSnapshot(c, val("p", "a"), val("q", "a"), val("q", "z")))
	if countByConstraint(got, "equals") != 1 || got[0].Value == nil || *got[0].Value != "z" {
		t.Errorf("want one equals finding with value z, got %+v", got)
	}
	got = CheckSnapshot(pairSnapshot(c, val("p", "only")))
	if countByConstraint(got, "equals") != 1 || *got[0].Value != "only" {
		t.Errorf("a value missing from the other side is a finding: %+v", got)
	}
	if got := CheckSnapshot(pairSnapshot(c)); len(got) != 0 {
		t.Errorf("both sides empty conform: %+v", got)
	}
}

func TestPairs_EqualsComparesTermsNotLexicalForms(t *testing.T) {
	c := PropertyConstraint{Equals: []string{"q"}}
	got := CheckSnapshot(pairSnapshot(c, val("p", "7"), num("q", "7")))
	if countByConstraint(got, "equals") == 0 {
		t.Errorf("the string 7 is not the integer 7: %+v", got)
	}
}

func TestPairs_DisjointFlagsASharedValue(t *testing.T) {
	c := PropertyConstraint{Disjoint: []string{"q"}}
	if got := CheckSnapshot(pairSnapshot(c, val("p", "a"), val("q", "b"))); len(got) != 0 {
		t.Errorf("no shared value conforms: %+v", got)
	}
	got := CheckSnapshot(pairSnapshot(c, val("p", "a"), val("p", "b"), val("q", "b")))
	if countByConstraint(got, "disjoint") != 1 || *got[0].Value != "b" {
		t.Errorf("want one disjoint finding with value b: %+v", got)
	}
}

func TestPairs_LessThanNeedsEveryValueBelowEveryOther(t *testing.T) {
	c := PropertyConstraint{LessThan: []string{"q"}}
	if got := CheckSnapshot(pairSnapshot(c, num("p", "1"), num("p", "2"), num("q", "3"), num("q", "5"))); len(got) != 0 {
		t.Errorf("all below all conforms: %+v", got)
	}
	got := CheckSnapshot(pairSnapshot(c, num("p", "1"), num("p", "4"), num("q", "3"), num("q", "5")))
	if countByConstraint(got, "lessThan") != 1 || *got[0].Value != "4" {
		t.Errorf("4 is not below 3: %+v", got)
	}
	if got := CheckSnapshot(pairSnapshot(c, num("p", "3"), num("q", "3"))); countByConstraint(got, "lessThan") != 1 {
		t.Errorf("equal is not less than: %+v", got)
	}
	if got := CheckSnapshot(pairSnapshot(c, num("p", "1"))); len(got) != 0 {
		t.Errorf("no value on the other side conforms: %+v", got)
	}
}

func TestPairs_LessThanOrEqualsAllowsEqual(t *testing.T) {
	c := PropertyConstraint{LessThanOrEquals: []string{"q"}}
	if got := CheckSnapshot(pairSnapshot(c, num("p", "3"), num("q", "3"))); len(got) != 0 {
		t.Errorf("equal conforms: %+v", got)
	}
	if got := CheckSnapshot(pairSnapshot(c, num("p", "4"), num("q", "3"))); countByConstraint(got, "lessThanOrEquals") != 1 {
		t.Errorf("4 > 3: %+v", got)
	}
}

func TestPairs_IncomparableValuesFail(t *testing.T) {
	c := PropertyConstraint{LessThan: []string{"q"}}
	iri := AssertedValue{Predicate: "q", IsIRI: true, Value: "http://x/y"}
	if got := CheckSnapshot(pairSnapshot(c, num("p", "1"), iri)); countByConstraint(got, "lessThan") != 1 {
		t.Errorf("a number and an IRI cannot be compared, which is a finding: %+v", got)
	}
	if got := CheckSnapshot(pairSnapshot(c, val("p", "a"), num("q", "3"))); countByConstraint(got, "lessThan") != 1 {
		t.Errorf("text and number cannot be compared: %+v", got)
	}
}

func TestPairs_UnsupportedPairPathsAreNotChecked(t *testing.T) {
	c := PropertyConstraint{PairUnsupported: []string{"sh:equals"}}
	res := CheckSnapshotDetailed(pairSnapshot(c, val("p", "a")))
	found := false
	for _, n := range res.NotChecked {
		if n.Construct == "sh:equals" && strings.Contains(n.Reason, "predicate") {
			found = true
		}
	}
	if !found {
		t.Errorf("want sh:equals in notChecked, got %+v", res.NotChecked)
	}
}

func TestPairs_PairKeysAreEvaluated(t *testing.T) {
	for _, k := range []string{shEquals, shDisjoint, shLessThan, shLessThanOrEquals} {
		if !isIgnoredPropertyKey(k) {
			t.Errorf("%s is evaluated now and must not be reported as unchecked", k)
		}
	}
}

func TestAddPairConstraints_ReadsSimplePathsAndFlagsTheRest(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/sparql-results+json")
		_, _ = w.Write([]byte(`{"head":{"vars":[]},"results":{"bindings":[
			{"class":{"type":"uri","value":"T"},"shape":{"type":"uri","value":"S"},"path":{"type":"uri","value":"p"},"kind":{"type":"literal","value":"equals"},"other":{"type":"uri","value":"q"}},
			{"class":{"type":"uri","value":"T"},"shape":{"type":"uri","value":"S"},"path":{"type":"uri","value":"p"},"kind":{"type":"literal","value":"lessThan"},"other":{"type":"bnode","value":"b0"}}
		]}}`))
	}))
	defer server.Close()
	own := map[string][]PropertyConstraint{"T": {{ShapeIri: "S", Path: "p"}}}
	if err := addPairConstraints(context.Background(), testClient(server.URL), own); err != nil {
		t.Fatal(err)
	}
	c := own["T"][0]
	if len(c.Equals) != 1 || c.Equals[0] != "q" || len(c.LessThan) != 0 || len(c.PairUnsupported) != 1 || c.PairUnsupported[0] != "sh:lessThan" {
		t.Errorf("got %+v", c)
	}
}

// Shared with the TypeScript suite (pair-golden.spec.ts): literal ordering the pair checks rely on.
func TestPairs_OrderGolden(t *testing.T) {
	raw, err := os.ReadFile("../../testdata/golden/pair-constraints.json")
	if err != nil {
		t.Fatal(err)
	}
	var g struct {
		Order []struct {
			Name  string `json:"name"`
			A, B  struct{ Value, Datatype string }
			Order *int `json:"order"`
		} `json:"order"`
		Cases []struct {
			Name       string `json:"name"`
			Constraint string `json:"constraint"`
			Other      string `json:"other"`
			Values     []struct {
				Predicate, Value, Datatype string
				IRI                        bool `json:"iri"`
			} `json:"values"`
			Findings int `json:"findings"`
		} `json:"cases"`
	}
	if err := json.Unmarshal(raw, &g); err != nil {
		t.Fatal(err)
	}
	if len(g.Order) == 0 || len(g.Cases) == 0 {
		t.Fatal("empty fixture")
	}
	for _, o := range g.Order {
		got, ok := compareLiterals(Bound{o.A.Value, o.A.Datatype}, Bound{o.B.Value, o.B.Datatype})
		if o.Order == nil {
			if ok {
				t.Errorf("%s: want incomparable", o.Name)
			}
			continue
		}
		if !ok || got != *o.Order {
			t.Errorf("%s: got (%d,%v) want %d", o.Name, got, ok, *o.Order)
		}
	}
	for _, c := range g.Cases {
		pc := PropertyConstraint{}
		switch c.Constraint {
		case "equals":
			pc.Equals = []string{c.Other}
		case "disjoint":
			pc.Disjoint = []string{c.Other}
		case "lessThan":
			pc.LessThan = []string{c.Other}
		case "lessThanOrEquals":
			pc.LessThanOrEquals = []string{c.Other}
		}
		var values []AssertedValue
		for _, v := range c.Values {
			values = append(values, AssertedValue{Predicate: v.Predicate, Value: v.Value, Datatype: v.Datatype, IsIRI: v.IRI})
		}
		if got := countByConstraint(CheckSnapshot(pairSnapshot(pc, values...)), c.Constraint); got != c.Findings {
			t.Errorf("%s: got %d findings, want %d", c.Name, got, c.Findings)
		}
	}
}
