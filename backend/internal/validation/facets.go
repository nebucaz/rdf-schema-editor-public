package validation

import (
	"context"
	"fmt"
	"math/big"
	"regexp"
	"strings"
	"time"

	"github.com/nebucaz/rdf-schema-editor/backend/internal/graphdb"
)

// Term is one RDF term of a `sh:in` list: an IRI, or a literal with its datatype and language tag. Two terms are
// equal when all four fields are equal (SHACL compares terms, not lexical forms: the string "7" is not the integer 7).
type Term struct {
	IsIRI    bool
	Value    string
	Datatype string
	Lang     string
}

// matches reports whether the asserted value is this term.
func (t Term) matches(v AssertedValue) bool {
	if v.IsBlank {
		return false
	}
	if t.IsIRI || v.IsIRI {
		return t.IsIRI && v.IsIRI && t.Value == v.Value
	}
	if t.Value != v.Value || !strings.EqualFold(t.Lang, v.Lang) {
		return false
	}
	// A language-tagged literal's datatype is rdf:langString whatever the store reports, so only plain/typed literals compare it.
	return t.Lang != "" || t.Datatype == v.Datatype
}

// checkIn flags the first value of the path that is not in the `sh:in` list.
func checkIn(c PropertyConstraint, matching []AssertedValue) (AssertedValue, bool) {
	if len(c.In) == 0 {
		return AssertedValue{}, false
	}
	for _, v := range matching {
		listed := false
		for _, t := range c.In {
			if t.matches(v) {
				listed = true
				break
			}
		}
		if !listed {
			return v, true
		}
	}
	return AssertedValue{}, false
}

// addListConstraints reads the RDF-list constraints (`sh:in`) of every property shape and attaches them to the
// matching constraint in own. A list is unwound by GraphDB's `rdf:rest*/rdf:first` path, one row per member, so
// member order is not kept; none of these checks depends on it.
func addListConstraints(ctx context.Context, gdb *graphdb.Client, own map[string][]PropertyConstraint) error {
	query := fmt.Sprintf(`
		SELECT ?class ?shape ?path ?kind ?value WHERE {
			GRAPH ?g {
				?shape a <%s> ; <%s> ?class ; <%s> ?ps .
				?ps <%s> ?path .
				{ ?ps <%s>/<%s>*/<%s> ?value . BIND("in" AS ?kind) }
				UNION
				{ ?ps <%s>/<%s>*/<%s> ?value . BIND("languageIn" AS ?kind) }
			}
		}`,
		shNodeShape, shTargetClass, shProperty, shPath,
		shIn, rdfRest, rdfFirst,
		shLanguageIn, rdfRest, rdfFirst,
	)
	result, err := gdb.Select(ctx, query)
	if err != nil {
		return err
	}
	for _, b := range result.Results.Bindings {
		class, shape, path, kind, value := b["class"], b["shape"], b["path"], b["kind"], b["value"]
		if class.Value == "" || path.Value == "" || kind.Value == "" || value.Value == "" && value.Type == "" {
			continue
		}
		list := own[class.Value]
		for i := range list {
			if list[i].ShapeIri != shape.Value || list[i].Path != path.Value {
				continue
			}
			switch kind.Value {
			case "in":
				list[i].In = append(list[i].In, termOf(value))
			case "languageIn":
				list[i].LanguageIn = appendUnique(list[i].LanguageIn, value.Value)
			}
		}
	}
	return nil
}

func termOf(b graphdb.Binding) Term {
	if b.Type == "uri" {
		return Term{IsIRI: true, Value: b.Value}
	}
	t := Term{Value: b.Value, Datatype: b.Datatype, Lang: b.Lang}
	if t.Datatype == "" {
		t.Datatype = xsdString
		if t.Lang != "" {
			t.Datatype = rdfLangString
		}
	}
	return t
}

// nodeKinds maps the local name of a `sh:nodeKind` value to the kinds of node it allows.
var nodeKinds = map[string]struct{ iri, blank, literal bool }{
	"IRI":                {iri: true},
	"BlankNode":          {blank: true},
	"Literal":            {literal: true},
	"BlankNodeOrIRI":     {iri: true, blank: true},
	"BlankNodeOrLiteral": {blank: true, literal: true},
	"IRIOrLiteral":       {iri: true, literal: true},
}

// nodeKindOf names the kind of an asserted value for a message.
func nodeKindOf(v AssertedValue) string {
	switch {
	case v.IsIRI:
		return "an IRI"
	case v.IsBlank:
		return "a blank node"
	}
	return "a literal"
}

func nodeKindWords(kindIri string) string {
	return "sh:" + strings.TrimPrefix(kindIri, shNS)
}

// checkNodeKind returns the first value that is not of the allowed node kind; known is false for a kind the engine
// does not recognise (reported as not checked, never as a violation).
func checkNodeKind(kindIri string, matching []AssertedValue) (v AssertedValue, bad bool, known bool) {
	if !strings.HasPrefix(kindIri, shNS) {
		return AssertedValue{}, false, false
	}
	allowed, ok := nodeKinds[strings.TrimPrefix(kindIri, shNS)]
	if !ok {
		return AssertedValue{}, false, false
	}
	for _, v := range matching {
		fits := (v.IsIRI && allowed.iri) || (v.IsBlank && allowed.blank) || (!v.IsIRI && !v.IsBlank && allowed.literal)
		if !fits {
			return v, true, true
		}
	}
	return AssertedValue{}, false, true
}

