# Chat Assistant

A free-form question-and-answer page for the graph's **ontology and vocabulary** — reachable from the **Chat**
entry in the navigation strip, at `/chat`. It reuses the enterprise's already-configured machine-translation LLM
connection, so there is nothing extra to set up beyond what Translate already needs.

## What it can answer

Chat is grounded in exactly what your own signed-in session has already loaded from the graph over the normal,
authenticated SPARQL path — the same schema and vocabulary every other page reads:

- **Classes and properties** — what classes exist, their datatype/object properties, domain and range.
- **SHACL shapes** — what is required, repeatable, or constrained on a class.
- **SKOS concepts and schemes** — the core vocabulary namespace's concepts, schemes, labels, definitions and
  broader/narrower relationships.

## What it cannot answer yet

**Instance data is out of scope for this version.** Chat never loads or reasons over individuals — ask it about
*Employee* the class, not about a specific employee. This is a deliberate, acknowledged gap (a future version may
add it), not a bug: asking about a specific individual, or anything not present in the loaded schema/vocabulary, is
exactly when the assistant should say it doesn't know rather than guess.

## Grounding and truncation

Every answer is instructed to come only from the context assembled for it — classes, properties, shapes, concepts
and schemes — and to say plainly when something isn't in that context rather than inventing an answer. On a very
large repository, that context has a fixed size budget; when it had to leave content out to stay under it, a
notice appears above the conversation so you know an answer might be based on an incomplete picture.

## Conversations

Each conversation is a separate **session**, listed on the left of the page: **+ New chat** starts one, clicking
a session in the list reopens it, the download button saves the whole conversation (every question and answer) as
a Markdown file, and the **✕** button deletes a session after an inline confirmation. Sessions are kept in your
browser (not in GraphDB, and not shared with anyone else) so they survive navigating away and coming back — not
just the current page visit — but they are not synced across browsers or devices.

## Turning it on

Chat is not a separately configured feature. It is available automatically whenever `TRANSLATION_PROVIDER` is set
to `llm` or `compat` — the same connection, API key and model already configured for the vocabulary's **Translate**
action — and stays unavailable when that is unset or `deepl`, since DeepL has no chat completions API. If the Chat
page shows a grayed-out notice instead of a conversation, ask an administrator to check that setting.
