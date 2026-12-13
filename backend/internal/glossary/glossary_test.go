package glossary

import (
	"context"
	"encoding/json"
	"os"
	"strings"
	"testing"

	"github.com/nebucaz/rdf-schema-editor/backend/internal/graphdb"
)

const (
	defaultNS = "http://example.org/default"
	coreNS    = "http://example.org/core"
	domainNS  = "http://example.org/domainb"
	schemaNS  = defaultNS + "/schema#"
)

// fixture mirrors the app's own model (see testdata/golden/glossary.json).
type fixture struct {
	Schemes []struct {
		IRI, Name, Description string
		Metadata               struct{ Title, Creator, Publisher, Rights, Modified string }
	} `json:"schemes"`
	Concepts []struct {
		IRI           string
		PrefLabels    []fixLang
		AltLabels     []fixLang
		HiddenLabels  []fixLang
		Definitions   []fixLang
		ScopeNotes    []fixLang
		Notation      []string
		Example       []string
		EditorialNote []string
		SchemeIri     string
		TopConcept    bool
		Status        string
		Created       string
		Modified      string
		Broader       []string
		Related       []string
		Mappings      []struct{ Kind, Target string }
	} `json:"concepts"`
}

type fixLang struct{ Text, Lang string }

func loadFixture(t *testing.T) fixture {
	t.Helper()
	raw, err := os.ReadFile("../../testdata/golden/glossary.json")
	if err != nil {
		t.Fatal(err)
	}
	var f fixture
	if err := json.Unmarshal(raw, &f); err != nil {
		t.Fatal(err)
	}
	return f
}

func iri(v string) graphdb.Binding    { return graphdb.Binding{Type: "uri", Value: v} }
func lit(v string) graphdb.Binding    { return graphdb.Binding{Type: "literal", Value: v} }
func tag(v, l string) graphdb.Binding { return graphdb.Binding{Type: "literal", Value: v, Lang: l} }
func typed(v, dt string) graphdb.Binding {
	return graphdb.Binding{Type: "literal", Value: v, Datatype: dt}
}

// nsRows is one namespace's raw scheme/concept rows, as a fakeGraph serves them for that namespace's
// own `/vocab` graph.
type nsRows struct {
	schemes  []map[string]graphdb.Binding
	concepts []map[string]graphdb.Binding
}

// fakeGraph answers the three query shapes the service sends: the `vocabularyNamespace` discovery
// query (answered from nsList, in whatever order given — the service itself sorts), a `ConceptScheme`
// query and a `Concept` query for one base's own `/vocab` graph (matched by the literal `<base/vocab>`
// substring in the query's `FROM` clause, since each base gets its own fixture rows here).
type fakeGraph struct {
	queries []string
	nsList  []string
	data    map[string]*nsRows
}

func (g *fakeGraph) Select(_ context.Context, q string) (graphdb.SelectResult, error) {
	g.queries = append(g.queries, q)
	var r graphdb.SelectResult
	if strings.Contains(q, "vocabularyNamespace") {
		for _, n := range g.nsList {
			r.Results.Bindings = append(r.Results.Bindings, map[string]graphdb.Binding{"ns": iri(n)})
		}
		return r, nil
	}
	for base, rows := range g.data {
		if !strings.Contains(q, "<"+base+"/vocab>") {
			continue
		}
		if strings.Contains(q, "ConceptScheme") {
			r.Results.Bindings = rows.schemes
		} else {
			r.Results.Bindings = rows.concepts
		}
		return r, nil
	}
	return r, nil
}

func row(s string, p string, o graphdb.Binding) map[string]graphdb.Binding {
	return map[string]graphdb.Binding{"s": iri(s), "p": iri(p), "o": o}
}

