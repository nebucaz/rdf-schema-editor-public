package validation

import (
	"context"
	"encoding/json"
	"os"
	"strings"
	"testing"

	"github.com/nebucaz/rdf-schema-editor/backend/internal/config"
	"github.com/nebucaz/rdf-schema-editor/backend/internal/graphdb"
)

func inSnapshot(allowed []Term, values ...AssertedValue) ValidationSnapshot {
	return ValidationSnapshot{
		OwnConstraints:   map[string][]PropertyConstraint{"Person": {{Path: "status", ShapeIri: "S", In: allowed}}},
		IndividualTypes:  map[string][]string{"alice": {"Person"}},
		IndividualValues: map[string][]AssertedValue{"alice": values},
	}
}

func TestCheckSnapshot_InFlagsValueOutsideList(t *testing.T) {
	allowed := []Term{{Value: "open", Datatype: xsdString}, {Value: "closed", Datatype: xsdString}}
	got := CheckSnapshot(inSnapshot(allowed,
		AssertedValue{Predicate: "status", Value: "open", Datatype: xsdString},
		AssertedValue{Predicate: "status", Value: "stuck", Datatype: xsdString},
	))
	if countByConstraint(got, "in") != 1 {
		t.Fatalf("got %+v, want one in violation", got)
	}
	if got[0].Value == nil || *got[0].Value != "stuck" {
		t.Errorf("finding value = %v, want stuck", got[0].Value)
	}
}

func TestCheckSnapshot_InAcceptsEveryListedValue(t *testing.T) {
	allowed := []Term{{Value: "open", Datatype: xsdString}, {Value: "7", Datatype: "http://www.w3.org/2001/XMLSchema#integer"}, {IsIRI: true, Value: "http://ns#Red"}}
	got := CheckSnapshot(inSnapshot(allowed,
		AssertedValue{Predicate: "status", Value: "open", Datatype: xsdString},
		AssertedValue{Predicate: "status", Value: "7", Datatype: "http://www.w3.org/2001/XMLSchema#integer"},
		AssertedValue{Predicate: "status", IsIRI: true, Value: "http://ns#Red"},
	))
	if len(got) != 0 {
		t.Errorf("got %+v, want none", got)
	}
}

func TestCheckSnapshot_InComparesTermsNotLexicalForms(t *testing.T) {
	allowed := []Term{{Value: "7", Datatype: "http://www.w3.org/2001/XMLSchema#integer"}}
	got := CheckSnapshot(inSnapshot(allowed,
		AssertedValue{Predicate: "status", Value: "7", Datatype: xsdString},
	))
	if countByConstraint(got, "in") != 1 {
		t.Errorf("a string \"7\" is not the integer 7: got %+v", got)
	}
	// A language-tagged literal is a different term from the plain one; a blank node is never listed.
	allowed = []Term{{Value: "open", Datatype: xsdString}}
	got = CheckSnapshot(inSnapshot(allowed,
		AssertedValue{Predicate: "status", Value: "open", Datatype: rdfLangString, Lang: "en"},
		AssertedValue{Predicate: "status", IsBlank: true, Value: "b0"},
	))
	if countByConstraint(got, "in") != 1 {
		t.Errorf("got %+v, want one in violation (the first offender)", got)
	}
}

func TestFetchListConstraints_InValuesLandOnTheConstraint(t *testing.T) {
	server, lastQuery := newCapturingServer(t, func(query string) string {
		return `{"results":{"bindings":[
			{"class":{"type":"uri","value":"http://ns#Person"},"shape":{"type":"uri","value":"http://ns#S"},"path":{"type":"uri","value":"http://ns#status"},"kind":{"type":"literal","value":"in"},"value":{"type":"literal","value":"open"}},
			{"class":{"type":"uri","value":"http://ns#Person"},"shape":{"type":"uri","value":"http://ns#S"},"path":{"type":"uri","value":"http://ns#status"},"kind":{"type":"literal","value":"in"},"value":{"type":"literal","value":"3","datatype":"http://www.w3.org/2001/XMLSchema#integer"}},
			{"class":{"type":"uri","value":"http://ns#Person"},"shape":{"type":"uri","value":"http://ns#S"},"path":{"type":"uri","value":"http://ns#status"},"kind":{"type":"literal","value":"in"},"value":{"type":"uri","value":"http://ns#Red"}}
		]}}`
	})
	defer server.Close()
	gdb := graphdb.NewClient(config.Config{GraphDBEndpointURL: server.URL})
	own := map[string][]PropertyConstraint{"http://ns#Person": {{ShapeIri: "http://ns#S", Path: "http://ns#status"}}}
	if err := addListConstraints(context.Background(), gdb, own); err != nil {
		t.Fatal(err)
	}
	assertUnscoped(t, *lastQuery)
	in := own["http://ns#Person"][0].In
	if len(in) != 3 || in[0] != (Term{Value: "open", Datatype: xsdString}) || in[1].Datatype != "http://www.w3.org/2001/XMLSchema#integer" || !in[2].IsIRI {
		t.Errorf("In = %+v", in)
	}
}

func TestIgnoredPropertyKeys_InIsEvaluated(t *testing.T) {
	if !isIgnoredPropertyKey(shIn) {
		t.Error("sh:in is checked now, so it must not be listed as not checked")
	}
	if strings.Contains(shIn, " ") {
		t.Error("bad constant")
	}
}

type goldenTerm struct {
	IRI      bool   `json:"iri"`
	Value    string `json:"value"`
	Datatype string `json:"datatype"`
	Lang     string `json:"lang"`
}

func (g goldenTerm) term() Term {
	t := Term{IsIRI: g.IRI, Value: g.Value, Datatype: g.Datatype, Lang: g.Lang}
	if !t.IsIRI && t.Datatype == "" {
		t.Datatype = xsdString
	}
	return t
}

func (g goldenTerm) asserted() AssertedValue {
	v := AssertedValue{IsIRI: g.IRI, Value: g.Value, Datatype: g.Datatype, Lang: g.Lang}
	if !v.IsIRI && v.Datatype == "" {
		v.Datatype = xsdString
	}
	return v
}

// Shared with the TypeScript suite (facet-golden.spec.ts): both sides agree on what "this value is in the list" means.
func TestIn_Golden(t *testing.T) {
	raw, err := os.ReadFile("../../testdata/golden/facets.json")
	if err != nil {
		t.Fatal(err)
	}
	var golden struct {
		In []struct {
			Name    string       `json:"name"`
			Allowed []goldenTerm `json:"allowed"`
			Value   goldenTerm   `json:"value"`
			Listed  bool         `json:"listed"`
		} `json:"in"`
	}
	if err := json.Unmarshal(raw, &golden); err != nil {
		t.Fatal(err)
	}
	if len(golden.In) == 0 {
		t.Fatal("no vectors")
	}
	for _, v := range golden.In {
		var allowed []Term
		for _, a := range v.Allowed {
			allowed = append(allowed, a.term())
		}
		_, violates := checkIn(PropertyConstraint{In: allowed}, []AssertedValue{v.Value.asserted()})
		if violates == v.Listed {
			t.Errorf("%s: listed = %v, want %v", v.Name, !violates, v.Listed)
		}
	}
}

func testCtx() context.Context { return context.Background() }

func testClient(url string) *graphdb.Client {
	return graphdb.NewClient(config.Config{GraphDBEndpointURL: url})
}
