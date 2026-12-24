# Workspace Management View

CRUD for Workspaces — named, savable views of a subset of the canvas — opened from the Settings
menu (cog): **Manage ▸ Workspaces**.

## What you see

A list of every Workspace with its name and default namespace.

## What you can do

- **Add** — create a new, empty Workspace with a name, an optional default namespace (used when
  minting new classes while that Workspace is active), and an optional preferred language.
- **Edit** — rename a Workspace, change its default namespace, or change its preferred language.
- **Preferred language** — an optional BCP 47 language tag (e.g. `en`, `de`), shared by everyone who
  opens that Workspace, not a per-user setting. It's used on the canvas to resolve the displayed name
  and definition of a class linked to a vocabulary concept: the header shows the concept's preferred
  label in this language, and only in this language — with no tag set, or no label in it, the class's
  own label is shown instead. The concept's definition (shown alongside the class's own description)
  prefers this language too, but falls back to any other language the concept has a definition in
  rather than being left out, so it can still appear even with no preferred language set. You don't
  need to open this view to change it day to day: the canvas toolbar carries the same field directly
  (left of the Schema/Instances toggle), for the active Workspace only — this view is still where you
  set it while creating a Workspace, or for one that isn't currently active.
- **Delete** — remove a Workspace. This removes the Workspace itself and its membership list, not the
  classes/individuals that were in it.
- **Export Workspace…** — downloads a `.ttl` bundle of every node currently in that Workspace, plus
  the classes they depend on (up to a dependency-closure cap; you're told if any were left out).
- Switching to a Workspace makes it the canvas's active view — see the app's navbar Workspace
  selector.

## Related

- [Triples Panel](triples-panel) — viewing a Workspace's triples read-only, as opposed to exporting
  them to a file.
- [Import/export](import-export) — the "Import Workspace" counterpart to this view's export action.
