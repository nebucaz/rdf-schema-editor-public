package changelog

import (
	"context"
	"strings"
	"testing"

	"github.com/nebucaz/rdf-schema-editor/backend/internal/graphdb"
)

type fakeGraph struct {
	updates  []string
	queries  []string
	asks     []string
	bindings []map[string]graphdb.Binding
	// classDeclared controls Ask's answer for the `ChangeLogEntry` existence check; defaults to true
	// (already declared) so the many tests below that don't care about class declaration keep their
	// existing update-count/indexing assertions unchanged.
	classDeclared bool
}

func (g *fakeGraph) Update(_ context.Context, u string) error {
	g.updates = append(g.updates, u)
	return nil
}
func (g *fakeGraph) Select(_ context.Context, q string) (graphdb.SelectResult, error) {
	g.queries = append(g.queries, q)
	var r graphdb.SelectResult
	r.Results.Bindings = g.bindings
	return r, nil
}
func (g *fakeGraph) Ask(_ context.Context, q string) (bool, error) {
	g.asks = append(g.asks, q)
	return g.classDeclared, nil
}

const ns = "http://example.org/o"

func svc(g *fakeGraph) *Service {
	g.classDeclared = true // ChangeLogEntry already declared: keeps existing tests' update-count/indexing assertions unchanged
	s := New(g, ns)
	s.mint = func() string { return "T1" }
	return s
}

func TestAddWritesOneEntryWithTheServersStamp(t *testing.T) {
	g := &fakeGraph{}
	iri, err := svc(g).Add(context.Background(), Entry{
		Kind: "change", Summary: `Added "Bank"`, Rationale: "CQ-3 needs it", Term: ns + "/vocab#Bank",
		Question: ns + "#CQ3", ChangeKind: "addition", Version: "",
	}, "alice", "2026-03-04T05:06:07.089Z")
	if err != nil {
		t.Fatal(err)
	}
	if iri != ns+"/schema#ChangeLogEntryT1" {
		t.Errorf("iri = %q", iri)
	}
	if len(g.updates) != 1 {
		t.Fatalf("updates = %d", len(g.updates))
	}
	u := g.updates[0]
	for _, want := range []string{
		"GRAPH <" + ns + "/schema>", `"alice"`, `"2026-03-04T05:06:07.089Z"^^<http://www.w3.org/2001/XMLSchema#dateTime>`,
		`Added \"Bank\"`, "<" + ns + "/vocab#Bank>", "<" + ns + "#CQ3>", `"addition"`,
	} {
		if !strings.Contains(u, want) {
			t.Errorf("update lacks %q:\n%s", want, u)
		}
	}
	if strings.Contains(u, "versionInfo") {
		t.Error("a plain change must not touch the version")
	}
}

// TestAddDeclaresTheChangeLogEntryClassWhenMissing guards against the bug where an exported schema
// graph, re-imported elsewhere, failed structural validation with "<entry> a <ChangeLogEntry>, which
// is not declared as owl:Class" — nothing here ever asserted the class itself, only individuals of
// it. `Add` must declare the class in its own update before (or alongside) writing the first entry.
func TestAddDeclaresTheChangeLogEntryClassWhenMissing(t *testing.T) {
	g := &fakeGraph{} // classDeclared defaults to false: the class does not exist yet
	iri, err := svcWithoutClass(g).Add(context.Background(), Entry{Kind: "change", Summary: "x"}, "alice", "t")
	if err != nil {
		t.Fatal(err)
	}
	if len(g.asks) == 0 {
		t.Fatal("never checked whether ChangeLogEntry is already declared")
	}
	classIRI := ns + "/schema#ChangeLogEntry"
	for _, a := range g.asks {
		if !strings.Contains(a, "<"+classIRI+"> a <http://www.w3.org/2002/07/owl#Class>") {
			t.Errorf("ask = %q", a)
		}
	}
	if len(g.updates) != 2 {
		t.Fatalf("updates = %d, want the class declaration plus the entry insert", len(g.updates))
	}
	classUpdate := g.updates[0]
	if !strings.Contains(classUpdate, "<"+classIRI+"> a <http://www.w3.org/2002/07/owl#Class>") ||
		!strings.Contains(classUpdate, `<http://www.w3.org/2000/01/rdf-schema#label> "ChangeLogEntry"`) {
		t.Errorf("class declaration update = %s", classUpdate)
	}
	if !strings.Contains(g.updates[1], "<"+iri+">") {
		t.Errorf("entry update = %s", g.updates[1])
	}
}

// TestAddSkipsTheClassDeclarationWhenAlreadyPresent confirms the declaration is only written once —
// a save after the class already exists must not keep re-asserting it every time.
func TestAddSkipsTheClassDeclarationWhenAlreadyPresent(t *testing.T) {
	g := &fakeGraph{}
	if _, err := svc(g).Add(context.Background(), Entry{Kind: "change", Summary: "x"}, "alice", "t"); err != nil {
		t.Fatal(err)
	}
	if len(g.updates) != 1 {
		t.Fatalf("updates = %d, want only the entry insert", len(g.updates))
	}
}