// Bound is a typed literal used as a `sh:minInclusive`-style bound or compared with a value.
type Bound struct {
	Value    string
	Datatype string
}

// literalDatatype is the datatype of a literal binding, xsd:string for a plain one.
func literalDatatype(b graphdb.Binding) string {
	if b.Datatype == "" {
		return xsdString
	}
	return b.Datatype
}

const xsdNS = "http://www.w3.org/2001/XMLSchema#"

var numericTypes = map[string]bool{
	"integer": true, "decimal": true, "double": true, "float": true, "int": true, "long": true, "short": true, "byte": true,
	"nonNegativeInteger": true, "positiveInteger": true, "negativeInteger": true, "nonPositiveInteger": true,
	"unsignedInt": true, "unsignedLong": true, "unsignedShort": true, "unsignedByte": true,
}

// literalKey puts a literal on a comparable scale: a number as *big.Rat, a date or dateTime as time.Time (family says
// which, so a date never compares with a dateTime or a number). ok is false for anything else or an ill-formed literal.
func literalKey(b Bound) (family string, number *big.Rat, instant time.Time, ok bool) {
	if !strings.HasPrefix(b.Datatype, xsdNS) {
		return "", nil, time.Time{}, false
	}
	local := strings.TrimPrefix(b.Datatype, xsdNS)
	switch {
	case numericTypes[local]:
		lex := strings.TrimSpace(b.Value)
		if lex == "" || strings.ContainsAny(lex, "xXpP_ ") || strings.EqualFold(strings.TrimLeft(lex, "+-"), "inf") || strings.EqualFold(lex, "nan") {
			return "", nil, time.Time{}, false
		}
		r, parsed := new(big.Rat).SetString(lex)
		if !parsed {
			return "", nil, time.Time{}, false
		}
		return "number", r, time.Time{}, true
	case local == "date":
		for _, layout := range []string{"2006-01-02", "2006-01-02Z07:00"} {
			if t, err := time.Parse(layout, b.Value); err == nil {
				return "date", nil, t, true
			}
		}
	case local == "dateTime":
		for _, layout := range []string{"2006-01-02T15:04:05Z07:00", "2006-01-02T15:04:05"} {
			if t, err := time.Parse(layout, b.Value); err == nil {
				return "dateTime", nil, t, true
			}
		}
	}
	return "", nil, time.Time{}, false
}

// compareLiterals orders two typed literals: -1, 0 or 1. ok is false when they cannot be compared (different families,
// an ill-formed literal, or a type other than numbers, dates and dateTimes). The TypeScript side agrees through
// testdata/golden/facets.json.
func compareLiterals(a, b Bound) (order int, ok bool) {
	fa, na, ta, okA := literalKey(a)
	fb, nb, tb, okB := literalKey(b)
	if !okA || !okB || fa != fb {
		return 0, false
	}
	if fa == "number" {
		return na.Cmp(nb), true
	}
	switch {
	case ta.Before(tb):
		return -1, true
	case ta.After(tb):
		return 1, true
	}
	return 0, true
}

type rangeCheck struct {
	kind  string
	words string
	bound *Bound
	// holds reports whether a value whose order against the bound is `order` satisfies the constraint.
	holds func(order int) bool
}

// rangeChecks lists the range bounds a constraint carries.
func rangeChecks(c PropertyConstraint) []rangeCheck {
	var out []rangeCheck
	if c.MinInclusive != nil {
		out = append(out, rangeCheck{"minInclusive", "at least", c.MinInclusive, func(o int) bool { return o >= 0 }})
	}
	if c.MaxInclusive != nil {
		out = append(out, rangeCheck{"maxInclusive", "at most", c.MaxInclusive, func(o int) bool { return o <= 0 }})
	}
	if c.MinExclusive != nil {
		out = append(out, rangeCheck{"minExclusive", "above", c.MinExclusive, func(o int) bool { return o > 0 }})
	}
	if c.MaxExclusive != nil {
		out = append(out, rangeCheck{"maxExclusive", "below", c.MaxExclusive, func(o int) bool { return o < 0 }})
	}
	return out
}

var languageRangePattern = regexp.MustCompile(`^(\*|[A-Za-z]{2,8}(-[A-Za-z0-9]{1,8})*)$`)

// validLanguageRange reports whether s is a language tag or the wildcard range `*` (the shape of BCP 47 the form
// accepts; the TypeScript side agrees through testdata/golden/facets.json).
func validLanguageRange(s string) bool { return languageRangePattern.MatchString(s) }

// languageMatches is RFC 4647 basic filtering, as `sh:languageIn` uses: a range matches a tag that equals it or
// extends it by whole subtags, case-insensitively; `*` matches any non-empty tag.
func languageMatches(tag, languageRange string) bool {
	if tag == "" {
		return false
	}
	if languageRange == "*" {
		return true
	}
	tag, languageRange = strings.ToLower(tag), strings.ToLower(languageRange)
	return tag == languageRange || strings.HasPrefix(tag, languageRange+"-")
}

func languageInList(tag string, list []string) bool {
	for _, r := range list {
		if languageMatches(tag, r) {
			return true
		}
	}
	return false
}
