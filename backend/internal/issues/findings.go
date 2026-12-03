package issues

import (
	"sort"

	"github.com/nebucaz/rdf-schema-editor/backend/internal/validation"
)

// maxFindings bounds the findings kept on one issue; a validation run that reports more for one individual keeps
// the most severe ones first (see sortFindings) and drops the rest from the snapshot.
const maxFindings = 200

// FindingSnapshot is one finding of an issue's individual as of the latest run. The issue itself is one per
// individual (spec/issue-per-identity); its findings are listed, never issues of their own.
type FindingSnapshot struct {
	ID               string  `json:"id"` // the finding id (validation.FindingID)
	TypeIri          string  `json:"typeIri"`
	RuleId           string  `json:"ruleId"`
	ShapeIri         string  `json:"shapeIri"`
	Path             string  `json:"path"`
	Constraint       string  `json:"constraint"`
	Message          string  `json:"message"`
	QualityDimension string  `json:"qualityDimension"`
	Severity         string  `json:"severity,omitempty"`
	Value            *string `json:"value,omitempty"`
}

func snapshotOf(v validation.Violation) FindingSnapshot {
	return FindingSnapshot{
		ID: v.ID, TypeIri: v.TypeIri, RuleId: v.RuleId, ShapeIri: v.ShapeIri, Path: v.Path, Constraint: v.Constraint,
		Message: v.Message, QualityDimension: v.QualityDimension, Severity: v.Severity, Value: v.Value,
	}
}

// Violation turns a snapshot back into the finding it describes, for the report of the last run.
func (f FindingSnapshot) Violation(i Issue) validation.Violation {
	return validation.Violation{
		ID: f.ID, IndividualIri: i.IndividualIri, IndividualLabel: i.IndividualLabel, TypeIri: f.TypeIri, Path: f.Path,
		Constraint: f.Constraint, Message: f.Message, RuleId: f.RuleId, QualityDimension: f.QualityDimension,
		ShapeIri: f.ShapeIri, Value: f.Value, Severity: f.Severity,
	}
}

// severityRank orders severities for the issue's headline: violation first.
func severityRank(s string) int {
	switch s {
	case validation.SeverityWarning:
		return 1
	case validation.SeverityInfo:
		return 2
	}
	return 0
}

// sortFindings orders findings most severe first, then by rule, path, constraint and id, so the headline finding
// and the stored list do not depend on the order the engine produced them in.
func sortFindings(fs []FindingSnapshot) {
	sort.SliceStable(fs, func(a, b int) bool {
		x, y := fs[a], fs[b]
		if rx, ry := severityRank(x.Severity), severityRank(y.Severity); rx != ry {
			return rx < ry
		}
		if x.RuleId != y.RuleId {
			return x.RuleId < y.RuleId
		}
		if x.Path != y.Path {
			return x.Path < y.Path
		}
		if x.Constraint != y.Constraint {
			return x.Constraint < y.Constraint
		}
		return x.ID < y.ID
	})
}

func sameValue(a, b *string) bool {
	if a == nil || b == nil {
		return a == nil && b == nil
	}
	return *a == *b
}

func sameFindings(a, b []FindingSnapshot) bool {
	if len(a) != len(b) {
		return false
	}
	for n := range a {
		if a[n].ID != b[n].ID || a[n].TypeIri != b[n].TypeIri || a[n].RuleId != b[n].RuleId || a[n].ShapeIri != b[n].ShapeIri ||
			a[n].Message != b[n].Message || a[n].QualityDimension != b[n].QualityDimension || a[n].Severity != b[n].Severity ||
			a[n].Path != b[n].Path || a[n].Constraint != b[n].Constraint || !sameValue(a[n].Value, b[n].Value) {
			return false
		}
	}
	return true
}

// withFindings sets the issue's findings and the headline fields (rule, path, constraint, message, value, severity ...)
// from the first of them, and reports whether anything changed. The label is the individual's. Status, assignee,
// note, ticket and the update stamps are never touched.
func withFindings(i Issue, label string, fs []FindingSnapshot) (Issue, bool) {
	sortFindings(fs)
	if len(fs) > maxFindings {
		fs = fs[:maxFindings]
	}
	if sameFindings(i.Findings, fs) && i.IndividualLabel == label {
		return i, false
	}
	i.Findings, i.IndividualLabel = fs, label
	if len(fs) > 0 {
		h := fs[0]
		i.TypeIri, i.RuleId, i.ShapeIri, i.Path, i.Constraint = h.TypeIri, h.RuleId, h.ShapeIri, h.Path, h.Constraint
		i.Message, i.QualityDimension, i.Severity, i.Value = h.Message, h.QualityDimension, h.Severity, h.Value
	}
	return i, true
}

// FindingsOf is the issue's findings; an issue stored before issues were per individual has none and stands for
// the one finding its own fields describe.
func FindingsOf(i Issue) []FindingSnapshot {
	if len(i.Findings) > 0 {
		return i.Findings
	}
	if i.RuleId == "" && i.Constraint == "" && i.Path == "" {
		return nil
	}
	return []FindingSnapshot{{
		ID: i.ID, TypeIri: i.TypeIri, RuleId: i.RuleId, ShapeIri: i.ShapeIri, Path: i.Path, Constraint: i.Constraint,
		Message: i.Message, QualityDimension: i.QualityDimension, Severity: i.Severity, Value: i.Value,
	}}
}

// ruleIDs is the distinct, non-empty rule ids of the issue's findings (the issue list filters on them).
func ruleIDs(i Issue) []string {
	seen := map[string]bool{}
	var out []string
	for _, f := range FindingsOf(i) {
		if f.RuleId != "" && !seen[f.RuleId] {
			seen[f.RuleId] = true
			out = append(out, f.RuleId)
		}
	}
	return out
}
