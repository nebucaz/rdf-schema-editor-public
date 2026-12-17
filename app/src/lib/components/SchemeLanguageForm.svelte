<script lang="ts">
	/** Per-language name/description editor for a concept scheme (ontology-pipeline STORY-621): the
	 *  same tabbed-per-language pattern `ConceptForm.svelte` uses for a concept's labels, scaled down
	 *  to a scheme's two fields. Validation is the pure `validateSchemeLangTexts`. */
	import {
		COMMON_LANG_TAGS,
		isValidLangTag,
		textIn,
		validateSchemeLangTexts,
		type ConceptScheme,
		type LangText
	} from '#lib/services/skos-concept.js';

	interface Props {
		scheme: ConceptScheme;
		onSave: (name: LangText[], description: LangText[]) => Promise<void>;
		/** Replaces the scheme's primary language (auto-translate-voc STORY-680), the deliberate
		 *  "master" language Translate prefers; absent hides the field entirely. */
		onSavePrimaryLanguage?: (lang: string) => Promise<void>;
	}

	let { scheme, onSave, onSavePrimaryLanguage }: Props = $props();

	// Seeded once, like `tabs` below: the scheme's own prop change never overwrites what the user typed.
	/* svelte-ignore state_referenced_locally */
	let primaryLanguage = $state(scheme.primaryLanguage ?? '');
	let primaryError = $state<string | null>(null);
	let primarySaved = $state(false);
	let primaryBusy = $state(false);

	async function savePrimaryLanguage() {
		if (!onSavePrimaryLanguage) return;
		const tag = primaryLanguage.trim().toLowerCase();
		if (tag && !isValidLangTag(tag)) {
			primaryError = `Invalid language tag "${tag}"`;
			primarySaved = false;
			return;
		}
		primaryError = null;
		primarySaved = false;
		primaryBusy = true;
		try {
			await onSavePrimaryLanguage(tag);
			primarySaved = true;
		} catch (e) {
			primaryError = e instanceof Error ? e.message : 'Something went wrong';
		} finally {
			primaryBusy = false;
		}
	}

	interface Tab {
		lang: string;
		name: string;
		description: string;
	}

	function sameLang(a: string, b: string): boolean {
		return a.trim().toLowerCase() === b.trim().toLowerCase();
	}

	function emptyTab(lang: string): Tab {
		return { lang, name: '', description: '' };
	}

	function buildTabs(s: ConceptScheme): Tab[] {
		// The language of the first name leads, because that one is the scheme's primary name.
		const first = s.name.find((v) => v.text.trim())?.lang.trim().toLowerCase();
		const langs = [...new Set([...s.name, ...s.description].filter((v) => v.text.trim()).map((v) => v.lang.trim().toLowerCase()))].sort();
		const ordered = first === undefined ? langs : [first, ...langs.filter((l) => l !== first)];
		if (!ordered.length) return [emptyTab('')];
		return ordered.map((lang) => ({ lang, name: textIn(s.name, lang), description: textIn(s.description, lang) }));
	}

	// The form edits a copy: `scheme` seeds it once and later prop changes do not overwrite the input.
	/* svelte-ignore state_referenced_locally */
	let tabs = $state<Tab[]>(buildTabs(scheme));
	let activeIndex = $state(0);
	let errors = $state<string[]>([]);
	let saveError = $state<string | null>(null);
	let saved = $state(false);
	let busy = $state(false);
	let newLang = $state('');
	let langError = $state<string | null>(null);
	let confirmRemove = $state(false);

	const tab = $derived(tabs[activeIndex]);
	const tabName = (t: Tab) => t.lang || 'No language';
	/** Whether `lang` is the (possibly unsaved) primary language typed above, for marking its tab. */
	const isPrimaryLang = (lang: string) => Boolean(primaryLanguage.trim()) && sameLang(lang, primaryLanguage);

	const single = (text: string, lang: string): LangText[] => (text.trim() ? [{ text: text.trim(), lang }] : []);
	const namesOf = (list: Tab[]): LangText[] => list.flatMap((t) => single(t.name, t.lang.trim()));
	const descriptionsOf = (list: Tab[]): LangText[] => list.flatMap((t) => single(t.description, t.lang.trim()));

	function select(index: number) {
		activeIndex = index;
		confirmRemove = false;
	}

	function onTabKey(event: KeyboardEvent, index: number) {
		const last = tabs.length - 1;
		const next =
			event.key === 'ArrowRight' ? (index === last ? 0 : index + 1)
			: event.key === 'ArrowLeft' ? (index === 0 ? last : index - 1)
			: event.key === 'Home' ? 0
			: event.key === 'End' ? last
			: -1;
		if (next < 0) return;
		event.preventDefault();
		select(next);
		queueMicrotask(() => document.getElementById(`scheme-lang-tab-${next}`)?.focus());
	}

	function addLanguage() {
		const tag = newLang.trim().toLowerCase();
		if (!tag) {
			langError = 'Enter a language tag, for example "de"';
			return;
		}
		if (!isValidLangTag(tag)) {
			langError = `Invalid language tag "${tag}"`;
			return;
		}
		if (tabs.some((t) => sameLang(t.lang, tag))) {
			langError = `Language "${tag}" is already there`;
			return;
		}
		tabs.push(emptyTab(tag));
		langError = null;
		newLang = '';
		select(tabs.length - 1);
	}

	function removeLanguage() {
		tabs.splice(activeIndex, 1);
		confirmRemove = false;
		activeIndex = Math.min(activeIndex, tabs.length - 1);
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const names = namesOf(tabs);
		const descriptions = descriptionsOf(tabs);
		errors = validateSchemeLangTexts(names, descriptions);
		saveError = null;
		saved = false;
		if (errors.length) return;
		busy = true;
		try {
			await onSave(names, descriptions);
			saved = true;
		} catch (e) {
			saveError = e instanceof Error ? e.message : 'Something went wrong';
		} finally {
			busy = false;
		}
	}
