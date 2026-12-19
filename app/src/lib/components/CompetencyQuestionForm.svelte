<script lang="ts">
	/** Add/edit form for one competency question (ontology-pipeline STORY-317). Validation is the pure
	 *  `validateCompetencyQuestion`; messages show once the user has tried to save. */
	import {
		validateCompetencyQuestion,
		type CompetencyQuestion,
		type CompetencyQuestionDraft,
		type ExpectedResult
	} from '#lib/services/competency-question.js';
	import type { AiAssistMark } from '#lib/services/ai-assist-mark.js';
	import { buildQueryContext, resolveGroundingElements } from '#lib/services/question-writer-context.js';
	import { utcTimestamp } from '#lib/services/scheme-metadata.js';
	import { QUESTION_WRITER_ENABLED } from '#lib/config.js';
	import QuestionWriterModal from './QuestionWriterModal.svelte';
	import QueryWriterModal from './QueryWriterModal.svelte';

	interface NamedIri {
		iri: string;
		label: string;
	}

	interface ElementOption extends NamedIri {
		namespaceBaseIri: string;
	}

	interface Props {
		initial?: CompetencyQuestion;
		/** Classes, properties and (STORY-003) vocabulary concepts the question can be linked to —
		 *  each label carrying a `(class)`/`(attribute)`/`(relation)`/`(concept)` suffix. */
		elements: ElementOption[];
		/** Every namespace, named by its prefix, for the elements picker's namespace filter (a
		 *  follow-up to competency-question-assistant: the picker can otherwise list classes,
		 *  properties and concepts from every namespace in the repository at once). */
		namespaces?: NamedIri[];
		savedQueries: NamedIri[];
		/** A checked concept's definition, keyed by IRI, for the assist actions' grounding context
		 *  (STORY-011/012); absent for classes/properties and for a concept with none. */
		conceptDefinitions?: Record<string, string>;
		onSave: (draft: CompetencyQuestionDraft) => Promise<void>;
		onCancel: () => void;
		/** Whether the backend has a question-writer provider configured (STORY-007); the assist
		 *  triggers are disabled, not hidden, when false. */
		questionWriterEnabled?: boolean;
	}

	let {
		initial,
		elements,
		namespaces = [],
		savedQueries,
		conceptDefinitions = {},
		onSave,
		onCancel,
		questionWriterEnabled = QUESTION_WRITER_ENABLED
	}: Props = $props();

	/** Never names the actual backend provider to the browser — same reasoning as
	 *  `AI_WRITER_PROVENANCE_PROVIDER` (ai-writer STORY-009). */
	const QUESTION_WRITER_PROVENANCE_PROVIDER = 'AI-assisted question';

	type ExpectedKey = 'rows' | 'ask-true' | 'ask-false' | 'values';

	function keyOf(e: ExpectedResult | undefined): ExpectedKey {
		if (!e || e.kind === 'minRows') return 'rows';
		if (e.kind === 'values') return 'values';
		return e.value ? 'ask-true' : 'ask-false';
	}

	// The form edits a copy: `initial` seeds it once and later prop changes do not overwrite the input.
	/* svelte-ignore state_referenced_locally */
	let question = $state(initial?.question ?? '');
	/* svelte-ignore state_referenced_locally */
	let expectedKey = $state<ExpectedKey>(keyOf(initial?.expected));
	/* svelte-ignore state_referenced_locally */
	let minRows = $state(initial?.expected.kind === 'minRows' ? String(initial.expected.count) : '1');
	/* svelte-ignore state_referenced_locally */
	let valuesText = $state(initial?.expected.kind === 'values' ? initial.expected.values.join('\n') : '');
	/* svelte-ignore state_referenced_locally */
	let sourceKind = $state<'sparql' | 'saved'>(initial?.query.kind ?? 'sparql');
	/* svelte-ignore state_referenced_locally */
	let sparqlText = $state(initial?.query.kind === 'sparql' ? initial.query.text : '');
	/* svelte-ignore state_referenced_locally */
	let savedIri = $state(initial?.query.kind === 'saved' ? initial.query.iri : '');
	/* svelte-ignore state_referenced_locally */
	let linked = $state<string[]>([...(initial?.linkedElements ?? [])]);
	/** Narrows the elements picker's checkbox grid; `''` = All. Filtering is display-only — a
	 *  checked element stays in `linked` even while its namespace is filtered out of view. */
	let namespaceFilter = $state('');
	/* svelte-ignore state_referenced_locally */
	let owner = $state(initial?.owner ?? '');
	/* svelte-ignore state_referenced_locally */
	let lastReviewed = $state(initial?.lastReviewed ?? '');

	let attempted = $state(false);
	let saving = $state(false);
	let saveError = $state<string | null>(null);

	/** A pending, unsaved AI-assist mark for the Question field (competency-question-assistant
	 *  STORY-011), recorded by `applyQuestion` and cleared by any further manual edit to the textarea
	 *  — mirrors `ConceptForm`'s clear-on-edit behavior at the form-state level. */
	let questionAiAssist = $state<{ provider: string; at: string } | null>(null);
	let showQuestionWriter = $state(false);
	/** The same pending-mark shape as `questionAiAssist`, for the SPARQL field (STORY-012). */
	let queryAiAssist = $state<{ provider: string; at: string } | null>(null);
	let showQueryWriter = $state(false);
	let queryWriterContext = $state('');

	/** The form's currently-checked elements resolved into the assist actions' `GroundingElement[]`
	 *  shape, shared between "Suggest questions" and (STORY-012) "Draft the query". */
	const groundingElements = $derived(resolveGroundingElements(linked, elements, conceptDefinitions));

	/** Every namespace actually present among `elements`, named by `namespaces`' prefix (falling
	 *  back to the raw base IRI if a namespace isn't in that list), sorted by label. A dropdown
	 *  option only when there's more than one — otherwise filtering has nothing to narrow. */
	const namespaceOptions = $derived(
		[...new Set(elements.map((e) => e.namespaceBaseIri))]
			.map((iri) => ({ iri, label: namespaces.find((n) => n.iri === iri)?.label ?? iri }))
			.sort((a, b) => a.label.localeCompare(b.label))
	);
	/** The checkbox grid's rows: `elements` narrowed by `namespaceFilter`, display-only — an
	 *  already-checked element stays in `linked` even while hidden here. */
	const visibleElements = $derived(namespaceFilter === '' ? elements : elements.filter((e) => e.namespaceBaseIri === namespaceFilter));

	const aiAssistMarks = $derived<AiAssistMark[]>([
		...(questionAiAssist ? [{ field: 'question', lang: '', ...questionAiAssist }] : []),
		...(queryAiAssist ? [{ field: 'query', lang: '', ...queryAiAssist }] : [])
	]);

	const draft = $derived<CompetencyQuestionDraft>({
		question: question.trim(),
		expected:
			expectedKey === 'rows'
				? { kind: 'minRows', count: Number(minRows) }
				: expectedKey === 'values'
					? { kind: 'values', values: valuesText.split('\n').map((v) => v.trim()).filter(Boolean) }
					: { kind: 'ask', value: expectedKey === 'ask-true' },
		query: sourceKind === 'saved' ? { kind: 'saved', iri: savedIri } : { kind: 'sparql', text: sparqlText },
		linkedElements: linked,
		owner: owner.trim(),
		lastReviewed,
		...(aiAssistMarks.length > 0 ? { aiAssistMarks } : {})
	});
	const errors = $derived(validateCompetencyQuestion(draft));

	function toggle(iri: string) {
		linked = linked.includes(iri) ? linked.filter((i) => i !== iri) : [...linked, iri];
	}

	function applyQuestion(text: string) {
		question = text;
		questionAiAssist = { provider: QUESTION_WRITER_PROVENANCE_PROVIDER, at: utcTimestamp() };
	}

	/** Context for "Draft the query" (STORY-012): the question text, the chosen expected-result
	 *  shape, and the same checked elements' real IRIs — built fresh each time the modal opens, so an
	 *  edit to the question or the picker after a previous draft is reflected. */
	function openQueryWriter() {
		queryWriterContext = buildQueryContext({ question: question.trim(), expected: draft.expected, elements: groundingElements });
		showQueryWriter = true;
	}

	function applyQuery(text: string) {
		sparqlText = text;
		queryAiAssist = { provider: QUESTION_WRITER_PROVENANCE_PROVIDER, at: utcTimestamp() };
	}

	function clearQueryMark() {
		queryAiAssist = null;
	}

	function clearQuestionMark() {
		questionAiAssist = null;
	}

	async function submit(event: Event) {
		event.preventDefault();
		attempted = true;
		saveError = null;
		if (errors.length > 0 || saving) return;
		saving = true;
		try {
			await onSave(draft);
		} catch (e) {
			saveError = e instanceof Error ? e.message : 'Failed to save the question';
		} finally {
			saving = false;
		}
	}
