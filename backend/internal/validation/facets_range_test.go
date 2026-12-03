package validation

import (
	"encoding/json"
	"os"
	"testing"
)

const (
	xsdInteger  = "http://www.w3.org/2001/XMLSchema#integer"
	xsdDecimal  = "http://www.w3.org/2001/XMLSchema#decimal"
	xsdDate     = "http://www.w3.org/2001/XMLSchema#date"
	xsdDateTime = "http://www.w3.org/2001/XMLSchema#dateTime"
)

func typed(value, datatype string) AssertedValue {
	return AssertedValue{Predicate: "p", Value: value, Datatype: datatype}
}

func bound(value, datatype string) *Bound { return &Bound{Value: value, Datatype: datatype} }

func rangeSnapshot(c PropertyConstraint, values ...AssertedValue) ValidationSnapshot {
	return lengthSnapshot(c, values...)
}

func TestCheckSnapshot_RangeBoundariesInclusiveAndExclusive(t *testing.T) {
	cases := []struct {
		name      string
		c         PropertyConstraint
		value     string
		violation string
	}{
		{"minInclusive accepts the bound", PropertyConstraint{MinInclusive: bound("5", xsdInteger)}, "5", ""},
		{"minInclusive refuses below", PropertyConstraint{MinInclusive: bound("5", xsdInteger)}, "4", "minInclusive"},
		{"maxInclusive accepts the bound", PropertyConstraint{MaxInclusive: bound("5", xsdInteger)}, "5", ""},
		{"maxInclusive refuses above", PropertyConstraint{MaxInclusive: bound("5", xsdInteger)}, "6", "maxInclusive"},
		{"minExclusive refuses the bound", PropertyConstraint{MinExclusive: bound("5", xsdInteger)}, "5", "minExclusive"},
		{"minExclusive accepts above", PropertyConstraint{MinExclusive: bound("5", xsdInteger)}, "6", ""},
		{"maxExclusive refuses the bound", PropertyConstraint{MaxExclusive: bound("5", xsdInteger)}, "5", "maxExclusive"},
		{"maxExclusive accepts below", PropertyConstraint{MaxExclusive: bound("5", xsdInteger)}, "4", ""},
	}
	for _, c := range cases {
		got := CheckSnapshot(rangeSnapshot(c.c, typed(c.value, xsdInteger)))
		if c.violation == "" && len(got) != 0 {
			t.Errorf("%s: got %+v, want none", c.name, got)
		}
		if c.violation != "" && countByConstraint(got, c.violation) != 1 {
			t.Errorf("%s: got %+v, want one %s", c.name, got, c.violation)
		}
	}
}

func TestCheckSnapshot_RangeComparesTypedNotLexically(t *testing.T) {
	// "10" < "9" as text, but 10 > 9 as numbers; 3 and 3.0 are the same number.
	if got := CheckSnapshot(rangeSnapshot(PropertyConstraint{MinInclusive: bound("9", xsdInteger)}, typed("10", xsdInteger))); len(got) != 0 {
		t.Errorf("10 >= 9: %+v", got)
	}
	if got := CheckSnapshot(rangeSnapshot(PropertyConstraint{MaxInclusive: bound("3", xsdInteger)}, typed("3.0", xsdDecimal))); len(got) != 0 {
		t.Errorf("3.0 <= 3: %+v", got)
	}
	if got := CheckSnapshot(rangeSnapshot(PropertyConstraint{MinInclusive: bound("2026-01-31", xsdDate)}, typed("2026-02-01", xsdDate))); len(got) != 0 {
		t.Errorf("date after: %+v", got)
	}
	if got := CheckSnapshot(rangeSnapshot(PropertyConstraint{MaxInclusive: bound("2026-01-31T10:00:00Z", xsdDateTime)}, typed("2026-01-31T12:00:00+02:00", xsdDateTime))); len(got) != 0 {
		t.Errorf("same instant in another zone: %+v", got)
	}
}

func TestCheckSnapshot_RangeReportsNonComparableValuesWithoutCrashing(t *testing.T) {
	c := PropertyConstraint{MinInclusive: bound("5", xsdInteger)}
	for _, v := range []AssertedValue{
		typed("abc", xsdString),                             // wrong datatype
		typed("abc", xsdInteger),                            // ill-formed number
		typed("2026-01-31", xsdDate),                        // another family
		{Predicate: "p", IsIRI: true, Value: "http://ns#a"}, // not a literal
		{Predicate: "p", IsBlank: true, Value: "b0"},        // not a literal
	} {
		got := CheckSnapshot(rangeSnapshot(c, v))
		if countByConstraint(got, "minInclusive") != 1 {
			t.Errorf("%+v: got %+v, want one violation", v, got)
		}
	}
}

func TestCheckSnapshot_RangeBoundTheEngineCannotReadIsNotChecked(t *testing.T) {
	result := CheckSnapshotDetailed(rangeSnapshot(PropertyConstraint{MinInclusive: bound("soon", xsdDate)}, typed("2026-01-31", xsdDate)))
	if len(result.Violations) != 0 {
		t.Errorf("violations = %+v", result.Violations)
	}
	if len(result.NotChecked) != 1 || result.NotChecked[0].Construct != "sh:minInclusive" {
		t.Errorf("NotChecked = %+v", result.NotChecked)
	}
	result = CheckSnapshotDetailed(rangeSnapshot(PropertyConstraint{MaxExclusive: bound("x", xsdString)}, typed("x", xsdString)))
	if len(result.NotChecked) != 1 || result.NotChecked[0].Construct != "sh:maxExclusive" {
		t.Errorf("a string bound is not comparable here: %+v", result.NotChecked)
	}
}

func TestIgnoredPropertyKeys_RangeKeysAreEvaluated(t *testing.T) {
	for _, k := range []string{shMinInclusive, shMaxInclusive, shMinExclusive, shMaxExclusive} {
		if !isIgnoredPropertyKey(k) {
			t.Errorf("%s is checked now", k)
		}
	}
}

// Shared with the TypeScript suite (facet-golden.spec.ts): both sides order the same typed literals the same way.
func TestCompareLiterals_Golden(t *testing.T) {
	raw, err := os.ReadFile("../../testdata/golden/facets.json")
	if err != nil {
		t.Fatal(err)
	}
	var golden struct {
		Compare []struct {
			Name string `json:"name"`
			A    Bound  `json:"a"`
			B    Bound  `json:"b"`
			// Order is -1, 0 or 1; null when the two cannot be compared.
			Order *int `json:"order"`
		} `json:"compare"`
	}
	if err := json.Unmarshal(raw, &golden); err != nil {
		t.Fatal(err)
	}
	if len(golden.Compare) < 10 {
		t.Fatal("too few vectors")
	}
	for _, v := range golden.Compare {
		order, ok := compareLiterals(v.A, v.B)
		switch {
		case v.Order == nil && ok:
			t.Errorf("%s: compared (%d), want not comparable", v.Name, order)
		case v.Order != nil && (!ok || order != *v.Order):
			t.Errorf("%s: got (%d, %v), want %d", v.Name, order, ok, *v.Order)
		}
	}
}
