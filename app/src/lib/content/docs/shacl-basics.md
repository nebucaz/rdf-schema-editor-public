# SHACL Basics and Constraint Support

SHACL is the language this app uses to say what data about a class must look like. This page explains the parts you meet in the editor, then lists every core constraint component with what the app lets you author and what the validation engine actually checks. Read it before writing shapes by hand in the [Triples Panel](triples-panel).

## The pieces of a shape

- **Target.** A shape only applies to the nodes it targets. Here every class gets a `sh:NodeShape` that targets the class with `sh:targetClass`, so the shape applies to the individuals of that class (SHACL for the Practitioner, §3).
- **Node shape and property shape.** A `sh:NodeShape` describes a focus node as a whole. A property shape describes the values of one property of it and is attached with `sh:property`. The app writes one property shape per attribute or relation, as a blank node inside the class's node shape (see [Entity Form](entity-form)).
- **Path.** `sh:path` names the property a property shape talks about. Every property shape has exactly one. The app supports a plain property IRI as the path.
- **Constraint components.** Each further key on a shape, such as `sh:minCount` or `sh:datatype`, is one constraint on the values found at the path.
- **Closed world.** SHACL checks the data you have, not what might be true elsewhere. A required value that is missing is a violation, even though an open-world reasoner would only conclude that the value exists somewhere (SHACL for the Practitioner, §4).

## Two kinds of checking

The editor checks shapes when you save them (syntax, well-formed SHACL, structural sanity), and the [Validation Report View](validation-report-view) checks your data against the shapes on demand. The matrix below is about the second kind. A constraint the engine does not run is never silently ignored: if it sits on a property shape, the report lists it in the **not checked** banner. See [SHACL/Structural Validation](shacl-validation).

## Constraint support matrix

**Authored in the UI** says whether a form can set the constraint: *Yes* means a form field writes it, *Generated* means the app writes it for you in a fixed pattern, *No* means only hand-written Turtle can carry it. **Checked by the engine** is *Yes* when the Go validation engine evaluates it and *Not checked* when it does not.

