<script lang="ts">
	/** The bulk "Translate scheme" action (auto-translate-voc STORY-673): pick one target language, get
	 *  a suggestion for every concept's preferred label and definition in as few `translateTexts` calls
	 *  as the cap allows, review each alongside any existing value for that language, then accept rows
	 *  one at a time or all at once — mirrors `BackfillConceptsModal`'s accept-all-at-once pattern. Each
	 *  accept writes through `onAccept`, which the page wires to `SparqlConnector.bulkTranslateConcepts`
	 *  so the values and their provenance marks are written in one update; a row leaves the list once its
	 *  write succeeds. */
	import Modal from './Modal.svelte';
	import {
		buildSchemeTranslationRows,
		conceptTranslationSources,
		translateSchemeSources,
		DEFAULT_TRANSLATION_BULK_CAP,
		type SchemeTranslationRow
	} from '#lib/services/bulk-translate.js';
	import { COMMON_LANG_TAGS, isValidLangTag, type Concept } from '#lib/services/skos-concept.js';
	import type { TranslatableField } from '#lib/services/translate-concept.js';

	interface Props {
		isOpen: boolean;
		/** The scheme's own concepts (already filtered, e.g. via `conceptsInScheme`). */
		concepts: Concept[];
		onAccept: (entries: { conceptIri: string; field: TranslatableField; lang: string; text: string }[]) => Promise<void>;
		onClose: () => void;
		/** Injected for tests; defaults to the global `fetch`. */
		fetchFn?: typeof fetch;
		/** Items per `translateTexts` call; defaults to the backend's `TRANSLATION_BULK_CAP`. Injected for tests. */
		cap?: number;
		/** The scheme's primary language (auto-translate-voc STORY-680), if set — preferred as each
		 *  concept's source language/text whenever it has text in it. */
		primaryLanguage?: string;
	}

	let { isOpen, concepts, onAccept, onClose, fetchFn = fetch, cap = DEFAULT_TRANSLATION_BULK_CAP, primaryLanguage }: Props = $props();

	const OTHER = '__other__';

	interface Row extends SchemeTranslationRow {
		edited: string;
	}

	let targetChoice = $state('');
	let customLang = $state('');
	const targetLang = $derived((targetChoice === OTHER ? customLang : targetChoice).trim().toLowerCase());

	let langError = $state<string | null>(null);
	let fetchError = $state<string | null>(null);
	let busy = $state(false);
	let rows = $state<Row[] | null>(null);

	function reset() {
		targetChoice = '';
		customLang = '';
		langError = null;
		fetchError = null;
		rows = null;
	}

	function close() {
		reset();
		onClose();
	}

	async function getSuggestions() {
		const lang = targetLang;
		if (!lang) {
			langError = 'Choose a target language';
			return;
		}
		if (!isValidLangTag(lang)) {
			langError = `Invalid language tag "${lang}"`;
			return;
		}
		langError = null;
		fetchError = null;
		rows = null;
		const sources = conceptTranslationSources(concepts, primaryLanguage);
		if (sources.length === 0) {
			fetchError = 'No concept in this scheme has a preferred label or definition to translate.';
			return;
		}
		busy = true;
		try {
			const results = await translateSchemeSources(fetchFn, sources, lang, cap);
			rows = buildSchemeTranslationRows(concepts, sources, results, lang).map((r) => ({ ...r, edited: r.suggestion }));
			if (rows.length === 0) fetchError = 'Every concept already has this language.';
		} catch (e) {
			fetchError = e instanceof Error ? e.message : 'Translation failed';
		} finally {
			busy = false;
		}
	}

	function rowKey(r: { conceptIri: string; field: TranslatableField }) {
		return `${r.conceptIri}:${r.field}`;
	}

	async function accept(chosen: Row[]) {
		if (chosen.length === 0) return;
		busy = true;
		fetchError = null;
		try {
			await onAccept(chosen.map((r) => ({ conceptIri: r.conceptIri, field: r.field, lang: targetLang, text: r.edited.trim() })));
			const done = new Set(chosen.map(rowKey));
			rows = (rows ?? []).filter((r) => !done.has(rowKey(r)));
		} catch (e) {
			fetchError = e instanceof Error ? e.message : 'Saving the translation failed';
		} finally {
			busy = false;
		}
	}

	function discard(row: Row) {
		rows = (rows ?? []).filter((r) => rowKey(r) !== rowKey(row));
	}

	const fieldLabel = (field: TranslatableField) => (field === 'prefLabel' ? 'Preferred label' : 'Definition');
