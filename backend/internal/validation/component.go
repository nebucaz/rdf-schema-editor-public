package validation

// ConstraintComponentIri is the SHACL constraint component (`sh:MinCountConstraintComponent`, ...) behind a finding's
// `Constraint` kind, for the standard `sh:ValidationReport` export (ontologist STORY-509; Vogt §8.1-8.2). An unknown
// kind gives "" and the field is omitted. The vectors are in testdata/golden/validation-report-turtle.json.
func ConstraintComponentIri(constraint string) string {
	switch constraint {
	case "minCount":
		return shNS + "MinCountConstraintComponent"
	case "maxCount":
		return shNS + "MaxCountConstraintComponent"
	case "datatype":
		return shNS + "DatatypeConstraintComponent"
	case "class":
		return shNS + "ClassConstraintComponent"
	case "nodeKind":
		return shNS + "NodeKindConstraintComponent"
	case "in":
		return shNS + "InConstraintComponent"
	case "minLength":
		return shNS + "MinLengthConstraintComponent"
	case "maxLength":
		return shNS + "MaxLengthConstraintComponent"
	case "pattern":
		return shNS + "PatternConstraintComponent"
	case "minInclusive":
		return shNS + "MinInclusiveConstraintComponent"
	case "maxInclusive":
		return shNS + "MaxInclusiveConstraintComponent"
	case "minExclusive":
		return shNS + "MinExclusiveConstraintComponent"
	case "maxExclusive":
		return shNS + "MaxExclusiveConstraintComponent"
	case "languageIn":
		return shNS + "LanguageInConstraintComponent"
	case "uniqueLang":
		return shNS + "UniqueLangConstraintComponent"
	case "equals":
		return shNS + "EqualsConstraintComponent"
	case "disjoint":
		return shNS + "DisjointConstraintComponent"
	case "lessThan":
		return shNS + "LessThanConstraintComponent"
	case "lessThanOrEquals":
		return shNS + "LessThanOrEqualsConstraintComponent"
	case "not":
		return shNS + "NotConstraintComponent"
	case "and":
		return shNS + "AndConstraintComponent"
	case "xone":
		return shNS + "XoneConstraintComponent"
	case "node":
		return shNS + "NodeConstraintComponent"
	case "qualifiedMinCount":
		return shNS + "QualifiedMinCountConstraintComponent"
	case "qualifiedMaxCount":
		return shNS + "QualifiedMaxCountConstraintComponent"
	case "sparql":
		return shNS + "SPARQLConstraintComponent"
	}
	return ""
}
