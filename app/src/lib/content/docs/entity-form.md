# Entity Form

Creates or edits a class (`owl:Class`) — the dialog behind adding a new Entity Node to the canvas, or
choosing **Edit** from an existing one's menu.

## Fields

- **Name** — the class's `rdfs:label`. In create mode, typing a name that matches an existing
  class/individual offers to add the existing element to the canvas instead of creating a duplicate.
- **Description** — free-text `rdfs:comment`, shown on the node when descriptions are visible.
- **Color** — a custom header color for this node, overriding the namespace default.
- **Concept namespace** — the target namespace Backstage sync should mint individuals of this class
  into. Only becomes *required* when the class is a direct subclass of the app's configured Catalog
  marker class (Settings). Shows whether the effective value is set directly on this class or
  inherited from an ancestor.
- **Disjoint with** *(edit mode only)* — classes that can never share an individual (`owl:disjointWith`). Type to
  find a class in any namespace; it is added at once, and the cross (×) removes it at once, with no Save needed.
  One triple is stored, in this class's own namespace; both classes list each other. Nothing is inferred from it:
  the app does not stop you typing an individual with both classes. Deleting a class that other classes
  declare disjoint with asks first and removes those declarations if you go on.
- **Required-for-subclass attributes** *(edit mode only, when applicable)* — one input per attribute
  an ancestor class marked "required for direct subclasses"; must be filled in regardless of that
  attribute's own Required checkbox.
- **Namespace** *(create mode only)* — which registered namespace mints this class's IRI.

- **Defined by concept** *(shown once a vocabulary namespace exists)* — links the class to the term in the
  [Vocabulary](vocabulary) that defines it. A book icon shows the link state: struck through while
  unlinked, plain once linked. Hovering or focusing the plain book shows the concept's definition in
  every language it has, with a link to open it in the Vocabulary; the class keeps its own name and
  description either way. While you type the name of a new class, matching concepts are suggested so you
  can link one instead of defining the same thing twice. A class has at most one concept; several classes
  may share one.

## Notes

- The class's IRI is derived once from its name at creation and never changes; renaming here only
  updates the label.
- **Save** either creates the class, or — if the typed name matched an existing element — adds that
  existing element to the canvas instead.
- This form has no "Backstage kind" field — it's a [Backstage catalog sync](backstage-catalog-sync)
  special case, not a general-purpose field. A class's existing `backstageKind` mapping (if any) is
  untouched and still used by sync; it's just not visible or editable here for now.

## Related

- [Entity Node](entity-node) — the canvas node this form creates/edits.
- [Attribute Form](attribute-form) — for adding attributes once the class exists.
- [The namespace & named-graph model](namespace-model) — what "namespace" and "concept namespace" mean.
- [Backstage catalog sync](backstage-catalog-sync) — how "Backstage kind" is used; it is set via sync or
  the Missing Concepts panel, not from this form.
