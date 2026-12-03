package validation

import (
	"context"
	"fmt"
	"sort"
	"strings"

	"github.com/nebucaz/rdf-schema-editor/backend/internal/graphdb"
)

// Logical constraints (ontologist STORY-511; Vogt §6.7): `sh:not`, `sh:and` and `sh:xone` on a property shape, over
// simple inner shapes that carry only `sh:class`, `sh:datatype`, `sh:nodeKind` and `sh:in`. An inner shape with any
// other predicate (cardinality, nested logic, ...) makes the whole constraint not checked, with the predicate named.

// InnerShape is one simple shape inside a logical constraint. A value conforms when every field that is set holds.
type InnerShape struct {
	Class    string
	Datatype string
	NodeKind string
	In       []Term
}

func (s InnerShape) empty() bool {
	return s.Class == "" && s.Datatype == "" && s.NodeKind == "" && len(s.In) == 0
}

// LogicalConstraint is one `sh:not`, `sh:and` or `sh:xone` ("not", "and", "xone") with its inner shapes.
type LogicalConstraint struct {
	Kind   string
	Shapes []InnerShape
}

func (s InnerShape) conforms(v AssertedValue, snapshot ValidationSnapshot) bool {
	if s.Class != "" && !(v.IsIRI && matchesAnyTargetClass(v.Value, []string{s.Class}, snapshot)) {
		return false
	}
	if s.Datatype != "" {
		datatype := v.Datatype
		if v.Lang != "" {
			datatype = rdfLangString
		}
		if v.IsIRI || v.IsBlank || datatype != s.Datatype {
			return false
		}
	}
	if s.NodeKind != "" {
		kind, known := nodeKinds[strings.TrimPrefix(s.NodeKind, shNS)]
		if !known {
			return false
		}
		if !((v.IsIRI && kind.iri) || (v.IsBlank && kind.blank) || (!v.IsIRI && !v.IsBlank && kind.literal)) {
			return false
		}
	}
	if len(s.In) > 0 {
		listed := false
		for _, t := range s.In {
			if t.matches(v) {
				listed = true
				break
			}
		}
		if !listed {
			return false
		}
	}
	return true
}

// checkLogical returns the first value of matching that breaks the logical constraint.
func checkLogical(lc LogicalConstraint, matching []AssertedValue, snapshot ValidationSnapshot) (AssertedValue, bool) {
	for _, v := range matching {
		conforming := 0
		for _, s := range lc.Shapes {
			if s.conforms(v, snapshot) {
				conforming++
			}
		}
		var bad bool
		switch lc.Kind {
		case "not":
			bad = conforming > 0
		case "and":
			bad = conforming < len(lc.Shapes)
		case "xone":
			bad = conforming != 1
		}
		if bad {
			return v, true
		}
	}
	return AssertedValue{}, false
}

func logicalWords(kind string) string {
	switch kind {
	case "not":
		return "not to match any of the shapes"
	case "and":
		return "to match all of the shapes"
	}
	return "to match exactly one of the shapes"
}

// addLogicalConstraints reads `sh:not`, `sh:and` and `sh:xone` (lists unwound with `rdf:rest*/rdf:first`) with the
// triples of each inner shape, onto the matching constraint in own.
func addLogicalConstraints(ctx context.Context, gdb *graphdb.Client, own map[string][]PropertyConstraint) error {
	query := fmt.Sprintf(`
		SELECT ?class ?shape ?path ?kind ?inner ?p ?o WHERE {
			GRAPH ?g {
				?shape a <%s> ; <%s> ?class ; <%s> ?ps .
				?ps <%s> ?path .
				{ ?ps <%s> ?inner . BIND("not" AS ?kind) }
				UNION
				{ ?ps <%s>/<%s>*/<%s> ?inner . BIND("and" AS ?kind) }
				UNION
				{ ?ps <%s>/<%s>*/<%s> ?inner . BIND("xone" AS ?kind) }
				{ ?inner ?p ?o FILTER(?p != <%s>) }
				UNION
				{ ?inner <%s>/<%s>*/<%s> ?o . BIND(<%s> AS ?p) }
			}
		}`,
		shNodeShape, shTargetClass, shProperty, shPath,
		shNot,
		shAnd, rdfRest, rdfFirst,
		shXone, rdfRest, rdfFirst,
		shIn,
		shIn, rdfRest, rdfFirst, shIn,
	)
	result, err := gdb.Select(ctx, query)
	if err != nil {
		return err
	}

	type groupKey struct{ class, shape, path, kind string }
	type innerState struct {
		shape       InnerShape
		unsupported string
	}
	groups := map[groupKey]map[string]*innerState{}
	var groupOrder []groupKey
	for _, b := range result.Results.Bindings {
		class, shape, path, kind, inner, p, o := b["class"], b["shape"], b["path"], b["kind"], b["inner"], b["p"], b["o"]
		if class.Value == "" || path.Value == "" || kind.Value == "" || inner.Value == "" {
			continue
		}
		k := groupKey{class.Value, shape.Value, path.Value, kind.Value}
		if groups[k] == nil {
			groups[k] = map[string]*innerState{}
			groupOrder = append(groupOrder, k)
		}
		st := groups[k][inner.Value]
		if st == nil {
			st = &innerState{}
			groups[k][inner.Value] = st
		}
		if known := applyInnerTriple(&st.shape, p.Value, o); !known && st.unsupported == "" {
			st.unsupported = "the inner shape uses " + predicateName(p.Value) + ", which is not supported inside sh:" + kind.Value
		}
	}

	for _, k := range groupOrder {
		list := own[k.class]
		for i := range list {
			if list[i].ShapeIri != k.shape || list[i].Path != k.path {
				continue
			}
			ids := make([]string, 0, len(groups[k]))
			for id := range groups[k] {
				ids = append(ids, id)
			}
			sort.Strings(ids)
			lc := LogicalConstraint{Kind: k.kind}
			reason := ""
			for _, id := range ids {
				st := groups[k][id]
				if st.unsupported == "" && st.shape.empty() {
					st.unsupported = "the inner shape has no sh:class, sh:datatype, sh:nodeKind or sh:in"
				}
				if st.unsupported != "" {
					if reason == "" {
						reason = st.unsupported
					}
					continue
				}
				lc.Shapes = append(lc.Shapes, st.shape)
			}
			if reason != "" {
				list[i].LogicalUnsupported = append(list[i].LogicalUnsupported, NotChecked{ShapeIri: k.shape, Construct: "sh:" + k.kind, Reason: reason})
			} else {
				list[i].Logical = append(list[i].Logical, lc)
			}
		}
	}
	return nil
}

// applyInnerTriple reads one triple of a simple inner shape into shape; known is false for any other predicate.
func applyInnerTriple(shape *InnerShape, predicate string, o graphdb.Binding) (known bool) {
	switch predicate {
	case rdfType:
	case shClass:
		shape.Class = o.Value
	case shDatatype:
		shape.Datatype = o.Value
	case shNodeKind:
		shape.NodeKind = o.Value
	case shIn:
		shape.In = append(shape.In, termOf(o))
	default:
		return false
	}
	return true
}

// predicateName writes a predicate IRI as `sh:name` for the SHACL vocabulary, as is otherwise.
func predicateName(iri string) string {
	if strings.HasPrefix(iri, shNS) {
		return "sh:" + strings.TrimPrefix(iri, shNS)
	}
	return iri
}
