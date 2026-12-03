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

// nestedSnapshot: Person has constraint c on path "p"; Address shape "A" (own constraints under class Address) needs a city.
func nestedSnapshot(c PropertyConstraint, extra map[string][]PropertyConstraint, values map[string][]AssertedValue) ValidationSnapshot {
	c.Path = "p"
	c.ShapeIri = "S"
	own := map[string][]PropertyConstraint{
		"T":       {c},
		"Address": {{ShapeIri: "A", Path: "city", MinCount: intPtr(1)}},
	}
	for k, v := range extra {
		own[k] = append(own[k], v...)
	}
	vals := map[string][]AssertedValue{
		"i":     {{Predicate: "p", IsIRI: true, Value: "a1"}, {Predicate: "p", IsIRI: true, Value: "a2"}},
		"a1":    {val("city", "Bern")},
		"a2":    {val("street", "Main")},
		"other": {},
	}
	for k, v := range values {
		vals[k] = v
	}
	return ValidationSnapshot{
		OwnConstraints:   own,
		IndividualTypes:  map[string][]string{"i": {"T"}, "a1": {"Address"}, "a2": {"Address"}},
		IndividualValues: vals,
	}
}

func TestNested_NodeFlagsAValueThatBreaksTheReferencedShape(t *testing.T) {
	c := PropertyConstraint{Nested: []NestedConstraint{{Kind: "node", Ref: ShapeRef{ShapeIri: "A"}}}}
	got := CheckSnapshot(nestedSnapshot(c, nil, nil))
	// the individuals a1 and a2 also carry the Address shape themselves: only i's own finding is under test
	var node []Violation
	for _, v := range got {
		if v.Constraint == "node" {
			node = append(node, v)
		}
	}
	if len(node) != 1 || node[0].IndividualIri != "i" || *node[0].Value != "a2" {
		t.Errorf("want one node finding on i for a2, got %+v", got)
	}
}

func TestNested_NodeWithAnInlineSimpleShape(t *testing.T) {
	c := PropertyConstraint{Nested: []NestedConstraint{{Kind: "node", Ref: ShapeRef{Inner: &InnerShape{Class: "Address"}}}}}
	if got := CheckSnapshot(nestedSnapshot(c, nil, nil)); countByConstraint(got, "node") != 0 {
		t.Errorf("both values are addresses: %+v", got)
	}
	c = PropertyConstraint{Nested: []NestedConstraint{{Kind: "node", Ref: ShapeRef{Inner: &InnerShape{Class: "Company"}}}}}
	if got := CheckSnapshot(nestedSnapshot(c, nil, nil)); countByConstraint(got, "node") != 1 {
		t.Errorf("neither is a company: %+v", got)
	}
}

func TestNested_QualifiedCounts(t *testing.T) {
	ref := ShapeRef{ShapeIri: "A"}
	min2 := PropertyConstraint{Nested: []NestedConstraint{{Kind: "qualified", Ref: ref, QualifiedMin: intPtr(2)}}}
	got := CheckSnapshot(nestedSnapshot(min2, nil, nil))
	if countByConstraint(got, "qualifiedMinCount") != 1 {
		t.Errorf("only one of two values conforms, min 2: %+v", got)
	}
	min1 := PropertyConstraint{Nested: []NestedConstraint{{Kind: "qualified", Ref: ref, QualifiedMin: intPtr(1), QualifiedMax: intPtr(1)}}}
	if got := CheckSnapshot(nestedSnapshot(min1, nil, nil)); countByConstraint(got, "qualifiedMinCount")+countByConstraint(got, "qualifiedMaxCount") != 0 {
		t.Errorf("exactly one conforms: %+v", got)
	}
	max0 := PropertyConstraint{Nested: []NestedConstraint{{Kind: "qualified", Ref: ref, QualifiedMax: intPtr(0)}}}
	if got := CheckSnapshot(nestedSnapshot(max0, nil, nil)); countByConstraint(got, "qualifiedMaxCount") != 1 {
		t.Errorf("one conforms, max 0: %+v", got)
	}
}

