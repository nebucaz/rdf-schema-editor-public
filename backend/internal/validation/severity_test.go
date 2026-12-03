package validation

import (
	"context"
	"strings"

	"encoding/json"
	"github.com/nebucaz/rdf-schema-editor/backend/internal/config"
	"github.com/nebucaz/rdf-schema-editor/backend/internal/graphdb"
	"os"
	"testing"
)

func TestParseSeverity_Golden(t *testing.T) {
	raw, err := os.ReadFile("../../testdata/golden/severity.json")
	if err != nil {
		t.Fatal(err)
	}
	var golden struct {
		Vectors []struct {
			Name     string `json:"name"`
			Iri      string `json:"iri"`
			Severity string `json:"severity"`
			Known    bool   `json:"known"`
		} `json:"vectors"`
	}
	if err := json.Unmarshal(raw, &golden); err != nil {
		t.Fatal(err)
	}
	if len(golden.Vectors) == 0 {
		t.Fatal("no vectors")
	}
	for _, v := range golden.Vectors {
		sev, known := ParseSeverity(v.Iri)
		if sev != v.Severity || known != v.Known {
			t.Errorf("%s: got (%q, %v), want (%q, %v)", v.Name, sev, known, v.Severity, v.Known)
		}
	}
}

func TestFindingID_IgnoresSeverity(t *testing.T) {
	a := baseViolation()
	b := a
	b.Severity = SeverityWarning
	if FindingID(a) != FindingID(b) {
		t.Error("severity must not be part of the finding id")
	}
}

func TestViolation_SeverityJSONOmittedForViolation(t *testing.T) {
	raw, _ := json.Marshal(Violation{})
	if string(raw) == "" || contains(string(raw), "severity") {
		t.Errorf("default severity must be omitted: %s", raw)
	}
	raw, _ = json.Marshal(Violation{Severity: SeverityInfo})
	if !contains(string(raw), `"severity":"info"`) {
		t.Errorf("info severity missing: %s", raw)
	}
}

func contains(s, sub string) bool {
	for i := 0; i+len(sub) <= len(s); i++ {
		if s[i:i+len(sub)] == sub {
			return true
		}
	}
	return false
}

func TestCheck_CarriesConstraintSeverity(t *testing.T) {
	one := 1
	snap := ValidationSnapshot{
		SubClassOf: map[string][]string{},
		OwnConstraints: map[string][]PropertyConstraint{
			"http://ex/T": {
				{ShapeIri: "http://ex/s1", Path: "http://ex/p", MinCount: &one, Severity: SeverityWarning},
				{ShapeIri: "http://ex/s2", Path: "http://ex/q", MinCount: &one},
				{ShapeIri: "http://ex/s3", RuleId: "r3", Path: "http://ex/r", MinCount: &one, UnknownSeverity: "http://ex/Critical"},
			},
		},
		IndividualTypes:  map[string][]string{"http://ex/i": {"http://ex/T"}},
		IndividualValues: map[string][]AssertedValue{},
	}
	res := CheckSnapshotDetailed(snap)
	got := map[string]string{}
	for _, v := range res.Violations {
		got[v.ShapeIri] = v.Severity
	}
	if got["http://ex/s1"] != SeverityWarning || got["http://ex/s2"] != "" || got["http://ex/s3"] != "" {
		t.Errorf("severities: %v", got)
	}
	found := false
	for _, n := range res.NotChecked {
		if n.ShapeIri == "http://ex/s3" && n.Construct == "sh:severity" {
			found = true
		}
	}
	if !found {
		t.Errorf("unknown severity not reported in notChecked: %+v", res.NotChecked)
	}
}

func TestFetchOwnConstraints_ReadsSeverity(t *testing.T) {
	server, _ := newCapturingServer(t, func(query string) string {
		if strings.Contains(query, "rdf-syntax-ns#rest") {
			return `{"results":{"bindings":[]}}`
		}
		return `{"results":{"bindings":[
			{"class":{"type":"uri","value":"http://ns#App"},"shape":{"type":"uri","value":"http://ns#S"},"path":{"type":"uri","value":"http://ns#a"},
			 "severity":{"type":"uri","value":"http://www.w3.org/ns/shacl#Warning"}},
			{"class":{"type":"uri","value":"http://ns#App"},"shape":{"type":"uri","value":"http://ns#S"},"path":{"type":"uri","value":"http://ns#b"},
			 "severity":{"type":"uri","value":"http://ex/Critical"}},
			{"class":{"type":"uri","value":"http://ns#App"},"shape":{"type":"uri","value":"http://ns#S"},"path":{"type":"uri","value":"http://ns#c"}}
		]}}`
	})
	defer server.Close()
	own, err := fetchOwnConstraints(context.Background(), graphdb.NewClient(config.Config{GraphDBEndpointURL: server.URL}))
	if err != nil {
		t.Fatal(err)
	}
	cs := own["http://ns#App"]
	if cs[0].Severity != SeverityWarning || cs[1].Severity != "" || cs[1].UnknownSeverity != "http://ex/Critical" || cs[2].Severity != "" {
		t.Errorf("constraints = %+v", cs)
	}
}

func TestFetchSparqlConstraints_ReadsSeverity(t *testing.T) {
	server, _ := newCapturingServer(t, func(query string) string {
		return `{"results":{"bindings":[{"shape":{"type":"uri","value":"http://ns#S"},"class":{"type":"uri","value":"http://ns#App"},
			"sc":{"type":"bnode","value":"b0"},"select":{"type":"literal","value":"SELECT $this WHERE { $this ?p ?o }"},
			"severity":{"type":"uri","value":"http://www.w3.org/ns/shacl#Info"}}]}}`
	})
	defer server.Close()
	cs, _, err := fetchSparqlConstraints(context.Background(), graphdb.NewClient(config.Config{GraphDBEndpointURL: server.URL}))
	if err != nil || len(cs) != 1 || cs[0].Severity != SeverityInfo {
		t.Fatalf("constraints = %+v, err = %v", cs, err)
	}
	v := newSparqlViolation(cs[0], SparqlRow{This: "http://ex/i"}, "http://ns#App", "")
	if v.Severity != SeverityInfo {
		t.Errorf("violation severity = %q", v.Severity)
	}
}