// rowsFromFixture turns the fixture into the rows a GraphDB would return, hidden labels and editorial
// notes included (the service must not serve them even if they reach it).
func rowsFromFixture(f fixture) *nsRows {
	rows := &nsRows{}
	for _, s := range f.Schemes {
		rows.schemes = append(rows.schemes,
			row(s.IRI, rdfs+"label", lit(s.Name)), row(s.IRI, rdfs+"comment", lit(s.Description)),
			row(s.IRI, dct+"title", lit(s.Metadata.Title)), row(s.IRI, dct+"creator", lit(s.Metadata.Creator)),
			row(s.IRI, dct+"publisher", lit(s.Metadata.Publisher)), row(s.IRI, dct+"rights", lit(s.Metadata.Rights)),
			row(s.IRI, dct+"modified", typed(s.Metadata.Modified, xsd+"dateTime")))
	}
	for _, c := range f.Concepts {
		add := func(p string, o graphdb.Binding) { rows.concepts = append(rows.concepts, row(c.IRI, p, o)) }
		for _, l := range c.PrefLabels {
			add(skos+"prefLabel", tag(l.Text, l.Lang))
		}
		for _, l := range c.AltLabels {
			add(skos+"altLabel", tag(l.Text, l.Lang))
		}
		for _, l := range c.HiddenLabels {
			add(skos+"hiddenLabel", tag(l.Text, l.Lang))
		}
		for _, e := range c.EditorialNote {
			add(skos+"editorialNote", lit(e))
		}
		for _, l := range c.Definitions {
			add(skos+"definition", tag(l.Text, l.Lang))
		}
		for _, l := range c.ScopeNotes {
			add(skos+"scopeNote", tag(l.Text, l.Lang))
		}
		for _, n := range c.Notation {
			add(skos+"notation", lit(n))
		}
		for _, e := range c.Example {
			add(skos+"example", lit(e))
		}
		add(skos+"inScheme", iri(c.SchemeIri))
		if c.TopConcept {
			add(skos+"topConceptOf", iri(c.SchemeIri))
		}
		for _, b := range c.Broader {
			add(skos+"broader", iri(b))
		}
		for _, r := range c.Related {
			add(skos+"related", iri(r))
		}
		for _, m := range c.Mappings {
			add(skos+m.Kind, iri(m.Target))
		}
		add(schemaNS+"status", lit(c.Status))
		add(schemaNS+"disambiguation", lit("internal"))
		add(dct+"created", typed(c.Created, xsd+"date"))
		add(dct+"modified", typed(c.Modified, xsd+"date"))
	}
	return rows
}

// graphFrom builds a single-vocab-namespace fakeGraph from the golden fixture, as before STORY-641.
func graphFrom(f fixture) *fakeGraph {
	return &fakeGraph{nsList: []string{coreNS}, data: map[string]*nsRows{coreNS: rowsFromFixture(f)}}
}

// oneConceptGraph is a minimal fixture for one base: one scheme and one concept at
// "<base>/vocab#<conceptLocal>", for tests that only care about namespace plumbing, not full concept
// field coverage (that's graphFrom's job).
func oneConceptRows(schemeLocal, conceptLocal, base, label string) *nsRows {
	schemeIRI := base + "/vocab#" + schemeLocal
	conceptIRI := base + "/vocab#" + conceptLocal
	return &nsRows{
		schemes: []map[string]graphdb.Binding{row(schemeIRI, rdfs+"label", lit(schemeLocal))},
		concepts: []map[string]graphdb.Binding{
			row(conceptIRI, skos+"prefLabel", tag(label, "en")),
			row(conceptIRI, skos+"inScheme", iri(schemeIRI)),
		},
	}
}

func newService(g *fakeGraph) *Service { return New(g, defaultNS, schemaNS) }

