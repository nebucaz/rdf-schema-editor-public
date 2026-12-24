# Vocabulary

The **Vocabulary** area (`/vocabulary`) is where the organisation's terms are kept and cared for. It is the first stage of the pipeline: agree on the words before drawing the classes that use them. Each term is a *concept* with a definition, synonyms and a history.

## Why a separate place for terms

A class on the canvas says "this kind of thing exists in the model". A concept says "this is what the word means". Keeping them apart lets the business agree on meaning without touching the model, and lets several classes point to one definition instead of each carrying its own copy.

Concepts live in their own graph (`<core>/vocab`) of one **core namespace**. Until a namespace is marked as the vocabulary namespace, the page offers to do that: pick the namespace and choose **Use as vocabulary namespace**. You can also tick *Vocabulary namespace* in the namespace settings. Only one namespace can carry the mark.

## Tabs: Concepts, Schemes, Collections

The page has three tabs, kept in the address (`?tab=concepts|schemes|collections`, and `?concept=` for the open concept), so a link opens the same view. Each tab has a search box, a paged list and its own **Add concept**, **Add scheme** or **Add collection** button above the list; **Import** and **Export** stay in the page header.

- **Concepts** searches preferred, alternative and hidden labels on the server and pages through the results, so a vocabulary of thousands of concepts stays quick. Filter by scheme or status. A selected concept shows a **Neighbourhood** graph of its broader, narrower and related concepts. A concept with no broader concept also shows its scheme above it in a dashed box; choosing it opens the scheme.
- **Schemes** lists each scheme with its number of concepts, top concepts and *orphans* (concepts with no broader, narrower, related or mapped concept that are not top concepts, as in Scheme health). A scheme with no name shows the last part of its IRI. Selecting one opens its scope record, metadata and links to its concepts, the taxonomy and the printable view. **Delete scheme** removes the scheme together with its concepts. If it has concepts, the dialog first tells you how many concepts go, which class links and collection memberships are removed with them, and which concept properties take its values (those stay, and the Model checks flags them); nothing is deleted until you confirm. The change log records the removal. Use it for a sample or a mistake: to retire a term in use, deprecate it instead. **Translate scheme** translates every concept of a scheme into one chosen language in one pass: pick the target language, review the suggested preferred label and definition of each concept alongside any text it already has for that language, then accept rows one at a time or all at once; everything accepted is written together, with the same machine-translated mark the single-concept Translate action leaves. Also greyed out until a translation provider is configured.
- **Collections** lists the named groups of concepts. A collection is a set of concepts that belong together without being broader or narrower than each other (for example *Regions*), either unordered or ordered; it does not change the hierarchy.

## A concept

| Field | SKOS term | What to write |
|---|---|---|
| Preferred label | `skos:prefLabel` | The one name to use, without parentheses. One per language. |
| Disambiguation | `rse:disambiguation` | A qualifier only when two terms share a name, such as *finance* for *Bank*. Add a scope note that tells the meanings apart. |
| Alternative labels | `skos:altLabel` | Synonyms and abbreviations. |
| Hidden labels | `skos:hiddenLabel` | Misspellings and retired terms: found by search, never shown. |
| Definition | `skos:definition` | Say what kind of thing it is, then what sets it apart. |
| Scope note | `skos:scopeNote` | Where the term applies and where it does not. |
| Notation | `skos:notation` | A legacy or system code, such as a spreadsheet ID. Found by search. |
| Examples | `skos:example` | How the term is used in practice. |
| Editorial notes | `skos:editorialNote` | Internal working notes. Never shown on read-only pages. |
| Scheme / Top concept | `skos:inScheme`, `skos:topConceptOf` | The vocabulary it belongs to. |

**Authority.** The authority is a business unit, a group in the vocabulary graph, not free text. While you type its name the form offers the business units that already exist; pick one to link the concept to it. A name that matches none is created as a new business unit when you save. The Governance page's authority works the same way. A concept saved before this keeps its old text until you change the authority.

**Languages.** The preferred label, alternative labels, hidden labels, definition and scope note belong to a language, so the concept form has one tab per language (a new concept starts with **en**). Type a tag such as `de` under **New language tag** and choose **+ Add language** to add a tab; the tag must be a valid language tag and not already used. **Remove language** deletes that language's texts after you confirm, and the last language cannot be removed. Text without a language tag opens in a **No language** tab and is saved without a tag. A tab with an error shows a **!**. The concept's detail view lists every text with its language, such as `Ein Käufer. (de)`. The Model checks flag concepts that lack a preferred label or a definition in a language their scheme uses (**Incomplete language coverage**, info) and tags that are not valid (**Invalid language tag**). The read-only pages show one text per concept, in the page's language when there is one. In Turtle and CSV export each language is written on its own: one `skos:definition` per language, and one `definition@<lang>` column per language in the CSV (an older CSV with a plain `definition` column still imports, untagged). The glossary API returns `definition` and `scopeNote` as an object per language (`und` for untagged text) and `?lang=` keeps one language.