// svcWithoutClass is svc without forcing classDeclared to true, for the one test above that needs
// the class-missing path.
func svcWithoutClass(g *fakeGraph) *Service {
	s := New(g, ns)
	s.mint = func() string { return "T1" }
	return s
}

func TestAddRejectsBadInput(t *testing.T) {
	cases := map[string]Entry{
		"no summary":      {Kind: "change"},
		"bad kind":        {Kind: "nope", Summary: "x"},
		"unsafe term":     {Kind: "change", Summary: "x", Term: "http://x/> } DROP"},
		"unsafe question": {Kind: "change", Summary: "x", Question: "http://x/> }"},
		"bad change kind": {Kind: "change", Summary: "x", ChangeKind: "boom"},
		"release no ver":  {Kind: "release", Summary: "x", Namespace: ns},
		"bad version":     {Kind: "release", Summary: "x", Namespace: ns, Version: "1.0\"; DROP"},
		"release no ns":   {Kind: "release", Summary: "x", Version: "1.0.0"},
		"too long":        {Kind: "change", Summary: strings.Repeat("x", 600)},
	}
	for name, e := range cases {
		g := &fakeGraph{}
		_, err := svc(g).Add(context.Background(), e, "alice", "t")
		if err == nil || !IsInputError(err) {
			t.Errorf("%s: err = %v", name, err)
		}
		if len(g.updates) != 0 {
			t.Errorf("%s: wrote", name)
		}
	}
}

func TestReleaseSetsTheVersionInTheSameUpdate(t *testing.T) {
	g := &fakeGraph{}
	_, err := svc(g).Add(context.Background(), Entry{Kind: "release", Summary: "Notes", Version: "1.2.0", Namespace: ns + "/core"}, "bob", "t")
	if err != nil {
		t.Fatal(err)
	}
	if len(g.updates) != 1 {
		t.Fatalf("updates = %d", len(g.updates))
	}
	u := g.updates[0]
	if !strings.Contains(u, "DELETE WHERE") || !strings.Contains(u, "<"+ns+"/core> <http://www.w3.org/2002/07/owl#versionInfo> ?old") {
		t.Errorf("old version not removed:\n%s", u)
	}
	if !strings.Contains(u, `<`+ns+`/core> <http://www.w3.org/2002/07/owl#versionInfo> "1.2.0"`) {
		t.Errorf("new version missing:\n%s", u)
	}
}

func TestListFiltersAndParses(t *testing.T) {
	g := &fakeGraph{bindings: []map[string]graphdb.Binding{{
		"e": {Value: ns + "/schema#ChangeLogEntryA"}, "summary": {Value: "s"}, "by": {Value: "alice"},
		"at": {Value: "2026-01-01T00:00:00Z"}, "kind": {Value: "change"}, "term": {Value: ns + "#T"},
	}}}
	got, err := svc(g).List(context.Background(), Filter{Term: ns + "#T", Question: ns + "#CQ", Version: "1.0.0"})
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 1 || got[0].ChangedBy != "alice" || got[0].Term != ns+"#T" {
		t.Errorf("got %+v", got)
	}
	q := g.queries[0]
	for _, want := range []string{"<" + ns + "#T>", "<" + ns + "#CQ>", `"1.0.0"`, "FROM <" + ns + "/schema>"} {
		if !strings.Contains(q, want) {
			t.Errorf("query lacks %q:\n%s", want, q)
		}
	}
	if _, err := svc(g).List(context.Background(), Filter{Term: "http://x/> }"}); !IsInputError(err) {
		t.Errorf("unsafe filter accepted: %v", err)
	}
}

func TestChangeEntryIsStampedWithTheVocabularyNamespacesCurrentVersion(t *testing.T) {
	g := &fakeGraph{bindings: []map[string]graphdb.Binding{{"v": {Value: "1.1.0"}}}}
	if _, err := svc(g).Add(context.Background(), Entry{Kind: "change", Summary: "x"}, "alice", "t"); err != nil {
		t.Fatal(err)
	}
	if len(g.queries) != 1 || !strings.Contains(g.queries[0], "vocabularyNamespace") {
		t.Errorf("version lookup = %v", g.queries)
	}
	if !strings.Contains(g.updates[0], `changeVersion> "1.1.0"`) {
		t.Errorf("version not stamped:\n%s", g.updates[0])
	}
}

func TestAClientVersionOnAChangeIsKept(t *testing.T) {
	g := &fakeGraph{bindings: []map[string]graphdb.Binding{{"v": {Value: "9.9.9"}}}}
	if _, err := svc(g).Add(context.Background(), Entry{Kind: "change", Summary: "x", Version: "2.0.0"}, "alice", "t"); err != nil {
		t.Fatal(err)
	}
	if len(g.queries) != 0 || !strings.Contains(g.updates[0], `"2.0.0"`) {
		t.Errorf("queries %v update %s", g.queries, g.updates[0])
	}
}

