package validation

import "testing"

// sh:name, sh:description and sh:order are hints for the editor (ontologist STORY-508): a shape carrying them is
// not listed as containing an unevaluated construct.
func TestShapeHintPredicatesAreNotReportedAsUnknown(t *testing.T) {
	for _, local := range []string{"name", "description", "order"} {
		if !isIgnoredPropertyKey(shNS + local) {
			t.Errorf("sh:%s must be an ignored property key", local)
		}
	}
	if isIgnoredPropertyKey(shNS + "closed") {
		t.Error("sh:closed is not evaluated and must still be reported")
	}
}