</script>

<form class="cq-form" novalidate onsubmit={submit} data-testid="competency-question-form">
	<fieldset>
		<legend>Linked classes and properties</legend>
		<p class="hint">Check at least one element here before drafting the question or its SPARQL query below.</p>
		{#if namespaceOptions.length > 1}
			<label class="namespace-filter">
				Namespace
				<select bind:value={namespaceFilter}>
					<option value="">All</option>
					{#each namespaceOptions as ns (ns.iri)}
						<option value={ns.iri}>{ns.label}</option>
					{/each}
				</select>
			</label>
		{/if}
		<div class="elements">
			{#each visibleElements as el (el.iri)}
				<label class="check">
					<input type="checkbox" checked={linked.includes(el.iri)} onchange={() => toggle(el.iri)} />
					{el.label}
				</label>
			{/each}
		</div>
	</fieldset>

	<div class="field">
		<div class="field-label-row">
			<label for="cq-question">Question</label>
			<button
				type="button"
				class="ai-assist-button"
				title={questionWriterEnabled ? 'Suggest questions' : 'AI assist is not configured'}
				disabled={!questionWriterEnabled}
				onclick={() => (showQuestionWriter = true)}
			>
				<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z"/></svg>
				Suggest questions
			</button>
		</div>
		<textarea id="cq-question" rows="2" bind:value={question} oninput={clearQuestionMark}></textarea>
	</div>

	<label>
		Expected result
		<select bind:value={expectedKey}>
			<option value="rows">At least N rows</option>
			<option value="ask-true">ASK is true</option>
			<option value="ask-false">ASK is false</option>
			<option value="values">Rows contain these values</option>
		</select>
	</label>
	{#if expectedKey === 'rows'}
		<label>
			Minimum rows
			<input type="number" min="1" step="1" bind:value={minRows} />
		</label>
	{:else if expectedKey === 'values'}
		<label>
			Expected values (one per line)
			<textarea rows="3" bind:value={valuesText}></textarea>
		</label>
	{/if}

	<label>
		Query source
		<select bind:value={sourceKind}>
			<option value="sparql">Own SPARQL</option>
			<option value="saved">Saved query</option>
		</select>
	</label>
	{#if sourceKind === 'sparql'}
		<div class="field">
			<div class="field-label-row">
				<label for="cq-sparql">SPARQL query</label>
				<button
					type="button"
					class="ai-assist-button"
					title={!questionWriterEnabled ? 'AI assist is not configured' : linked.length === 0 ? 'Check at least one element first' : 'Draft the query'}
					disabled={!questionWriterEnabled || linked.length === 0}
					onclick={openQueryWriter}
				>
					<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z"/></svg>
					Draft the query
				</button>
			</div>
			<textarea id="cq-sparql" rows="5" class="mono" bind:value={sparqlText} oninput={clearQueryMark}></textarea>
		</div>
	{:else}
		<label>
			Saved query
			<select bind:value={savedIri}>
				<option value="">Choose…</option>
				{#each savedQueries as sq (sq.iri)}
					<option value={sq.iri}>{sq.label}</option>
				{/each}
			</select>
		</label>
	{/if}

	<label>
		Owner
		<input bind:value={owner} />
	</label>
	<label>
		Last reviewed
		<input type="date" bind:value={lastReviewed} />
	</label>

	{#if attempted && errors.length > 0}
		<ul class="errors" data-testid="cq-errors">
			{#each errors as message (message)}
				<li>{message}</li>
			{/each}
		</ul>
	{/if}
	{#if saveError}
		<p class="errors" role="alert">{saveError}</p>
	{/if}

	<div class="buttons">
		<button type="button" class="secondary" onclick={onCancel} disabled={saving}>Cancel</button>
		<button type="submit" class="primary" disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
	</div>
</form>

<QuestionWriterModal
	isOpen={showQuestionWriter}
	elements={groundingElements}
	onApply={applyQuestion}
	onClose={() => (showQuestionWriter = false)}
/>

<QueryWriterModal
	isOpen={showQueryWriter}
	context={queryWriterContext}
	knownIris={groundingElements.map((e) => e.iri)}
	onApply={applyQuery}
	onClose={() => (showQueryWriter = false)}
/>

<style>
	.cq-form {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
	}
	label {
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
		font-size: 0.85rem;
	}
	.field {
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
	}
	.field-label-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.3rem;
	}
	.field-label-row label {
		font-size: 0.85rem;
	}
	.ai-assist-button {
		margin-left: auto;
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		background: transparent;
		border: 1px solid var(--color-border);
		color: var(--color-text);
		cursor: pointer;
		padding: 3px 8px;
		border-radius: 4px;
		font-size: 0.78rem;
	}
	.ai-assist-button:hover:not(:disabled) {
		background: var(--color-hover);
	}
	.ai-assist-button:disabled {
		opacity: 0.5;
		cursor: default;
	}
	input,
	textarea,
	select {
		padding: 0.4rem 0.5rem;
		border: 1px solid var(--color-border);
		border-radius: 6px;
		background: var(--color-bg);
		color: var(--color-text);
		font: inherit;
	}
	.mono {
		font-family: monospace;
	}
	fieldset {
		border: 1px solid var(--color-border);
		border-radius: 6px;
		font-size: 0.85rem;
	}
	.hint {
		margin: 0 0 0.5rem;
		font-size: 0.8rem;
		opacity: 0.7;
	}
	.namespace-filter {
		margin-bottom: 0.5rem;
		max-width: 12rem;
	}
	.elements {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(12rem, 1fr));
		gap: 0.25rem;
		max-height: 10rem;
		overflow-y: auto;
	}
	.check {
		flex-direction: row;
		align-items: center;
		gap: 0.4rem;
	}
	.errors {
		margin: 0;
		padding-left: 1.2rem;
		color: var(--color-error);
		font-size: 0.85rem;
	}
	.buttons {
		display: flex;
		justify-content: flex-end;
		gap: 0.5rem;
	}
	.buttons button {
		padding: 0.5rem 1rem;
		border-radius: 6px;
		font-size: 0.9rem;
	}
	.buttons .primary {
		border: 1px solid var(--color-accent);
		background: var(--color-accent);
		color: #fff;
	}
	.buttons .primary:hover:not(:disabled) {
		background: var(--color-accent-hover);
	}
	.buttons .secondary {
		background: transparent;
		border: 1px solid var(--color-border);
		color: var(--color-text);
	}
	.buttons .secondary:hover:not(:disabled) {
		background: var(--color-hover);
	}
	.buttons button:disabled {
		opacity: 0.6;
		cursor: default;
	}
</style>
