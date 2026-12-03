package validation

// Severity values a finding carries (ontologist STORY-495, ADR in spec/ontologist/adr-severity.md). `sh:Violation`, the SHACL
// default, is the empty string and is omitted from JSON, so a repository without `sh:severity` reports exactly as before.
const (
	SeverityWarning = "warning"
	SeverityInfo    = "info"

	shSeverityIri = "http://www.w3.org/ns/shacl#severity"
)

// ParseSeverity maps a `sh:severity` value to the severity a finding carries. An absent value and `sh:Violation` give ("", true);
// an unrecognised value gives ("", false): the finding then stays a violation and the shape is reported in notChecked.
// testdata/golden/severity.json holds the vectors the TS side checks too.
func ParseSeverity(iri string) (severity string, known bool) {
	switch iri {
	case "", shNS + "Violation":
		return "", true
	case shNS + "Warning":
		return SeverityWarning, true
	case shNS + "Info":
		return SeverityInfo, true
	}
	return "", false
}

// unknownSeverityEntries lists, once per shape, the shapes whose `sh:severity` is not one of the three SHACL values.
func unknownSeverityEntries(snapshot ValidationSnapshot) []NotChecked {
	seen := map[string]bool{}
	var out []NotChecked
	add := func(shapeIri, ruleId, value string) {
		if value == "" || seen[shapeIri+"\x00"+value] {
			return
		}
		seen[shapeIri+"\x00"+value] = true
		out = append(out, NotChecked{ShapeIri: shapeIri, RuleId: ruleId, Construct: "sh:severity", Reason: "unknown severity " + value + "; findings are reported as violations"})
	}
	for _, list := range snapshot.OwnConstraints {
		for _, c := range list {
			add(c.ShapeIri, c.RuleId, c.UnknownSeverity)
		}
	}
	for _, c := range snapshot.SparqlConstraints {
		add(c.ShapeIri, c.RuleId, c.UnknownSeverity)
	}
	return out
}

// applySeverity stores a read `sh:severity` value: the normalised severity when known, else the raw value for notChecked.
func applySeverity(value string, severity, unknown *string) {
	if sev, known := ParseSeverity(value); known {
		*severity = sev
	} else {
		*unknown = value
	}
}