**Translate.** Next to **+ Add language**, **Translate** gets a machine-translated suggestion for the preferred label and definition in a language you pick, so you do not have to type the missing text by hand. Choose the target language and **Get suggestions**; each field is shown next to any text the concept already has for that language, never silently overwritten, and you **Accept** or **Discard** it on its own. An accepted suggestion is saved and kept marked as machine-translated until a human edits that field and language again. The button is greyed out, with a tooltip saying so, when the repository has no translation provider configured. The Incomplete language coverage finding's **Open** link opens this action directly, pre-selected to the missing language.
| Source, Authority | `rse:source`, `rse:authority` | Where the definition comes from and who answers for it. |

The concept's **History** (`skos:historyNote`) is not typed in: it lists the change-log entries about the concept, with who, when and in which version, and nothing is stored for it.

The concept's identifier is created once from the preferred label (and qualifier). Renaming the label later never changes it, so links stay valid.

## Importing terms

Choose **Import** on the Vocabulary page to bring in a SKOS Turtle file or a spreadsheet saved as CSV. The file is read in your browser and **Preview import** compares it with the vocabulary before anything is written, in five lists: *New*, *Changed*, *Conflicting* (the same identifier with a different preferred label, or a notation already used in the scheme), *Similar* (a new term that looks like an existing one: say it is the *same as* that concept, and only its labels and links are added) and *Skipped* (what the import does not read, such as SKOS-XL, and anything that is not SKOS). Nothing is skipped silently. New concepts are tick boxes; for a changed or conflicting one you choose *Keep existing*, *Take imported* or *Skip*. **Apply import** then writes everything chosen in one step. New concepts start as *proposed* with the file name as their source, the change log gets one entry, and the gates run on what was imported. Importing the same file again changes nothing. A CSV uses the same columns as the export, or one column per level (`L1`, `L2`, `L3`) for an indented glossary; columns the import does not know can be mapped in the wizard, choosing a field and, if the text is in a particular language, a language tag for that column alone. An **Import language** field tags every label, definition or scheme/collection name that does not already state its own language with one default — leave it blank to import untagged text exactly as before. It works the same way for every format: a CSV column's own header or per-column mapping, or a Turtle literal's own `xml:lang`, always wins over the default; only a column or literal that carries no language at all is tagged. For a Turtle file this also fills in a concept's preferred, alternative and hidden labels, definition and scope note, a scheme's name and description, and a collection's preferred label. Preview marks every label this default tagged with "(default language)" next to it (a small marker beside a new term's name, or appended to its line on the Changed/Conflicting tabs) so you can tell at a glance which labels came from the file itself and which were filled in — the marker is preview-only; what gets written is an ordinary tagged label like any other.

**Hierarchical Group/Term/Definition spreadsheets.** A `.xlsx` file, or a `.csv` with `Group`, `Term` and `Definition` (or `Beschreibung`/`Description`) columns, is read as a name-indirected taxonomy instead of the flat or indented shapes above: each row names a term and the group it belongs to, a blank `Group` cell inherits the nearest non-blank one above it, and a row with a `Group` but no `Term` gives that group's own definition (so even the first, top-level group gets one). This format always creates exactly one new scheme, so the dialog's new-scheme name field is shown and required; the Import language field tags every term and the new scheme's own name. Preview catches a missing definition, a term given two different groups across rows, a term that names itself as its own group, a cycle of groups, and two names in the file that look alike, the same way the other formats' issues are shown before Apply import. A term written as "Name (Qualifier)", such as "Hypervisor (ESX)", is split automatically into the preferred label and the disambiguation field — a preferred label cannot itself contain parentheses — and Preview shows a note for every term this happens to, before Apply.

**Where it lands.** An import always writes into the vocabulary graph of the core namespace. Under **Where it lands**, after you choose the file, you can also decide two things. **Use my own IRIs instead of the file's** (Turtle) replaces the start of every IRI in the file (the dialog suggests the start the concepts share) with one you choose, for example your core namespace, and updates every link, mapping and collection member to match; IRIs outside that start, such as mappings to other vocabularies, stay as they are. **Scheme for every concept** puts all concepts into one existing scheme, or into a new scheme you name; the file's own schemes are then not imported and each concept keeps its top-concept mark. Both choices only change what the preview shows and what is written; the file is not touched. Importing the same file later with the same choices finds the concepts again, because their IRIs come out the same.

## Exporting the vocabulary

Choose **Export** on the Vocabulary page to download one scheme or all schemes. **Turtle** is standard SKOS that other tools can read: every `broader` comes with its `narrower`, both halves of every `related` pair are stated, and the scheme's Dublin Core description and your collections are included. Editorial notes and project fields (`rse:`) are left out unless you tick **Include editorial notes** or **Include project predicates**. **Add skos:exactMatch from classes to concepts** writes that link in the file only; the app keeps its own link. **Include SHACL shapes** adds a second file that checks every concept has a label per language, a definition and a scheme. **CSV** opens in a spreadsheet: one row per concept, with `;` between several values and the broader and related concepts written as `label <iri>`; a scheme's name is written per language too, as a `scheme@<lang>` column per language in use (a plain `scheme` column when every name is untagged). The export only reads; it changes nothing in the repository.