</script>

<Modal {isOpen} title="Translate scheme" onClose={close} maxWidth="860px" dismissible={false}>
	{#if concepts.length === 0}
		<p class="empty">No concepts in this scheme to translate.</p>
	{:else}
		<label>
			Target language
			<select bind:value={targetChoice}>
				<option value="">(choose)</option>
				{#each COMMON_LANG_TAGS as code (code)}<option value={code}>{code}</option>{/each}
				<option value={OTHER}>Other…</option>
			</select>
		</label>
		{#if targetChoice === OTHER}
			<label>
				Custom language tag
				<input type="text" bind:value={customLang} placeholder="e.g. cs" />
			</label>
		{/if}
		<button type="button" disabled={busy} onclick={getSuggestions}>{busy ? 'Translating…' : 'Get suggestions'}</button>
		{#if langError || fetchError}
			<p class="error" role="alert">{langError ?? fetchError}</p>
		{/if}
		{#if rows && rows.length > 0}
			<table>
				<thead><tr><th>Concept</th><th>Field</th><th>Existing ({targetLang})</th><th>Suggestion</th><th></th></tr></thead>
				<tbody>
					{#each rows as row (rowKey(row))}
						<tr>
							<td>{row.conceptLabel}</td>
							<td>{fieldLabel(row.field)}</td>
							<td class="existing">{row.existing || '—'}</td>
							<td>
								<textarea rows="2" aria-label="Suggested {fieldLabel(row.field)} for {row.conceptLabel}" bind:value={row.edited}
								></textarea>
							</td>
							<td class="row-actions">
								<button type="button" disabled={busy} onclick={() => accept([row])}>Accept</button>
								<button type="button" class="secondary" disabled={busy} onclick={() => discard(row)}>Discard</button>
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
			<div class="actions">
				<button type="button" class="primary" disabled={busy} onclick={() => accept(rows ?? [])}>Accept all</button>
			</div>
		{/if}
	{/if}
</Modal>

<style>
	label {
		display: flex;
		flex-direction: column;
		gap: 0.3rem;
		font-size: 0.85rem;
		color: var(--color-text-muted);
		margin-bottom: 0.75rem;
	}

	select,
	input,
	textarea {
		width: 100%;
		box-sizing: border-box;
		font-size: 0.9rem;
		color: var(--color-text);
		background: var(--color-bg);
		border: 1px solid var(--color-border);
		border-radius: 6px;
		padding: 0.4rem 0.6rem;
	}

	table {
		width: 100%;
		border-collapse: collapse;
		font-size: 0.88rem;
		margin-top: 1rem;
	}

	th,
	td {
		text-align: left;
		padding: 0.35rem 0.5rem;
		border-bottom: 1px solid var(--color-border);
		vertical-align: top;
	}

	.existing {
		color: var(--color-text-muted);
	}

	.row-actions {
		display: flex;
		gap: 0.4rem;
		white-space: nowrap;
	}

	.empty {
		color: var(--color-text-muted);
		font-size: 0.9rem;
	}

	.error {
		color: var(--color-error);
		font-size: 0.85rem;
	}

	.actions {
		display: flex;
		justify-content: flex-end;
		margin-top: 0.75rem;
	}

	button {
		padding: 0.4rem 0.9rem;
		border-radius: 6px;
		font-size: 0.88rem;
		background: var(--color-accent);
		color: #fff;
	}

	button.secondary {
		background: transparent;
		border: 1px solid var(--color-border);
		color: var(--color-text);
	}

	button:disabled {
		opacity: 0.6;
		cursor: default;
	}
</style>