| Component | Meaning | Authored in the UI | Checked by the engine |
|---|---|---|---|
| `sh:minCount` | At least this many values; 1 makes the property required | Yes (Required) | Yes |
| `sh:maxCount` | At most this many values | Yes (Repeatable off gives 1) | Yes |
| `sh:datatype` | Every value is a literal of this datatype | Yes (attributes) | Yes |
| `sh:class` | Every value is an instance of this class | Yes (relations) | Yes |
| `sh:or` | The value must satisfy one of several alternatives | Generated (a relation with several target classes); only unions of classes | Yes, for `sh:class` alternatives. A hand-written alternative such as `sh:datatype` (SHACL for the Practitioner, §6.9 allows mixing a class and a datatype; OWL does not) is accepted on save and listed as not checked |
| `sh:minLength` | Shortest allowed text value | Yes (Minimum length, attributes) | Yes |
| `sh:pattern` | Text value must match this regular expression (flags `i`, `s`, `m`) | Yes (Pattern, attributes, with a live test field) | Yes (Go's RE2: no lookahead, lookbehind or backreferences; such a pattern is listed as not checked) |
| `sh:uniqueLang` | No two values share a language tag | Generated (SKOS shapes only) | Yes |
| `sh:sparql` | Free-form check written as a SPARQL `SELECT` on a node shape | Generated (concept-valued properties); otherwise hand-written | Yes (guarded: one `SELECT`, no `SERVICE`, limits) |
| `sh:in` | Value is one of a fixed list | Yes (Allowed values, attributes) | Yes (values are compared as RDF terms, so the string "7" is not the integer 7) |
| `sh:nodeKind` | Value is an IRI, a blank node or a literal (or one of the combinations) | Yes (Node kind, attributes) | Yes |
| `sh:maxLength` | Longest allowed text value | Yes (Maximum length, attributes) | Yes |
| `sh:minInclusive` | Value is at least this (inclusive) | Yes (Value range, numeric and date attributes) | Yes (typed comparison of numbers, dates and dateTimes; a value that cannot be compared is a finding) |
| `sh:maxInclusive` | Value is at most this (inclusive) | Yes (Value range) | Yes |
| `sh:minExclusive` | Value is above this | Yes (Value range) | Yes |
| `sh:maxExclusive` | Value is below this | Yes (Value range) | Yes |
| `sh:languageIn` | Language tag is in a list | Yes (Allowed languages, string attributes) | Yes (a tag also covers its regional forms: `en` covers `en-US`; `*` allows any tag; an untagged value is a finding) |
| `sh:equals` | Values equal those of another property | No (raw Turtle) | Yes (plain predicate only) |
| `sh:disjoint` | Values differ from those of another property | No (raw Turtle) | Yes (plain predicate only) |
| `sh:lessThan` | Values are below those of another property | No (raw Turtle) | Yes (plain predicate only) |
| `sh:lessThanOrEquals` | Values are at most those of another property | No (raw Turtle) | Yes (plain predicate only) |
| `sh:not` | The value must not satisfy a shape | No (raw Turtle) | Yes, over inner shapes with only class, datatype, node kind or allowed values; anything else is listed as not checked |
| `sh:and` | The value satisfies every listed shape | No (raw Turtle) | Yes, over inner shapes with only class, datatype, node kind or allowed values; anything else is listed as not checked |
| `sh:xone` | The value satisfies exactly one listed shape | No (raw Turtle) | Yes, over inner shapes with only class, datatype, node kind or allowed values; anything else is listed as not checked |
| `sh:node` | The value satisfies another named shape | No (raw Turtle) | Yes, for a shape with an sh:targetClass or a simple inline shape; cycles and nesting beyond 4 levels are listed as not checked |
| `sh:qualifiedValueShape` | A counted subset of the values satisfies a shape | No (raw Turtle) | Yes, with qualifiedMinCount and qualifiedMaxCount (not qualifiedValueShapesDisjoint) |
| `sh:hasValue` | One value is a given one | No | Not checked |
| `sh:closed` | Only the listed properties may be present | No | Not checked |

How "Not checked" shows up: on a property shape the engine lists the key in the report's not-checked banner. A key placed directly on a node shape (such as `sh:closed`) is not listed there, so do not rely on it.

Properties that only describe a shape, such as `sh:name`, `sh:description`, `sh:order`, `sh:group`, `sh:severity` and `sh:message`, never produce a finding and are not listed as unchecked. The editor reads `sh:description` and `sh:order` (it shows the description in the attribute's constraint summary and sorts a class's attributes by `sh:order`, ties by label); it does not write them yet.

Each later engine change updates this table; it is the place to look before trusting a clean report.

## OWL and SHACL: who does what

The two languages answer different questions. **OWL** describes what the world is like and is **open-world**: a missing fact is simply not known yet, and a reasoner may *infer* new facts from the axioms. **SHACL** is **closed-world validation**: it checks the data in the graph as it stands and reports what is missing or wrong (SHACL for the Practitioner, §3.9 and §4.2). The book therefore suggests running a reasoner first and validating afterwards.

**Not in this app.** The GraphDB repository runs without a reasoner and the app adds none, so that advice does not apply here. OWL axioms are stored as plain triples and shown on the canvas, nothing is inferred from them, and validation sees only what is written down. If a rule matters for your data, express it as a SHACL constraint, not only as an axiom.

| Axiom or constraint | Stored | Checked | Inferred |
|---|---|---|---|
| `rdfs:subClassOf` | Yes | Save-time check for cycles; no data check | No |
| `rdfs:domain`, `rdfs:range` | Yes | Save-time check that they name declared classes; no data check | No |
| `owl:inverseOf` | Yes, as the one implemented generator: defining a reverse relation writes the second property and the link | No | No: both directions are written, not derived |
| `owl:disjointWith` | Yes, one triple in the first class's own schema graph, edited as **Disjoint with** in the [Entity Form](entity-form); shown on both classes | By an advisory [model check](gate-report): an individual typed with both classes. Not by the validation report | No: declaring A disjoint with B does not stop an individual being both |
| `owl:FunctionalProperty` | Yes, as **At most one value (functional)** on the [Attribute Form](attribute-form) and [Relation Form](relation-form); stored with the property in its own schema graph | By an advisory [model check](gate-report) that the shape says `sh:maxCount 1`; the validation report checks `sh:maxCount` itself | No: the axiom does not merge or limit values |
| `owl:SymmetricProperty`, `owl:TransitiveProperty` | Not supported (documented only) | No | No |
| `owl:Restriction` | Not supported (documented only) | No | No |
| SHACL constraints (see the matrix above) | Yes | By the validation report, for the constructs marked *Yes* | No |

Because nothing is inferred, a query for the members of a class does not include the members of its subclasses unless the query lists them. The Query Workbench builds that list for you.

## Related

- [SHACL/Structural Validation](shacl-validation) — save-time checks and the on-demand report.
- [Validation Report View](validation-report-view) — reading and exporting findings.
- [Triples Panel](triples-panel) — writing shapes by hand.