## Browsing, printing and sharing

Signed-in readers can use the read-only pages without any editing right: **Glossary** (`/review/glossary`) lists the concepts alphabetically or as a tree, searches preferred, alternative and hidden labels and notation, and shows the definition, relations and the classes defined by a concept. Hidden labels and editorial notes are never shown. The share icon next to a term's title (in the glossary and next to a concept's title on the Vocabulary page) opens that term as its own read-only page, with links to its broader, narrower and related concepts and its scheme, and its neighbourhood graph. A scheme can be printed from `/review/scheme?scheme=<id>`; the Vocabulary page links to it as **Printable view to share**. See [SKOS: Import, Export and API](skos-support).

## Merging duplicates

If two concepts are one idea, open the one that should go and choose **Merge into…**. Pick the concept to keep; the preview lists everything that moves: labels (a preferred label in a language the survivor lacks stays preferred, the others become alternative labels), the broader, related and mapping links, collection memberships, links from other concepts, and the classes whose *Defined by concept* is the old concept. If both concepts have a different definition or notation you decide which stays. Links that would make a cycle, a link to itself or a repeat are left out and listed. The merge is written in one update. The old concept keeps its IRI, becomes *retired* and points to the survivor with a replaced-by link. The change log records a *merge* entry. Merging into a concept of another scheme is allowed, with a warning.

## Avoiding duplicates

While you type a preferred label, the form compares it with every existing label, tolerating case, accents, plurals, word order and small typos. If the term already exists, reuse it: **Add as alternative label** records what you typed as a synonym of the existing concept instead of creating a second one.

## Status

A concept moves one step at a time: **proposed → approved → active → deprecated → retired**. An approved concept needs a definition.

**Deprecate** asks for a reason and, optionally, a replacement. Deprecating never deletes anything: the concept stays, marked deprecated, with the reason and date. If you pick a replacement, the old preferred label can be added to it as a hidden label, so a search for the old term still finds the new one.

**Delete** is for mistakes. It is refused while classes still point to the concept or other concepts sit below it; the page lists how many and offers *Delete anyway* if you really mean to remove those links.

## Schemes and their scope

A scheme groups concepts. Each scheme has a **scope record**: its purpose, the decisions it supports, what is out of scope and who the stakeholders are. Write it before collecting terms; it is what keeps a vocabulary from growing without limit.

**Name and description.** A scheme's name and description belong to a language too, edited the same way a concept's texts are: its detail view has one tab per language, add one with **New language tag** and **+ Add language**, and **Remove language** deletes that language's name and description after you confirm (the last language cannot be removed). Text without a language tag opens in a **No language** tab and is saved without a tag; the first language you give a name in becomes the scheme's primary name. A scheme created before this feature still shows its old, single, language-less name until you edit and save it here. Export writes it per language too: one `skos:prefLabel`/`rdfs:comment` per language in Turtle, and one `scheme@<lang>` column per language in CSV.

## Linking classes to concepts

A class points to the concept that defines it (`rse:definedByConcept`), stored with the class in its own namespace. In the class form, search the vocabulary under *Defined by concept*, or pick one of the concepts suggested while you name a new class. A class never has two: choosing another replaces the link.

When a vocabulary namespace exists, every class carries the same small book icon the class form uses, struck through for a class without a concept and plain once one is linked; clicking a linked class's book opens its vocabulary entry. Turn the struck "no concept" state off with the book button in the canvas toolbar; it is not shown at all while no vocabulary namespace exists. The canvas icon is link-only — unlike the class form's, hovering it does not show the definition, since reading that would cost a request the canvas load otherwise avoids. Deleting a concept that classes still point to is refused until you deprecate it instead or confirm the removal of those links.

## Promoting a concept to a class

An **approved** or **active** concept can become a class: choose *Promote to class* on the concept and pick the namespace. The class is named from the preferred label and linked to the concept in one step; the definition is not copied, it stays in the vocabulary. Promoting is refused if a class with that name already exists in the namespace.

The promote dialog starts with advice: keep a term as a concept when it is a status value, a tag, a capability label or only a word people must agree on; promote it when it needs properties, restrictions or subclasses. The advice is only advice. For a fixed list of values, choose **Create enumerated class…** on a collection: it creates a class named after the collection with one member per concept (labels only, no link back to the concepts), in one write. It refuses an empty collection and an existing class name.

## Creating concepts for existing classes

*Create concepts for unlinked classes* starts from the classes you already have. It lists every class without a concept and proposes one **proposed** concept for each, taking the class label as the preferred label and the class description as the definition. Edit the label or definition, then accept one row or all of them.

- If a concept with the same label already exists, the class is linked to it instead of creating a duplicate. Classes that share a name across namespaces share the one concept.
- Everything accepted in one go is written in a single update, each link in the namespace of its class.
- Running it again lists nothing for classes that are already linked. The application's own internal classes are never listed.
