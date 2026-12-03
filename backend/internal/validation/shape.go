package validation

// PropertyConstraint is one `sh:property` entry's resolved constraint (STORY-127): the constrained
// predicate `Path` (including `rdfs:label` for the shape-required-label case), optional cardinality,
// an optional `sh:datatype`, and `TargetClasses` — the `sh:class` union this path may point at,
// holding one entry for a plain `sh:class` and 2+ entries for an `sh:or` union of `sh:class`
// options (STORY-129 treats both shapes identically: "is the value's type-or-ancestor in this
// list").
//
// ShapeIri, RuleId, QualityDimension and Message keep the constraint's origin (spec/shacl-test): the
// NodeShape it came from, that shape's `arm-s:id` and `arm-s:qualityDimension`, and the property
// shape's `sh:message`. Constraints are merged per (class, shape, path), so two shapes on one path
// stay two constraints.
type PropertyConstraint struct {
	ShapeIri         string
	RuleId           string
	QualityDimension string
	Message          string
	Path             string
	MinCount         *int
	MaxCount         *int
	Datatype         string
	// Pattern, Flags and MinLength are `sh:pattern`, `sh:flags` and `sh:minLength`, applied to the
	// lexical form of each value (an IRI's string, a literal's text); a blank node always fails.
	Pattern   string
	Flags     string
	MinLength *int
	// MaxLength is `sh:maxLength`, measured like MinLength.
	MaxLength *int
	// MinInclusive, MaxInclusive, MinExclusive and MaxExclusive are the `sh:min/maxInclusive/Exclusive` bounds: typed
	// literals compared with the value (numbers and dates, see compareLiterals).
	MinInclusive, MaxInclusive, MinExclusive, MaxExclusive *Bound
	// UniqueLang is `sh:uniqueLang true`: no two values of the path may share a language tag. Untagged
	// values are not compared.
	UniqueLang bool
	// In is the `sh:in` list: every value must be one of these terms (member order is not kept).
	In []Term
	// LanguageIn is the `sh:languageIn` list of language ranges (`en`, `de-CH`, `*`); member order is not kept.
	LanguageIn []string
	// NodeKind is the IRI of `sh:nodeKind` (`sh:IRI`, `sh:Literal`, ...); "" when the shape has none.
	NodeKind string
	// Equals, Disjoint, LessThan and LessThanOrEquals are the property-pair constraints (`sh:equals`, ...): the other
	// predicates the values of Path are compared with. PairUnsupported names the pair constructs whose value is not a
	// plain predicate IRI (a path expression), which the engine reports as not checked.
	Equals, Disjoint, LessThan, LessThanOrEquals []string
	PairUnsupported                              []string
	// Logical are the `sh:not`/`sh:and`/`sh:xone` constraints over simple inner shapes; LogicalUnsupported the ones
	// the engine cannot evaluate (reported as not checked, RuleId filled in when checking).
	Logical            []LogicalConstraint
	LogicalUnsupported []NotChecked
	// Nested are the `sh:node` and `sh:qualifiedValueShape` constraints; NestedUnsupported the ones not evaluated.
	Nested            []NestedConstraint
	NestedUnsupported []NotChecked
	TargetClasses     []string
	// Severity is the finding severity from `sh:severity` on the property shape ("" = Violation); UnknownSeverity is a
	// `sh:severity` value that is none of the SHACL three, reported as not checked.
	Severity        string
	UnknownSeverity string
}

// EffectiveShape resolves classIri's own `sh:property` constraints (ownConstraints[classIri])
// merged with every ancestor class's own constraints, walking `rdfs:subClassOf` transitively via
// subClassOf (sub -> its direct superclasses).
//
// Shadowing is by `Path`, "nearest wins": classIri's own constraints for a given path always win
// over any ancestor's, and among ancestors the nearest class (fewest `rdfs:subClassOf` hops) to
// declare that path wins over a farther one. Shadowing is between classes only: every constraint
// of the winning class for that path survives, so sibling shapes on one path are never dropped — the same precedence rule
// `app/src/lib/services/canvas-model.ts`'s `mergeAncestorAttributes`/`mergeAncestorRelations` use
// on the TS side (there shadowing by attribute/relation *name*; here by shape `Path`), reimplemented
// independently per plan.md's ADR rather than shared.
//
// Diamond inheritance (a class reachable via two different ancestor paths) is handled by
// orderedAncestors' visited-set BFS: each ancestor is visited (and so contributes constraints) at
// most once, at its nearest distance from classIri.
//
// A class with no `rdfs:subClassOf` edges and no `sh:NodeShape` of its own resolves to an empty
// (nil) slice, not an error.
func EffectiveShape(classIri string, ownConstraints map[string][]PropertyConstraint, subClassOf map[string][]string) []PropertyConstraint {
	own := ownConstraints[classIri]
	seen := make(map[string]bool, len(own))
	for _, c := range own {
		seen[c.Path] = true
	}

	result := append([]PropertyConstraint(nil), own...)
	for _, ancestor := range orderedAncestors(classIri, subClassOf) {
		// Paths taken by nearer classes before this ancestor; its own siblings share a path freely.
		shadowed := make(map[string]bool, len(seen))
		for path := range seen {
			shadowed[path] = true
		}
		for _, c := range ownConstraints[ancestor] {
			if shadowed[c.Path] {
				continue
			}
			seen[c.Path] = true
			result = append(result, c)
		}
	}
	return result
}

// orderedAncestors returns classIri's transitive `rdfs:subClassOf` ancestors, nearest first, as a
// plain in-memory BFS over subClassOf (sub -> its direct superclasses) — the Go-side mirror of
// canvas-model.ts's own `orderedAncestors` helper, same visited-set diamond-inheritance guard.
func orderedAncestors(classIri string, subClassOf map[string][]string) []string {
	visited := make(map[string]bool)
	var order []string
	frontier := subClassOf[classIri]
	for len(frontier) > 0 {
		var next []string
		for _, parent := range frontier {
			if visited[parent] {
				continue
			}
			visited[parent] = true
			order = append(order, parent)
			next = append(next, subClassOf[parent]...)
		}
		frontier = next
	}
	return order
}

// isClassOrAncestor reports whether typeIri itself is targetClass, or targetClass is one of
// typeIri's transitive `rdfs:subClassOf` ancestors — the "value's type-or-ancestor" walk STORY-129's
// `sh:class`/`sh:or` check needs, over the same subClassOf graph EffectiveShape uses but in the
// opposite direction of intent (here: does this concrete type satisfy that shape target; there:
// what constraints does this class inherit).
func isClassOrAncestor(typeIri, targetClass string, subClassOf map[string][]string) bool {
	if typeIri == targetClass {
		return true
	}
	for _, ancestor := range orderedAncestors(typeIri, subClassOf) {
		if ancestor == targetClass {
			return true
		}
	}
	return false
}
