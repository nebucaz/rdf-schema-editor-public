# Modelling Rules Guide

A short companion to the [Ontology stage guide](guide-ontology). It turns the practical rules of *Ontology Development 101* (Noy & McGuinness) into advice for this editor: which screen each step of the method uses, how to decide between a class, a property value and an individual, where a property's domain and range belong, and how to name things. It is advice, not a gate. Nothing here blocks a save.

## The seven steps and where they happen

The method has seven steps (Noy & McGuinness, §3). The table maps each to the screen where you do it here.

| Step of the method | Where in the app |
|---|---|
| 1. Decide the domain and scope | **Questions** page: write the competency questions with **Add question** (see [Competency Questions](competency-questions)) |
| 2. Consider reusing existing ontologies | Register an outside vocabulary (see [External Vocabulary Form](external-vocabulary-form)) |
| 3. List the important terms | The Vocabulary stage ([Vocabulary guide](guide-vocabulary)) |
| 4. Define classes and the hierarchy | **+ Add Entity** on the Schema canvas, and the inheritance edge ([Inheritance Edge](inheritance-edge)) |
| 5. Define properties | **Add attribute** on a class, and relations ([Attribute Form](attribute-form), [Relation Form](relation-form)) |
| 6. Define facets of the properties | The attribute form: **Datatype**, **Required**, **Repeatable** (see "Facets" below) |
| 7. Create instances | The Knowledge-Graph stage ([Knowledge Graph guide](guide-knowledge-graph)) |

## Top-down, bottom-up or both

There are three ways to grow a class hierarchy (Noy & McGuinness, §3). **Top-down** starts from the most general classes and splits them. **Bottom-up** starts from the most specific things you have and groups them. **Combination** starts from the terms you are most sure about, then generalises and specialises from there. Most people end up with the combination. In this app that usually means promoting your approved concepts to classes first (**Promote to class**), then adding the missing general classes above them and the finer ones below. Pick whichever suits the people in the room; the editor does not prefer one.

## Class, property value or individual?

Three judgement calls come up again and again (Noy & McGuinness, §4). The app cannot decide them for you, so use these questions.

- **Class or property value?** If the distinction will have its own properties or its own subclasses, make it a class. If it is only a label on something else (a colour, a status), make it a value. A fixed list of values that stays a list is a concept in a scheme or an enumerated class, not a class per value.
- **Class or individual?** If the thing has instances of its own, it is a class. If it is itself one of the things your data describes, it is an individual. A useful test is whether you can imagine two of it.
- **Is a subclass really a subclass?** Every instance of the subclass must also be an instance of the parent. A class and its subclass are not synonyms. If two classes mean the same thing, keep one.

A concept defined in the vocabulary and a class can describe the same idea; the rule that separates them is in [Terms, Classes and Deprecation](terms-and-classes).

## Hierarchy shape

Keep siblings at the same level of generality (Noy & McGuinness, §4). A class with exactly one subclass usually means something is missing. A class with dozens of direct subclasses usually means a level is missing. A class may have several parents (Noy & McGuinness, §4), but each extra parent deserves a reason.

Three advisory checks in [Model Checks](gate-report) follow these rules: **single-subclass** (a class with exactly one direct subclass), **too-many-siblings** (more than 12 direct subclasses, shown as info) and **multiple-parents** (several parent classes, shown as info). Association classes and the attributed-relationship marker are left out.

## Domain and range

Attach a property to the most general class that still fits, so every subclass inherits it (Noy & McGuinness, §5). In the relation form, the class you draw from is the domain and the **Target** is the range. If you find yourself listing several classes as a range, check whether a common parent exists. Do not stretch a property to carry a second meaning; add a new one.

## Facets

Step 6 of the method (Noy & McGuinness, §3) describes the allowed values of a property, its cardinality, and its value type. The attribute form covers the value type (**Datatype**) and cardinality as **Required** (a minimum of one) and **Repeatable** (more than one allowed). It does not yet cover a list of allowed values, a range of values or a default value. You can write those in the [Triples Panel](triples-panel); the [SHACL basics](shacl-basics) page says which of them the validation report checks.

## Naming

Names are part of the model's usability (Noy & McGuinness, §6). The rules and who enforces them:

| Rule | Enforced when you create the name? | Reported as advisory check? |
|---|---|---|
| Class names start with an upper-case letter and join words in PascalCase (`PersonalData`) | Yes: the name is converted when the IRI is minted | No need |
| Property names start with a lower-case letter and join words in camelCase (`birthDate`) | Yes: converted when the IRI is minted | No need |
| Class names are singular (`Application`, not `Applications`) | No | Yes: a plural-name check in Model checks |
| Class names carry no prefix or suffix (no `ClassApplication`, no `ApplicationClass`) | No | Yes: a prefix/suffix check in Model checks |
| A relation name does not repeat the class name (`owns`, not `applicationOwns`) | No | Yes: a property check in Model checks |
| Pair relation names consistently: `hasX` with `xOf` for the reverse | No | No; keep it in your naming convention |

The two class-name checks in [Model Checks](gate-report) are **plural-class-name** (a plain English heuristic on the last word, with a list of singular words such as Status, Address and Series that it never reports) and **class-name-affixes** (names that start or end with a technical word such as `Tbl` or `Class`). Both are info.

The property checks are **relation-repeats-class** (the property name starts with its class name), **relation-style-mix** (one class mixes `has…` and `…Of` relation names; reported once per class) and **unused-property** (no domain and no shape uses it; a generic, domain-less relation counts as used while any shape references it). All three are info.

The advisory checks only suggest. You can ignore a finding when the name is right. Once you rename a class, remember that its IRI stays as minted and only the label changes.

## Related

- [Ontology stage guide](guide-ontology) — the whole stage, step by step.
- [Model Checks](gate-report) — where the advisory checks are listed.
- [Worked Example: IT Landscape](pipeline-example) — the rules applied to one small model.
