package validation

import (
	"context"
	"fmt"

	"github.com/nebucaz/rdf-schema-editor/backend/internal/graphdb"
)

// Property-pair constraints (ontologist STORY-510; Vogt §6.6): `sh:equals`, `sh:disjoint`, `sh:lessThan` and
// `sh:lessThanOrEquals` compare the values of the constrained path with those of one other predicate of the same
// focus node. Only plain predicate IRIs are supported as the other path; a path expression is listed as not checked.

// sameTerm is RDF term equality of two asserted values: kind, text, datatype and (case-insensitive) language.
func sameTerm(a, b AssertedValue) bool {
	if a.IsBlank || b.IsBlank {
		return a.IsBlank && b.IsBlank && a.Value == b.Value
	}
	if a.IsIRI || b.IsIRI {
		return a.IsIRI && b.IsIRI && a.Value == b.Value
	}
	return Term{Value: a.Value, Datatype: a.Datatype, Lang: a.Lang}.matches(b)
}

// otherValues is the asserted values of the focus node whose predicate is `predicate`.
func otherValues(values []AssertedValue, predicate string) []AssertedValue {
	var out []AssertedValue
	for _, v := range values {
		if v.Predicate == predicate {
			out = append(out, v)
		}
	}
	return out
}

func containsTerm(list []AssertedValue, v AssertedValue) bool {
	for _, o := range list {
		if sameTerm(o, v) {
			return true
		}
	}
	return false
}

// orderOf compares two values as literals (numbers or dates); ok is false when they cannot be ordered.
func orderOf(a, b AssertedValue) (int, bool) {
	if a.IsIRI || a.IsBlank || b.IsIRI || b.IsBlank {
		return 0, false
	}
	return compareLiterals(Bound{Value: a.Value, Datatype: a.Datatype}, Bound{Value: b.Value, Datatype: b.Datatype})
}

type pairCheck struct {
	kind   string
	words  string
	others []string
	// check returns the first offending value of the constrained path (or of the other path for sh:equals).
	check func(own, other []AssertedValue) (AssertedValue, bool)
}

func pairChecks(c PropertyConstraint) []pairCheck {
	var out []pairCheck
	if len(c.Equals) > 0 {
		out = append(out, pairCheck{"equals", "to have the same values as", c.Equals, func(own, other []AssertedValue) (AssertedValue, bool) {
			for _, v := range own {
				if !containsTerm(other, v) {
					return v, true
				}
			}
			for _, v := range other {
				if !containsTerm(own, v) {
					return v, true
				}
			}
			return AssertedValue{}, false
		}})
	}
	if len(c.Disjoint) > 0 {
		out = append(out, pairCheck{"disjoint", "to share no value with", c.Disjoint, func(own, other []AssertedValue) (AssertedValue, bool) {
			for _, v := range own {
				if containsTerm(other, v) {
					return v, true
				}
			}
			return AssertedValue{}, false
		}})
	}
	less := func(kind, words string, others []string, strict bool) pairCheck {
		return pairCheck{kind, words, others, func(own, other []AssertedValue) (AssertedValue, bool) {
			for _, v := range own {
				for _, w := range other {
					order, ok := orderOf(v, w)
					if !ok || order > 0 || (strict && order == 0) {
						return v, true
					}
				}
			}
			return AssertedValue{}, false
		}}
	}
	if len(c.LessThan) > 0 {
		out = append(out, less("lessThan", "to be less than every value of", c.LessThan, true))
	}
	if len(c.LessThanOrEquals) > 0 {
		out = append(out, less("lessThanOrEquals", "to be at most every value of", c.LessThanOrEquals, false))
	}
	return out
}

// addPairConstraints reads the pair constraints of every property shape onto the matching constraint in own. A
// pair whose value is not an IRI (a blank-node path expression) is recorded in PairUnsupported.
func addPairConstraints(ctx context.Context, gdb *graphdb.Client, own map[string][]PropertyConstraint) error {
	query := fmt.Sprintf(`
		SELECT ?class ?shape ?path ?kind ?other WHERE {
			GRAPH ?g {
				?shape a <%s> ; <%s> ?class ; <%s> ?ps .
				?ps <%s> ?path .
				{ ?ps <%s> ?other . BIND("equals" AS ?kind) }
				UNION
				{ ?ps <%s> ?other . BIND("disjoint" AS ?kind) }
				UNION
				{ ?ps <%s> ?other . BIND("lessThan" AS ?kind) }
				UNION
				{ ?ps <%s> ?other . BIND("lessThanOrEquals" AS ?kind) }
			}
		}`,
		shNodeShape, shTargetClass, shProperty, shPath, shEquals, shDisjoint, shLessThan, shLessThanOrEquals,
	)
	result, err := gdb.Select(ctx, query)
	if err != nil {
		return err
	}
	for _, b := range result.Results.Bindings {
		class, shape, path, kind, other := b["class"], b["shape"], b["path"], b["kind"], b["other"]
		if class.Value == "" || path.Value == "" || kind.Value == "" {
			continue
		}
		list := own[class.Value]
		for i := range list {
			if list[i].ShapeIri != shape.Value || list[i].Path != path.Value {
				continue
			}
			if other.Type != "uri" {
				list[i].PairUnsupported = appendUnique(list[i].PairUnsupported, "sh:"+kind.Value)
				continue
			}
			switch kind.Value {
			case "equals":
				list[i].Equals = appendUnique(list[i].Equals, other.Value)
			case "disjoint":
				list[i].Disjoint = appendUnique(list[i].Disjoint, other.Value)
			case "lessThan":
				list[i].LessThan = appendUnique(list[i].LessThan, other.Value)
			case "lessThanOrEquals":
				list[i].LessThanOrEquals = appendUnique(list[i].LessThanOrEquals, other.Value)
			}
		}
	}
	return nil
}
