# Attribute Form

Adds or edits a class attribute — an `owl:DatatypeProperty` plus its `sh:property` shape constraint.
Opened via an Entity Node's **+ Add attribute** button, or the pencil icon next to an existing one.

## Fields

- **Name** — the attribute's `rdfs:label`.
- **Datatype** — one of the supported XSD types (`string`, `integer`, `decimal`, `date`, `dateTime`,
  `boolean`, `anyURI`).
- **Required** — `sh:minCount 1`; shown as `!` on the node.
- **Repeatable** — allows multiple values; shown as `[]` on the node. Unlocks two more options:
  - **Group values on one line** — on the Identities resource page's Properties table, shows all
    values comma-separated in one row instead of one row per value.
  - **Display values as chips** — shows values as chips instead; also implies grouping even without
    the checkbox above checked.
- **At most one value (functional)** — declares the attribute `owl:FunctionalProperty`, stored with the property in
  its namespace's schema graph. It is a declaration only: the check on data is `sh:maxCount 1`, which switching
  **Repeatable** off writes, and the app does no reasoning from the axiom.
- **Required for direct subclasses** — when checked, every class directly declared
  `rdfs:subClassOf` this one must set its own value for this attribute at the *class* level (via the
  Entity Form) — independent of whether instances themselves are required to set it.
- **Allowed values** — `sh:in`: the only values the attribute may hold, typed by the datatype (add one value at a time;
  duplicates and values that do not fit the datatype are refused). Empty means any value. The validation report flags
  every other value. Values are compared as RDF terms, so the string "7" is not the integer 7; the order of the list is
  not kept when the form is reopened.
- **Allowed languages** — `sh:languageIn`, for `string` attributes: the language tags every value must carry (`en`,
  `de-CH`, or `*` for any tag). A tag covers its regional forms, so `en` accepts `en-US`. A value without a language tag,
  or with an unlisted one, is a finding. Malformed tags are refused. Complements `sh:uniqueLang`, which the SKOS shapes
  use.
- **Value range** — `sh:minInclusive`, `sh:maxInclusive`, `sh:minExclusive`, `sh:maxExclusive`, shown for `integer`,
  `decimal`, `date` and `dateTime` attributes. Values are compared as numbers or as dates, never as text, so 10 is above
  9. A bound must fit the datatype and the lower bound must leave room below the upper one. A value that cannot be
  compared (wrong datatype, not a number) is reported as a finding, not skipped.
- **Minimum length / Maximum length** — `sh:minLength` and `sh:maxLength`: the fewest and most characters a value may
  have (the minimum must not exceed the maximum). An IRI is measured by its text.
- **Pattern** — `sh:pattern` with the `i`, `s` and `m` flags: a regular expression each value must match somewhere
  (anchor it with `^` and `$`). The **Test value** field tries a sample live. The test runs in the browser, which uses
  JavaScript's regular expressions; the validation engine uses Go's, which has no lookahead, lookbehind or
  backreferences. The form warns about such a pattern, and the report lists it as not checked.
- **Node kind** — `sh:nodeKind`: whether every value must be an IRI, a literal, a blank node or one of the combinations.
  No restriction writes nothing. An attribute holds literals, so a kind without literals makes every value a finding
  (the form says so). The validation report flags each value of another kind.
- **Mapping information** — free-text hint for whatever ingestion source is configured for this class
  (e.g. Backstage sync), describing how to populate this property from that source's own data. Syntax
  is up to the source to interpret (a field path, JSON pointer, etc.).

## Related

- [Entity Node](entity-node) — where an attribute is displayed and where "+ Add attribute" lives.
- [Entity Form](entity-form) — "required for direct subclasses" values are filled in there, on the
  subclass itself.
- [The `/identities` area](identities-area) — where "group on one line"/"display as chips" take effect.