func TestTurtleMatchesTheGoldenFile(t *testing.T) {
	f := loadFixture(t)
	svc := newService(graphFrom(f))
	v, err := svc.Load(context.Background(), "")
	if err != nil {
		t.Fatal(err)
	}
	got := Turtle(v.Schemes, v.Concepts)
	path := "../../testdata/golden/glossary.ttl"
	if os.Getenv("UPDATE_GOLDEN") != "" {
		if err := os.WriteFile(path, []byte(got), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	want, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("%v (run UPDATE_GOLDEN=1 go test ./internal/glossary to create it)", err)
	}
	if got != string(want) {
		t.Errorf("turtle differs from the golden file:\n%s", got)
	}
	if again := Turtle(v.Schemes, v.Concepts); again != got {
		t.Error("two runs differ")
	}
}

func TestNeitherFormatServesHiddenLabelsEditorialNotesOrInternalFields(t *testing.T) {
	f := loadFixture(t)
	g := graphFrom(f)
	v, err := newService(g).Load(context.Background(), "")
	if err != nil {
		t.Fatal(err)
	}
	asJSON, _ := json.Marshal(v.Concepts)
	text := string(asJSON) + Turtle(v.Schemes, v.Concepts)
	for _, banned := range []string{"Headcount", "Sister", "ask HR", "internal remark", "internal", "hiddenLabel", "editorialNote", "disambiguation"} {
		if strings.Contains(text, banned) {
			t.Errorf("output contains %q", banned)
		}
	}
	for _, q := range g.queries {
		for _, banned := range []string{"hiddenLabel", "editorialNote"} {
			if strings.Contains(q, banned) {
				t.Errorf("query asks for %s:\n%s", banned, q)
			}
		}
	}
}

func TestConceptFieldsAndDerivedRelations(t *testing.T) {
	v, err := newService(graphFrom(loadFixture(t))).Load(context.Background(), "")
	if err != nil {
		t.Fatal(err)
	}
	if len(v.Concepts) != 3 || v.Concepts[0].IRI > v.Concepts[1].IRI {
		t.Fatalf("not three concepts in IRI order: %+v", v.Concepts)
	}
	byID := map[string]Concept{}
	for _, c := range v.Concepts {
		byID[c.ID] = c
	}
	staff := byID["Staff"]
	if staff.PrefLabel["en"] != "Staff" || staff.PrefLabel["de"] != "Personal" {
		t.Errorf("prefLabel = %v", staff.PrefLabel)
	}
	if staff.Definition["en"] != "People employed by the hospital." || staff.Definition["de"] != "Beschäftigte des Spitals." {
		t.Errorf("definition = %v", staff.Definition)
	}
	if staff.ScopeNote["und"] != "Includes contractors.\nExcludes volunteers." {
		t.Errorf("an untagged scope note belongs under the no-language key: %v", staff.ScopeNote)
	}
	if got := byID["Nurse"].Definition; len(got) != 1 || got["und"] != "A registered nurse." {
		t.Errorf("an untagged definition belongs under the no-language key: %v", got)
	}
	if byID["Doctor"].ScopeNote == nil || len(byID["Doctor"].ScopeNote) != 0 {
		t.Errorf("an absent scope note must be {} not null: %#v", byID["Doctor"].ScopeNote)
	}
	if len(staff.Narrower) != 2 || staff.Narrower[0] != coreNS+"/vocab#Doctor" {
		t.Errorf("narrower = %v", staff.Narrower)
	}
	if len(byID["Doctor"].Related) != 1 || byID["Doctor"].Related[0] != coreNS+"/vocab#Nurse" {
		t.Errorf("related must be symmetric: %v", byID["Doctor"].Related)
	}
	if staff.Status != "active" || staff.ModifiedAt != "2026-10-30" || staff.Scheme != coreNS+"/vocab#Workforce" {
		t.Errorf("staff = %+v", staff)
	}
	if staff.Broader == nil || staff.Mappings == nil || staff.Example == nil {
		t.Error("empty lists must be [] not null")
	}
}

func TestListFiltersAndPaging(t *testing.T) {
	svc := newService(graphFrom(loadFixture(t)))
	ctx := context.Background()

	all, err := svc.Concepts(ctx, Filter{})
	if err != nil || len(all.Items) != 3 || all.HasMore || all.Page != 1 {
		t.Fatalf("all = %+v, %v", all, err)
	}
	p1, _ := svc.Concepts(ctx, Filter{PageSize: 2})
	p2, _ := svc.Concepts(ctx, Filter{PageSize: 2, Page: 2})
	if len(p1.Items) != 2 || !p1.HasMore || len(p2.Items) != 1 || p2.HasMore {
		t.Errorf("paging: %d/%v then %d/%v", len(p1.Items), p1.HasMore, len(p2.Items), p2.HasMore)
	}
	since, _ := svc.Concepts(ctx, Filter{ModifiedSince: "2026-11-01"})
	if len(since.Items) != 1 || since.Items[0].ID != "Nurse" {
		t.Errorf("modifiedSince = %+v", since.Items)
	}
	de, _ := svc.Concepts(ctx, Filter{Lang: "de"})
	if len(de.Items) != 1 || de.Items[0].ID != "Staff" || len(de.Items[0].PrefLabel) != 1 {
		t.Errorf("lang = %+v", de.Items)
	}
	if got := de.Items[0].Definition; len(got) != 1 || got["de"] != "Beschäftigte des Spitals." {
		t.Errorf("lang=de must return only the German definition: %v", got)
	}
	if got := de.Items[0].ScopeNote; len(got) != 0 {
		t.Errorf("lang=de must not return scope notes of other languages: %v", got)
	}
	none, _ := svc.Concepts(ctx, Filter{SchemeID: "Missing"})
	if none.Items == nil || len(none.Items) != 0 {
		t.Errorf("an empty result must be [] not nil: %#v", none.Items)
	}
	one, _ := svc.Concepts(ctx, Filter{SchemeID: "Workforce"})
	if len(one.Items) != 3 {
		t.Errorf("scheme filter = %d", len(one.Items))
	}
}

func TestInvalidInputIsRejected(t *testing.T) {
	svc := newService(graphFrom(loadFixture(t)))
	for name, f := range map[string]Filter{
		"scheme id":     {SchemeID: "a b> } DROP"},
		"lang":          {Lang: "e n"},
		"modifiedSince": {ModifiedSince: "yesterday"},
		"page":          {Page: -1},
		"page size":     {PageSize: 100000},
		"namespace":     {Namespace: "http://x/> } DROP"},
	} {
		if _, err := svc.Concepts(context.Background(), f); !IsInputError(err) {
			t.Errorf("%s: err = %v", name, err)
		}
	}
	if _, err := svc.Concept(context.Background(), "x y"); !IsInputError(err) {
		t.Errorf("bad id: %v", err)
	}
}

func TestOneConceptAndNotFound(t *testing.T) {
	svc := newService(graphFrom(loadFixture(t)))
	c, err := svc.Concept(context.Background(), "Nurse")
	if err != nil || c.ID != "Nurse" {
		t.Fatalf("%+v, %v", c, err)
	}
	if _, err := svc.Concept(context.Background(), "Nobody"); !IsNotFound(err) {
		t.Errorf("err = %v", err)
	}
}

func TestSchemes(t *testing.T) {
	svc := newService(graphFrom(loadFixture(t)))
	s, err := svc.Schemes(context.Background(), "")
	if err != nil || len(s) != 1 {
		t.Fatalf("%v, %v", s, err)
	}
	if s[0].ID != "Workforce" || s[0].Title != "Workforce thesaurus" || s[0].Publisher != `Hospital "Mercy"` {
		t.Errorf("scheme = %+v", s[0])
	}
}

func TestWithoutAVocabularyNamespaceEverythingIsEmpty(t *testing.T) {
	g := graphFrom(loadFixture(t))
	g.nsList = nil
	svc := newService(g)
	page, err := svc.Concepts(context.Background(), Filter{})
	if err != nil || page.Items == nil || len(page.Items) != 0 {
		t.Errorf("%+v, %v", page, err)
	}
	schemes, err := svc.Schemes(context.Background(), "")
	if err != nil || schemes == nil || len(schemes) != 0 {
		t.Errorf("%v, %v", schemes, err)
	}
}

func TestTheVocabularyBaseIsCheckedBeforeItIsSplicedIntoAQuery(t *testing.T) {
	g := graphFrom(loadFixture(t))
	g.nsList = []string{"http://x/> } DROP ALL {"}
	if _, err := newService(g).Load(context.Background(), ""); err == nil {
		t.Error("an unsafe namespace IRI must be refused")
	}
}

// --- STORY-641: multiple vocabulary namespaces ---

func twoNamespaceGraph() *fakeGraph {
	return &fakeGraph{
		nsList: []string{domainNS, coreNS}, // deliberately unsorted; the service must sort
		data: map[string]*nsRows{
			coreNS:   oneConceptRows("CoreScheme", "Alpha", coreNS, "Core Alpha"),
			domainNS: oneConceptRows("DomainScheme", "Alpha", domainNS, "Domain Alpha"),
		},
	}
}

func TestVocabularyBasesReturnsEveryMarkedNamespaceSorted(t *testing.T) {
	svc := newService(twoNamespaceGraph())
	bases, err := svc.vocabularyBases(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if len(bases) != 2 || bases[0] != coreNS || bases[1] != domainNS {
		t.Errorf("bases = %v", bases)
	}
}

func TestNamespaceFilterScopesResultsOmittingAggregates(t *testing.T) {
	svc := newService(twoNamespaceGraph())
	ctx := context.Background()

	scoped, err := svc.Concepts(ctx, Filter{Namespace: domainNS})
	if err != nil {
		t.Fatal(err)
	}
	if len(scoped.Items) != 1 || !strings.HasPrefix(scoped.Items[0].IRI, domainNS) {
		t.Errorf("scoped to domain = %+v", scoped.Items)
	}

	all, err := svc.Concepts(ctx, Filter{})
	if err != nil {
		t.Fatal(err)
	}
	if len(all.Items) != 2 {
		t.Errorf("aggregated = %+v", all.Items)
	}

	schemes, err := svc.Schemes(ctx, coreNS)
	if err != nil {
		t.Fatal(err)
	}
	if len(schemes) != 1 || !strings.HasPrefix(schemes[0].IRI, coreNS) {
		t.Errorf("schemes scoped to core = %+v", schemes)
	}
}

func TestTwoNamespacesSameLocalNameConceptsGetDistinctIds(t *testing.T) {
	svc := newService(twoNamespaceGraph())
	all, err := svc.Concepts(context.Background(), Filter{})
	if err != nil {
		t.Fatal(err)
	}
	if len(all.Items) != 2 {
		t.Fatalf("items = %+v", all.Items)
	}
	ids := map[string]string{} // id -> IRI
	for _, c := range all.Items {
		if other, dup := ids[c.ID]; dup {
			t.Fatalf("id %q collides: %q and %q", c.ID, other, c.IRI)
		}
		ids[c.ID] = c.IRI
		if !strings.HasSuffix(c.ID, idSeparator+"Alpha") {
			t.Errorf("qualified id must still end in the local name: %q", c.ID)
		}
	}
}

func TestNamespaceQualifiersDisambiguateCollidingLastSegments(t *testing.T) {
	bases := []string{"http://a.example/core", "http://b.example/core", "http://c.example/other"}
	q := namespaceQualifiers(bases)
	if q["http://a.example/core"] == q["http://b.example/core"] {
		t.Errorf("colliding segments must be disambiguated: %+v", q)
	}
	if q["http://c.example/other"] != "other" {
		t.Errorf("non-colliding segment should stay bare: %+v", q)
	}
	seen := map[string]bool{}
	for _, v := range q {
		if seen[v] {
			t.Fatalf("qualifiers not unique: %+v", q)
		}
		seen[v] = true
	}
}

func TestConceptByIdResolvesAcrossNamespacesWhetherScopedOrAggregated(t *testing.T) {
	svc := newService(twoNamespaceGraph())
	ctx := context.Background()

	all, err := svc.Concepts(ctx, Filter{})
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range all.Items {
		got, err := svc.Concept(ctx, want.ID)
		if err != nil || got.IRI != want.IRI {
			t.Errorf("Concept(%q) = %+v, %v; want IRI %q", want.ID, got, err, want.IRI)
		}
	}
}

func TestASingleVocabNamespaceRepositoryKeepsBareIds(t *testing.T) {
	svc := newService(graphFrom(loadFixture(t)))
	c, err := svc.Concept(context.Background(), "Nurse")
	if err != nil || c.ID != "Nurse" {
		t.Errorf("single-namespace id must stay bare: %+v, %v", c, err)
	}
}
