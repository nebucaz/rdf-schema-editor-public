package validation

import (
	"context"
	"errors"
	"fmt"
	"strconv"

	"github.com/nebucaz/rdf-schema-editor/backend/internal/graphdb"
)

// Nested shapes (ontologist STORY-512; Vogt §6.8): `sh:node` (every value conforms to a shape) and
// `sh:qualifiedValueShape` with `sh:qualifiedMinCount`/`sh:qualifiedMaxCount` (a counted subset of the values
// conforms). The shape is either a simple inline shape (class, datatype, node kind, in) or the IRI of a NodeShape
// whose `sh:property` constraints are loaded (it needs an `sh:targetClass`, as every shape this engine reads does).
// A cycle, a depth beyond nestedMaxDepth, an evaluation beyond nestedMaxSteps, a loading row cap and a timeout are
// reported as not checked; the value then counts as conforming, so a guard never invents a finding.

const (
	nestedMaxDepth = 4
	nestedMaxSteps = 100000
)

// ShapeRef points at the shape of a nested constraint: an inline simple shape, or a NodeShape by IRI.
type ShapeRef struct {
	Inner    *InnerShape
	ShapeIri string
}

// NestedConstraint is one `sh:node` (Kind "node") or `sh:qualifiedValueShape` (Kind "qualified") with its counts.
type NestedConstraint struct {
	Kind         string
	Ref          ShapeRef
	QualifiedMin *int
	QualifiedMax *int
}

type nestedState struct {
	byShape    map[string][]PropertyConstraint // nil until built
	inProgress map[string]bool
	depth      int
	steps      int
}

func newNestedState() nestedState { return nestedState{inProgress: map[string]bool{}} }

// shapeConstraints returns the property constraints of the NodeShape iri, gathered from every class's own list.
func (r *checkRun) shapeConstraints(iri string, snapshot ValidationSnapshot) []PropertyConstraint {
	if r.nested.byShape == nil {
		r.nested.byShape = map[string][]PropertyConstraint{}
		for _, list := range snapshot.OwnConstraints {
			for _, c := range list {
				r.nested.byShape[c.ShapeIri] = append(r.nested.byShape[c.ShapeIri], c)
			}
		}
	}
	return r.nested.byShape[iri]
}

// conforms reports whether value v conforms to ref. evaluated is false when a guard stopped the evaluation (the
// caller then treats the value as conforming).
func (r *checkRun) conforms(owner PropertyConstraint, construct string, ref ShapeRef, v AssertedValue, snapshot ValidationSnapshot) (conforms, evaluated bool) {
	r.nested.steps++
	if r.nested.steps > nestedMaxSteps {
		r.skip(owner, construct, fmt.Sprintf("more than %d nested evaluations; the rest is not checked", nestedMaxSteps))
		return true, false
	}
	if ref.Inner != nil {
		return ref.Inner.conforms(v, snapshot), true
	}
	constraints := r.shapeConstraints(ref.ShapeIri, snapshot)
	if len(constraints) == 0 {
		r.skip(owner, construct, "the shape "+ref.ShapeIri+" has no constraints the engine can load (it needs an sh:targetClass)")
		return true, false
	}
	if !v.IsIRI {
		return false, true
	}
	key := ref.ShapeIri + "\x00" + v.Value
	if r.nested.inProgress[key] {
		r.skip(owner, construct, "recursive shape reference to "+ref.ShapeIri+"; the repeated node is assumed to conform")
		return true, false
	}
	if r.nested.depth >= nestedMaxDepth {
		r.skip(owner, construct, fmt.Sprintf("nesting deeper than %d levels; the rest is not checked", nestedMaxDepth))
		return true, false
	}
	r.nested.inProgress[key] = true
	r.nested.depth++
	defer func() {
		delete(r.nested.inProgress, key)
		r.nested.depth--
	}()
	values := snapshot.IndividualValues[v.Value]
	label := individualLabel(v.Value, values)
	for _, c := range constraints {
		if len(checkConstraint(r, v.Value, label, "", c, values, snapshot)) > 0 {
			return false, true
		}
	}
	return true, true
}

// checkNested runs the sh:node and sh:qualifiedValueShape constraints of c against the values of its path.
func checkNested(run *checkRun, c PropertyConstraint, matching []AssertedValue, snapshot ValidationSnapshot, newViolation func(kind, generated string, value *string) Violation) []Violation {
	var out []Violation
	for _, n := range c.Nested {
		construct := "sh:node"
		if n.Kind == "qualified" {
			construct = "sh:qualifiedValueShape"
		}
		count := 0
		reported := false
		for _, v := range matching {
			ok, _ := run.conforms(c, construct, n.Ref, v, snapshot)
			if ok {
				count++
				continue
			}
			if n.Kind == "node" && !reported {
				reported = true
				shown := v.Value
				out = append(out, newViolation("node", fmt.Sprintf("expected every value of %s to match the shape %s, found %s", c.Path, refName(n.Ref), shown), &shown))
			}
		}
		if n.Kind != "qualified" {
			continue
		}
		if n.QualifiedMin != nil && count < *n.QualifiedMin {
			out = append(out, newViolation("qualifiedMinCount", fmt.Sprintf("expected at least %d value(s) of %s to match the shape %s, found %d", *n.QualifiedMin, c.Path, refName(n.Ref), count), nil))
		}
		if n.QualifiedMax != nil && count > *n.QualifiedMax {
			out = append(out, newViolation("qualifiedMaxCount", fmt.Sprintf("expected at most %d value(s) of %s to match the shape %s, found %d", *n.QualifiedMax, c.Path, refName(n.Ref), count), nil))
		}
	}
	return out
}

