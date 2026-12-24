import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * vocabulary-integration follow-up: a Workspace's preferred-language field moves from the
 * Workspace management modal (edit-only) onto the canvas toolbar itself, to the left of the
 * Schema/Instances (`ViewModeToggle`) control, so it's reachable without opening that modal.
 *
 * Rendered as a `<select>`, not a text input + `<datalist>`: a prefilled `<input list>` suffers a
 * native-browser quirk where the suggestion popup filters to options matching the *current* text,
 * so once set to e.g. "de" every other language appears to vanish from the dropdown (reported
 * against the first version of this control, which used input+datalist). A `<select>` always lists
 * every option regardless of the current value, matching the two other toolbar `<select>`s
 * (namespace-select, workspace-select) right next to it.
 *
 * A source-text guard, mirroring the project's established pattern for route-level markup checks on
 * +page.svelte (see canvas-resolved-display.spec.ts, taxonomy-namespace-switcher-placement.spec.ts
 * — no precedent for mounting +page.svelte directly: it depends on the sparqlConnector singleton
 * and $app/state).
 */
const source = readFileSync(fileURLToPath(new URL('./+page.svelte', import.meta.url)), 'utf8');

describe('canvas toolbar workspace preferred-language control', () => {
	it('imports COMMON_LANG_TAGS from the skos-concept module', () => {
		expect(source).toMatch(/import\s*\{[^}]*\bCOMMON_LANG_TAGS\b[^}]*\}\s*from\s*'#lib\/services\/skos-concept\.js'/);
	});

	it('renders a workspace-lang-select <select> inside .toolbar-controls, before ViewModeToggle', () => {
		const controlsStart = source.indexOf('<div class="toolbar-controls">');
		expect(controlsStart).toBeGreaterThanOrEqual(0);
		const viewModeTogglePos = source.indexOf('<ViewModeToggle', controlsStart);
		expect(viewModeTogglePos).toBeGreaterThan(controlsStart);
		const selectPos = source.indexOf('workspace-lang-select', controlsStart);
		expect(selectPos, 'expected a workspace-lang-select control inside .toolbar-controls').toBeGreaterThan(controlsStart);
		expect(selectPos).toBeLessThan(viewModeTogglePos);
	});

	it('is not a text input with a datalist (the native filtering quirk this replaced)', () => {
		expect(source).not.toContain('workspace-lang-input');
		expect(source).not.toContain('workspace-lang-toolbar-datalist');
	});

	it('binds the control to the active Workspace\'s resolved preferred language', () => {
		const controlsStart = source.indexOf('<div class="toolbar-controls">');
		const selectPos = source.indexOf('workspace-lang-select', controlsStart);
		const snippet = source.slice(selectPos, source.indexOf('<ViewModeToggle', selectPos));
		expect(snippet).toContain('activePreferredLanguage');
	});

	it('always offers every common language tag, plus the active one even if uncommon', () => {
		const controlsStart = source.indexOf('<div class="toolbar-controls">');
		const selectPos = source.indexOf('workspace-lang-select', controlsStart);
		const snippet = source.slice(selectPos, source.indexOf('<ViewModeToggle', selectPos));
		expect(snippet).toContain('workspaceLangOptions');
	});

	it('writes a change back through sparqlConnector.updateWorkspacePreferredLanguage', () => {
		expect(source).toContain('sparqlConnector.updateWorkspacePreferredLanguage(');
	});

	it('refreshes workspaceStore and rebuilds the canvas model after a successful write, so resolved names update immediately', () => {
		const fnStart = source.indexOf('sparqlConnector.updateWorkspacePreferredLanguage(');
		expect(fnStart).toBeGreaterThanOrEqual(0);
		const fnBodyStart = source.lastIndexOf('async function', fnStart);
		const fnBodyEnd = source.indexOf('\n\t}', fnStart);
		const body = source.slice(fnBodyStart, fnBodyEnd);
		expect(body).toContain('workspaceStore.refresh()');
		expect(body).toContain('buildAndApplyCanvasModel(lastFetchedSchema)');
	});
});