</script>

{#if onSavePrimaryLanguage}
	<section class="primary-language">
		<label>
			Primary language
			<input
				type="text"
				list="scheme-lang-form-langs"
				bind:value={primaryLanguage}
				placeholder="e.g. en — the source Translate prefers"
				size="8"
				onkeydown={(e) => {
					if (e.key === 'Enter') {
						e.preventDefault();
						savePrimaryLanguage();
					}
				}}
			/>
		</label>
		<button type="button" class="secondary" disabled={primaryBusy} onclick={savePrimaryLanguage}>
			{primaryBusy ? 'Saving…' : 'Save primary language'}
		</button>
		{#if primaryError}<p class="error" role="alert">{primaryError}</p>{/if}
		{#if primarySaved}<p class="saved" role="status">Primary language saved.</p>{/if}
	</section>
{/if}

<form onsubmit={submit} novalidate>
	<div class="lang-strip" role="tablist" aria-label="Languages">
		{#each tabs as t, i (t.lang)}
			<button
				type="button"
				role="tab"
				id="scheme-lang-tab-{i}"
				class="lang-tab"
				aria-selected={i === activeIndex}
				aria-controls="scheme-lang-panel"
				tabindex={i === activeIndex ? 0 : -1}
				onclick={() => select(i)}
				onkeydown={(e) => onTabKey(e, i)}
			>
				{tabName(t)}{#if isPrimaryLang(t.lang)}<span class="dot primary" title="The primary language"></span>{/if}
			</button>
		{/each}
	</div>
	<div class="add-language">
		<label>
			New language tag
			<input
				type="text"
				list="scheme-lang-form-langs"
				bind:value={newLang}
				placeholder="de"
				size="8"
				onkeydown={(e) => {
					if (e.key === 'Enter') {
						e.preventDefault();
						addLanguage();
					}
				}}
			/>
		</label>
		<datalist id="scheme-lang-form-langs">
			{#each COMMON_LANG_TAGS as code (code)}<option value={code}></option>{/each}
		</datalist>
		<button type="button" class="secondary" onclick={addLanguage}>+ Add language</button>
	</div>
	{#if langError}<p class="error" role="alert">{langError}</p>{/if}

	<div role="tabpanel" id="scheme-lang-panel" aria-labelledby="scheme-lang-tab-{activeIndex}" class="panel">
		<label>
			Name
			<input type="text" bind:value={tabs[activeIndex].name} placeholder="e.g. Business glossary" />
		</label>
		<label>
			Description
			<textarea bind:value={tabs[activeIndex].description} rows="2"></textarea>
		</label>
		{#if confirmRemove}
			<p class="confirm" role="alert">
				Remove {tabName(tab)} and its name and description written in it?
				<button type="button" class="secondary" onclick={removeLanguage}>Remove {tabName(tab)}</button>
				<button type="button" class="secondary" onclick={() => (confirmRemove = false)}>Keep</button>
			</p>
		{:else}
			<button type="button" class="link remove-language" disabled={tabs.length < 2} onclick={() => (confirmRemove = true)}>Remove language</button>
		{/if}
	</div>

	{#each errors as message (message)}
		<p class="error" role="alert">{message}</p>
	{/each}
	{#if saveError}
		<p class="error" role="alert">{saveError}</p>
	{/if}
	{#if saved}
		<p class="saved" role="status">Name and description saved.</p>
	{/if}
	<div class="actions">
		<button type="submit" class="primary" disabled={busy}>{busy ? 'Saving…' : 'Save name'}</button>
	</div>
</form>

<style>
	form {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
	}

	label {
		display: flex;
		flex-direction: column;
		gap: 0.3rem;
		font-size: 0.85rem;
		color: var(--color-text-muted);
	}

	input[type='text'],
	textarea {
		font-size: 0.95rem;
		color: var(--color-text);
		background: var(--color-bg);
		border: 1px solid var(--color-border);
		border-radius: 6px;
		padding: 0.5rem 0.65rem;
	}

	.primary-language {
		display: flex;
		align-items: flex-end;
		gap: 0.5rem;
		flex-wrap: wrap;
		margin-bottom: 1rem;
		padding-bottom: 0.75rem;
		border-bottom: 1px solid var(--color-border);
	}

	.lang-strip {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem;
		border-bottom: 1px solid var(--color-border);
	}

	.lang-tab {
		background: transparent;
		border: 1px solid transparent;
		border-bottom: none;
		border-radius: 6px 6px 0 0;
		color: var(--color-text-muted);
	}

	.lang-tab[aria-selected='true'] {
		border-color: var(--color-border);
		color: var(--color-text);
		font-weight: 600;
	}

	.dot.primary {
		display: inline-block;
		width: 6px;
		height: 6px;
		margin-left: 0.4rem;
		border-radius: 50%;
		background: var(--color-warning);
		vertical-align: middle;
	}

	.add-language {
		display: flex;
		align-items: flex-end;
		gap: 0.5rem;
	}

	.panel {
		display: flex;
		flex-direction: column;
		gap: 0.6rem;
	}

	.remove-language {
		align-self: flex-start;
		margin-left: 0;
	}

	.link {
		background: none;
		border: none;
		color: var(--color-accent);
		text-decoration: underline;
		cursor: pointer;
		padding: 0;
	}

	.error {
		color: var(--color-error);
		font-size: 0.85rem;
	}

	.saved {
		color: var(--color-text-muted);
		font-size: 0.85rem;
	}

	.actions {
		display: flex;
		justify-content: flex-end;
	}

	button {
		padding: 0.5rem 1rem;
		border-radius: 6px;
		font-size: 0.9rem;
	}

	.primary {
		background: var(--color-accent);
		color: #fff;
	}

	.secondary {
		background: transparent;
		border: 1px solid var(--color-border);
		color: var(--color-text);
	}

	button:disabled {
		opacity: 0.6;
		cursor: default;
	}
</style>
