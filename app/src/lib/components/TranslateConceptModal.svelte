<script lang="ts">
	/** The single-concept "Translate" action (auto-translate-voc STORY-671): pick a target language,
	 *  get a suggestion for the preferred label and definition in one call, review each alongside any
	 *  existing value for that language, then accept or discard per field. Accepting saves through
	 *  `onAccept`, which the page wires to `updateConcept`'s `markTranslated` option so the value and
	 *  its provenance mark are written in one update; discarding writes nothing. */
	import Modal from './Modal.svelte';
	import { COMMON_LANG_TAGS, conceptTitle, isValidLangTag, textIn, type Concept } from '#lib/services/skos-concept.js';
	import { sourceEntry, type TranslatableField } from '#lib/services/translate-concept.js';
	import { translateTexts, type TranslationRequestItem } from '#lib/services/translation.js';

	interface Props {
		isOpen: boolean;
		concept: Concept;
		onAccept: (field: TranslatableField, lang: string, text: string) => Promise<void>;
		onClose: () => void;
		/** Injected for tests; defaults to the global `fetch`. */
		fetchFn?: typeof fetch;
		/** Pre-selects the target language on first render (auto-translate-voc STORY-674), e.g. from the
		 *  `incomplete-language-coverage` gate's Open link. A tag outside `COMMON_LANG_TAGS` is set via
		 *  the "Other" option's custom field. */
		initialTargetLang?: string;
		/** The concept's scheme's primary language (auto-translate-voc STORY-680), if set — preferred as
		 *  the source language/text whenever the concept has text in it. */
		primaryLanguage?: string;
	}

	let { isOpen, concept, onAccept, onClose, fetchFn = fetch, initialTargetLang, primaryLanguage }: Props = $props();

	const OTHER = '__other__';
	const isCommonTag = (tag: string) => (COMMON_LANG_TAGS as readonly string[]).includes(tag);

	interface Row {
		field: TranslatableField;
		label: string;
		existing: string;
		suggestion: string;
		edited: string;
		status: 'pending' | 'accepted' | 'discarded';
	}

	const sourcePref = $derived(sourceEntry(concept.prefLabels, primaryLanguage));
	const sourceDef = $derived(sourceEntry(concept.definitions, primaryLanguage));
	const sourceLang = $derived(((sourcePref ?? sourceDef)?.lang ?? '').trim().toLowerCase());

	const availableLangs = $derived(COMMON_LANG_TAGS.filter((l) => l !== sourceLang));

	let targetChoice = $state('');
	let customLang = $state('');
	const targetLang = $derived((targetChoice === OTHER ? customLang : targetChoice).trim().toLowerCase());

	let langError = $state<string | null>(null);
	let fetchError = $state<string | null>(null);
	let busy = $state(false);
	let rows = $state<Row[] | null>(null);

	// Re-applies `initialTargetLang` each time the modal opens, not just on first mount — the
	// caller (ConceptForm, auto-translate-voc follow-up) sets it to the active language tab right
	// before reopening, so re-reading it here is what makes that prefill show up on every open.
	$effect(() => {
		if (!isOpen || !initialTargetLang) return;
		targetChoice = isCommonTag(initialTargetLang) ? initialTargetLang : OTHER;
		customLang = isCommonTag(initialTargetLang) ? '' : initialTargetLang;
	});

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
		if (lang === sourceLang) {
			langError = "Choose a language other than the concept's own";
			return;
		}
		langError = null;
		fetchError = null;
		rows = null;
		const items: TranslationRequestItem[] = [];
		if (sourcePref?.text.trim()) items.push({ id: 'prefLabel', text: sourcePref.text });
		if (sourceDef?.text.trim()) items.push({ id: 'definition', text: sourceDef.text });
		if (items.length === 0) {
			fetchError = 'This concept has no preferred label or definition to translate.';
			return;
		}
		busy = true;
		try {
			const results = await translateTexts(fetchFn, items, sourceLang, lang);
			const byId = new Map(results.map((r) => [r.id, r.text]));
			rows = items.map((it) => {
				const field = it.id as TranslatableField;
				const suggestion = byId.get(it.id) ?? '';
				return {
					field,
					label: field === 'prefLabel' ? 'Preferred label' : 'Definition',
					existing: textIn(field === 'prefLabel' ? concept.prefLabels : concept.definitions, lang),
					suggestion,
					edited: suggestion,
					status: 'pending'
				};
			});
		} catch (e) {
			fetchError = e instanceof Error ? e.message : 'Translation failed';
		} finally {
			busy = false;
		}
	}

	async function accept(row: Row) {
		const text = row.edited.trim();
		if (!text) return;
		busy = true;
		fetchError = null;
		try {
			await onAccept(row.field, targetLang, text);
			row.status = 'accepted';
		} catch (e) {
			fetchError = e instanceof Error ? e.message : 'Saving the translation failed';
		} finally {
			busy = false;
		}
	}

	function discard(row: Row) {
		row.status = 'discarded';
	}
</script>

<Modal {isOpen} title="Translate {conceptTitle(concept)}" onClose={close} maxWidth="640px">
	<label>
		Target language
		<select bind:value={targetChoice}>
			<option value="">(choose)</option>
			{#each availableLangs as code (code)}<option value={code}>{code}</option>{/each}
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
	{#if rows}
		{#each rows as row (row.field)}
			<div class="row">
				<h4>{row.label}</h4>
				{#if row.existing}<p class="existing">Existing ({targetLang}): {row.existing}</p>{/if}
				{#if row.status === 'pending'}
					<textarea rows="2" aria-label="Suggested {row.label}" bind:value={row.edited}></textarea>
					<div class="row-actions">
						<button type="button" disabled={busy} onclick={() => accept(row)}>Accept</button>
						<button type="button" class="secondary" disabled={busy} onclick={() => discard(row)}>Discard</button>
					</div>
				{:else if row.status === 'accepted'}
					<p class="done">Accepted: {row.edited}</p>
				{:else}
					<p class="done">Discarded</p>
				{/if}
			</div>
		{/each}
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

	.row {
		margin-top: 1rem;
		padding-top: 0.75rem;
		border-top: 1px solid var(--color-border);
	}

	.row h4 {
		margin: 0 0 0.3rem;
		font-size: 0.9rem;
	}

	.existing {
		font-size: 0.85rem;
		color: var(--color-text-muted);
		margin: 0 0 0.4rem;
	}

	.done {
		font-size: 0.85rem;
		color: var(--color-text-muted);
	}

	.row-actions {
		display: flex;
		gap: 0.5rem;
		margin-top: 0.5rem;
	}

	.error {
		color: var(--color-error);
		font-size: 0.85rem;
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