func TestNested_CycleIsGuardedAndReported(t *testing.T) {
	// shape R: path "next" must itself conform to R; x -> x loops.
	r := PropertyConstraint{ShapeIri: "R", Path: "next", Nested: []NestedConstraint{{Kind: "node", Ref: ShapeRef{ShapeIri: "R"}}}}
	s := ValidationSnapshot{
		OwnConstraints:   map[string][]PropertyConstraint{"Node": {r}},
		IndividualTypes:  map[string][]string{"x": {"Node"}},
		IndividualValues: map[string][]AssertedValue{"x": {{Predicate: "next", IsIRI: true, Value: "x"}}},
	}
	res := CheckSnapshotDetailed(s)
	if countByConstraint(res.Violations, "node") != 0 {
		t.Errorf("a cycle assumes conformance: %+v", res.Violations)
	}
	if !hasNotChecked(res, "sh:node", "recursive") {
		t.Errorf("want the cycle in notChecked: %+v", res.NotChecked)
	}
}

func TestNested_DepthLimit(t *testing.T) {
	// a chain n0 -> n1 -> ... -> n9, every node must satisfy the shape for its next.
	r := PropertyConstraint{ShapeIri: "R", Path: "next", Nested: []NestedConstraint{{Kind: "node", Ref: ShapeRef{ShapeIri: "R"}}}}
	values := map[string][]AssertedValue{}
	types := map[string][]string{}
	for i := 0; i < 10; i++ {
		id := string(rune('a' + i))
		next := string(rune('a' + i + 1))
		types[id] = []string{"Node"}
		if i < 9 {
			values[id] = []AssertedValue{{Predicate: "next", IsIRI: true, Value: next}}
		}
	}
	res := CheckSnapshotDetailed(ValidationSnapshot{OwnConstraints: map[string][]PropertyConstraint{"Node": {r}}, IndividualTypes: types, IndividualValues: values})
	if !hasNotChecked(res, "sh:node", "deeper") {
		t.Errorf("want the depth limit in notChecked: %+v", res.NotChecked)
	}
}

func TestNested_UnknownReferencedShapeIsNotChecked(t *testing.T) {
	c := PropertyConstraint{Nested: []NestedConstraint{{Kind: "node", Ref: ShapeRef{ShapeIri: "Missing"}}}}
	res := CheckSnapshotDetailed(nestedSnapshot(c, nil, nil))
	if countByConstraint(res.Violations, "node") != 0 || !hasNotChecked(res, "sh:node", "sh:targetClass") {
		t.Errorf("got %+v / %+v", res.Violations, res.NotChecked)
	}
}

func TestNested_UnsupportedIsNotChecked(t *testing.T) {
	c := PropertyConstraint{NestedUnsupported: []NotChecked{{Construct: "sh:qualifiedValueShape", Reason: "x sh:closed"}}}
	if res := CheckSnapshotDetailed(nestedSnapshot(c, nil, nil)); !hasNotChecked(res, "sh:qualifiedValueShape", "sh:closed") {
		t.Errorf("%+v", res.NotChecked)
	}
}

func hasNotChecked(res CheckResult, construct, reasonPart string) bool {
	for _, n := range res.NotChecked {
		if n.Construct == construct && strings.Contains(n.Reason, reasonPart) {
			return true
		}
	}
	return false
}

func TestNested_KeysAreEvaluated(t *testing.T) {
	for _, k := range []string{shNode, shQualifiedValueShape, shQualifiedMinCount, shQualifiedMaxCount, shQualifiedValueShapesDisjoint} {
		if !isIgnoredPropertyKey(k) {
			t.Errorf("%s is handled now", k)
		}
	}
}

func nestedRow(kind, ref, reftype, p, o, otype, extra string) string {
	return `{"class":{"type":"uri","value":"T"},"shape":{"type":"uri","value":"S"},"path":{"type":"uri","value":"p"},"kind":{"type":"literal","value":"` + kind + `"},"ref":{"type":"` + reftype + `","value":"` + ref + `"}` +
		`,"p":{"type":"uri","value":"` + p + `"},"o":{"type":"` + otype + `","value":"` + o + `"}` + extra + `}`
}

func loadNested(t *testing.T, rows []string) (PropertyConstraint, []NotChecked) {
	t.Helper()
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/sparql-results+json")
		_, _ = w.Write([]byte(`{"head":{"vars":[]},"results":{"bindings":[` + strings.Join(rows, ",") + `]}}`))
	}))
	defer server.Close()
	own := map[string][]PropertyConstraint{"T": {{ShapeIri: "S", Path: "p"}}}
	nc, err := addNestedConstraints(context.Background(), testClient(server.URL), own)
	if err != nil {
		t.Fatal(err)
	}
	return own["T"][0], nc
}

