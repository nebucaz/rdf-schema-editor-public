package validation

import (
	"context"
	"os"
	"regexp"
	"strings"
	"testing"
)

// The constraint support matrix in the in-app guide (app/src/lib/content/docs/shacl-basics.md) must agree with the
// engine (ontologist STORY-513): a construct the matrix calls checked is one the engine evaluates, and one it calls
// "Not checked" is reported in the not-checked list with the engine's reason, never silently ignored.
func TestSupportMatrixAgreesWithTheEngine(t *testing.T) {
	raw, err := os.ReadFile("../../../app/src/lib/content/docs/shacl-basics.md")
	if err != nil {
		t.Fatal(err)
	}
	row := regexp.MustCompile("^\\| `sh:([A-Za-z]+)` \\|.*\\| ([^|]+) \\|$")
	// sh:sparql sits on the node shape and is read by its own query, not as a property-shape key.
	nodeShapeKeys := map[string]bool{"sparql": true}

	var checked, notChecked []string
	for _, line := range strings.Split(string(raw), "\n") {
		m := row.FindStringSubmatch(strings.TrimSpace(line))
		if m == nil {
			continue
		}
		engine := strings.TrimSpace(m[2])
		switch {
		case strings.HasPrefix(engine, "Yes"):
			checked = append(checked, m[1])
		case strings.HasPrefix(engine, "Not checked"):
			notChecked = append(notChecked, m[1])
		default:
			t.Errorf("sh:%s: the engine column must start with Yes or Not checked, got %q", m[1], engine)
		}
	}
	if len(checked) < 25 || len(notChecked) < 1 {
		t.Fatalf("matrix not parsed: %d checked, %d not checked", len(checked), len(notChecked))
	}

	for _, name := range checked {
		if nodeShapeKeys[name] {
			continue
		}
		if !isIgnoredPropertyKey(shNS + name) {
			t.Errorf("sh:%s is listed as checked but the engine does not evaluate it", name)
		}
	}

	for _, name := range notChecked {
		if isIgnoredPropertyKey(shNS + name) {
			t.Errorf("sh:%s is listed as Not checked but the engine ignores it silently", name)
		}
	}

	var bindings []string
	for _, name := range notChecked {
		bindings = append(bindings, `{"shape":{"type":"uri","value":"http://ns#S"},"key":{"type":"uri","value":"`+shNS+name+`"}}`)
	}
	server, _ := newCapturingServer(t, func(string) string { return `{"results":{"bindings":[` + strings.Join(bindings, ",") + `]}}` })
	defer server.Close()
	got, err := fetchIgnoredPropertyKeys(context.Background(), testClient(server.URL))
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != len(notChecked) {
		t.Fatalf("every Not checked construct must be reported once, got %+v", got)
	}
	for i, n := range got {
		if n.Construct != "sh:"+notChecked[i] || n.Reason == "" {
			t.Errorf("not-checked entry %d = %+v", i, n)
		}
	}
}