// bindingGraph answers a query by a fixed function of the query text — needed for the two-namespace
// tests below, where the term-lookup query and the version-lookup query must each get their own answer
// (a plain fakeGraph with one `bindings` slice for everything can't tell them apart).
type bindingGraph struct {
	updates []string
	queries []string
	answer  func(q string) []map[string]graphdb.Binding
}

func (g *bindingGraph) Update(_ context.Context, u string) error {
	g.updates = append(g.updates, u)
	return nil
}

// Ask always reports the `ChangeLogEntry` class as already declared, so these tests' existing
// update[0]/queries[0] indexing (the version lookup) stays unaffected by the class-existence check.
func (g *bindingGraph) Ask(_ context.Context, _ string) (bool, error) {
	return true, nil
}

func (g *bindingGraph) Select(_ context.Context, q string) (graphdb.SelectResult, error) {
	g.queries = append(g.queries, q)
	var r graphdb.SelectResult
	r.Results.Bindings = g.answer(q)
	return r, nil
}

// twoNamespaceGraph answers `GRAPH ?g {...}` term lookups for two concepts, each living in a different
// namespace's own `/schema` graph, and `owl:versionInfo` lookups for each of those namespaces. Term
// lookups are told apart from version lookups by the `GRAPH ?g` keyword the former alone uses.
func twoNamespaceGraph(conceptA, nsA, versionA, conceptB, nsB, versionB string) *bindingGraph {
	g := &bindingGraph{}
	g.answer = func(q string) []map[string]graphdb.Binding {
		switch {
		case strings.Contains(q, "GRAPH ?g") && strings.Contains(q, "<"+conceptA+">"):
			return []map[string]graphdb.Binding{{"g": {Value: nsA + "/schema"}}}
		case strings.Contains(q, "GRAPH ?g") && conceptB != "" && strings.Contains(q, "<"+conceptB+">"):
			return []map[string]graphdb.Binding{{"g": {Value: nsB + "/schema"}}}
		case strings.Contains(q, "<"+nsA+"> <"+owlVersionInfo+">"):
			return []map[string]graphdb.Binding{{"v": {Value: versionA}}}
		case nsB != "" && strings.Contains(q, "<"+nsB+"> <"+owlVersionInfo+">"):
			return []map[string]graphdb.Binding{{"v": {Value: versionB}}}
		}
		return nil
	}
	return g
}

func TestAChangeEntryFilesUnderItsOwnConceptsNamespaceVersionNotAnArbitraryOne(t *testing.T) {
	conceptA, nsA := ns+"/A/vocab#Widget", ns+"/A"
	conceptB, nsB := ns+"/B/vocab#Gadget", ns+"/B"
	g := twoNamespaceGraph(conceptA, nsA, "1.0.0", conceptB, nsB, "2.0.0")
	s := New(g, ns)
	s.mint = func() string { return "T1" }

	if _, err := s.Add(context.Background(), Entry{Kind: "change", Summary: "A changed", Term: conceptA}, "alice", "t"); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(g.updates[0], `changeVersion> "1.0.0"`) {
		t.Errorf("namespace A entry: update = %s", g.updates[0])
	}

	if _, err := s.Add(context.Background(), Entry{Kind: "change", Summary: "B changed", Term: conceptB}, "bob", "t"); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(g.updates[1], `changeVersion> "2.0.0"`) {
		t.Errorf("namespace B entry: update = %s", g.updates[1])
	}
}

func TestANoTermChangeEntryFallsBackToTheSingleMarkedVocabularyNamespace(t *testing.T) {
	g := &fakeGraph{bindings: []map[string]graphdb.Binding{{"v": {Value: "3.3.3"}}}}
	s := svc(g)
	if _, err := s.Add(context.Background(), Entry{Kind: "change", Summary: "no term"}, "alice", "t"); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(g.updates[0], `changeVersion> "3.3.3"`) {
		t.Errorf("update = %s", g.updates[0])
	}
	if len(g.queries) != 1 || !strings.Contains(g.queries[0], "vocabularyNamespace") {
		t.Errorf("queries = %v", g.queries)
	}
}

func TestATermNotFoundInAnyGraphFallsBackToTheSingleMarkedVocabularyNamespace(t *testing.T) {
	g := &bindingGraph{}
	g.answer = func(q string) []map[string]graphdb.Binding {
		if strings.Contains(q, "vocabularyNamespace") {
			return []map[string]graphdb.Binding{{"v": {Value: "9.0.0"}}}
		}
		return nil // the term-lookup query finds nothing anywhere
	}
	s := New(g, ns)
	s.mint = func() string { return "T1" }
	if _, err := s.Add(context.Background(), Entry{Kind: "change", Summary: "unknown term", Term: ns + "#Unknown"}, "alice", "t"); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(g.updates[0], `changeVersion> "9.0.0"`) {
		t.Errorf("update = %s", g.updates[0])
	}
}