func TestAddNestedConstraints_ReadsNodeAndQualifiedReferences(t *testing.T) {
	c, _ := loadNested(t, []string{
		nestedRow("node", "http://x/AddressShape", "uri", shNS+"targetClass", "http://x/Address", "uri", ""),
		nestedRow("qualified", "b1", "bnode", shClass, "http://x/Phone", "uri", `,"qmin":{"type":"literal","value":"1"},"qmax":{"type":"literal","value":"2"}`),
	})
	if len(c.Nested) != 2 || len(c.NestedUnsupported) != 0 {
		t.Fatalf("got %+v", c)
	}
	var node, q NestedConstraint
	for _, n := range c.Nested {
		if n.Kind == "node" {
			node = n
		} else {
			q = n
		}
	}
	if node.Ref.ShapeIri != "http://x/AddressShape" || q.Ref.Inner == nil || q.Ref.Inner.Class != "http://x/Phone" || *q.QualifiedMin != 1 || *q.QualifiedMax != 2 {
		t.Errorf("node %+v qualified %+v", node, q)
	}
}

func TestAddNestedConstraints_InlineShapesWithOtherPredicatesAndDisjointAreNotChecked(t *testing.T) {
	c, _ := loadNested(t, []string{
		nestedRow("node", "b1", "bnode", shProperty, "b2", "bnode", ""),
		nestedRow("qualified", "http://x/Q", "uri", shNS+"targetClass", "http://x/Q", "uri", `,"disjoint":{"type":"literal","value":"true"}`),
	})
	if len(c.Nested) != 0 || len(c.NestedUnsupported) != 2 {
		t.Fatalf("got %+v", c)
	}
	joined := c.NestedUnsupported[0].Reason + c.NestedUnsupported[1].Reason
	if !strings.Contains(joined, "sh:property") || !strings.Contains(joined, "sh:qualifiedValueShapesDisjoint") {
		t.Errorf("reasons: %+v", c.NestedUnsupported)
	}
}

func TestAddNestedConstraints_RowCapReportsNotChecked(t *testing.T) {
	var rows []string
	for i := 0; i < DefaultSparqlLimits.MaxRows+1; i++ {
		rows = append(rows, nestedRow("node", "http://x/A", "uri", shNS+"targetClass", "http://x/Address", "uri", ""))
	}
	_, nc := loadNested(t, rows)
	if len(nc) != 1 || !strings.Contains(nc[0].Reason, "row cap") {
		t.Errorf("want a row cap notChecked, got %+v", nc)
	}
}

// Shared with the TypeScript suite (nested-golden.spec.ts).
func TestNested_Golden(t *testing.T) {
	raw, err := os.ReadFile("../../testdata/golden/nested-constraints.json")
	if err != nil {
		t.Fatal(err)
	}
	var g struct {
		Cases []struct {
			Name     string `json:"name"`
			Min, Max *int
			Values   []string `json:"conformingValues"`
			Total    int      `json:"total"`
			Findings int      `json:"findings"`
		} `json:"cases"`
	}
	if err := json.Unmarshal(raw, &g); err != nil || len(g.Cases) == 0 {
		t.Fatal(err, len(g.Cases))
	}
	for _, c := range g.Cases {
		n := &NestedConstraint{Kind: "qualified", Ref: ShapeRef{Inner: &InnerShape{Class: "Good"}}, QualifiedMin: c.Min, QualifiedMax: c.Max}
		var vals []AssertedValue
		types := map[string][]string{"i": {"T"}}
		for k := 0; k < c.Total; k++ {
			id := "v" + string(rune('a'+k))
			vals = append(vals, AssertedValue{Predicate: "p", IsIRI: true, Value: id})
			if k < len(c.Values) {
				types[id] = []string{"Good"}
			}
		}
		s := ValidationSnapshot{
			OwnConstraints:   map[string][]PropertyConstraint{"T": {{Path: "p", ShapeIri: "S", Nested: []NestedConstraint{*n}}}},
			IndividualTypes:  types,
			IndividualValues: map[string][]AssertedValue{"i": vals},
		}
		got := CheckSnapshot(s)
		if k := countByConstraint(got, "qualifiedMinCount") + countByConstraint(got, "qualifiedMaxCount"); k != c.Findings {
			t.Errorf("%s: %d findings, want %d (%+v)", c.Name, k, c.Findings, got)
		}
	}
}