func refName(ref ShapeRef) string {
	if ref.ShapeIri != "" {
		return ref.ShapeIri
	}
	return "(inline)"
}

// addNestedConstraints reads `sh:node` and `sh:qualifiedValueShape` (with the counts) onto the matching constraint in
// own. The query is capped at DefaultSparqlLimits.MaxRows rows and its timeout; reaching either gives a not-checked
// entry instead of an error, so the rest of the report is unaffected.
func addNestedConstraints(ctx context.Context, gdb *graphdb.Client, own map[string][]PropertyConstraint) ([]NotChecked, error) {
	limits := DefaultSparqlLimits
	query := fmt.Sprintf(`
		SELECT ?class ?shape ?path ?kind ?ref ?p ?o ?qmin ?qmax ?disjoint WHERE {
			GRAPH ?g {
				?shape a <%s> ; <%s> ?class ; <%s> ?ps .
				?ps <%s> ?path .
				{ ?ps <%s> ?ref . BIND("node" AS ?kind) }
				UNION
				{ ?ps <%s> ?ref . BIND("qualified" AS ?kind)
				  OPTIONAL { ?ps <%s> ?qmin } OPTIONAL { ?ps <%s> ?qmax } OPTIONAL { ?ps <%s> ?disjoint } }
				OPTIONAL {
					{ ?ref ?p ?o FILTER(?p != <%s>) }
					UNION
					{ ?ref <%s>/<%s>*/<%s> ?o . BIND(<%s> AS ?p) }
				}
			}
		} LIMIT %d`,
		shNodeShape, shTargetClass, shProperty, shPath,
		shNode, shQualifiedValueShape, shQualifiedMinCount, shQualifiedMaxCount, shQualifiedValueShapesDisjoint,
		shIn, shIn, rdfRest, rdfFirst, shIn,
		limits.MaxRows+1,
	)
	queryCtx, cancel := context.WithTimeout(ctx, limits.Timeout)
	defer cancel()
	result, err := gdb.Select(queryCtx, query)
	if err != nil {
		if errors.Is(err, context.DeadlineExceeded) {
			return []NotChecked{{Construct: "sh:node / sh:qualifiedValueShape", Reason: fmt.Sprintf("reading them timed out after %s", limits.Timeout)}}, nil
		}
		return nil, fmt.Errorf("fetch nested shapes: %w", err)
	}
	var notChecked []NotChecked
	bindings := result.Results.Bindings
	if len(bindings) > limits.MaxRows {
		bindings = bindings[:limits.MaxRows]
		notChecked = append(notChecked, NotChecked{Construct: "sh:node / sh:qualifiedValueShape", Reason: fmt.Sprintf("more than %d rows (row cap); some nested constraints are not checked", limits.MaxRows)})
	}

	type groupKey struct{ class, shape, path, kind, ref string }
	type state struct {
		inner       InnerShape
		triples     int
		isIRI       bool
		unsupported string
		min, max    *int
		disjoint    bool
	}
	groups := map[groupKey]*state{}
	var order []groupKey
	for _, b := range bindings {
		class, shape, path, kind, ref := b["class"], b["shape"], b["path"], b["kind"], b["ref"]
		if class.Value == "" || path.Value == "" || kind.Value == "" || ref.Value == "" {
			continue
		}
		k := groupKey{class.Value, shape.Value, path.Value, kind.Value, ref.Value}
		st := groups[k]
		if st == nil {
			st = &state{isIRI: ref.Type == "uri"}
			groups[k] = st
			order = append(order, k)
		}
		if q, ok := b["qmin"]; ok {
			n, _ := strconv.Atoi(q.Value)
			st.min = &n
		}
		if q, ok := b["qmax"]; ok {
			n, _ := strconv.Atoi(q.Value)
			st.max = &n
		}
		if d, ok := b["disjoint"]; ok && d.Value == "true" {
			st.disjoint = true
		}
		p, hasP := b["p"]
		if !hasP {
			continue
		}
		st.triples++
		if !applyInnerTriple(&st.inner, p.Value, b["o"]) && st.unsupported == "" {
			st.unsupported = "the shape uses " + predicateName(p.Value) + ", which is not supported inline"
		}
	}

	for _, k := range order {
		st := groups[k]
		construct := "sh:node"
		if k.kind == "qualified" {
			construct = "sh:qualifiedValueShape"
		}
		var reason string
		var ref ShapeRef
		switch {
		case st.disjoint:
			reason = "sh:qualifiedValueShapesDisjoint is not supported"
			construct = "sh:qualifiedValueShapesDisjoint"
		case st.isIRI:
			// a named shape: its own sh:property constraints are used, looked up when checking
			ref = ShapeRef{ShapeIri: k.ref}
		case st.unsupported != "":
			reason = st.unsupported
		case st.inner.empty():
			reason = "the inline shape has no sh:class, sh:datatype, sh:nodeKind or sh:in"
		default:
			inner := st.inner
			ref = ShapeRef{Inner: &inner}
		}
		list := own[k.class]
		for i := range list {
			if list[i].ShapeIri != k.shape || list[i].Path != k.path {
				continue
			}
			if reason != "" {
				list[i].NestedUnsupported = append(list[i].NestedUnsupported, NotChecked{ShapeIri: k.shape, Construct: construct, Reason: reason})
				continue
			}
			list[i].Nested = append(list[i].Nested, NestedConstraint{Kind: k.kind, Ref: ref, QualifiedMin: st.min, QualifiedMax: st.max})
		}
	}
	return notChecked, nil
}
