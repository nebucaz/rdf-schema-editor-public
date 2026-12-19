<script lang="ts">
	/** The "Draft the query" assist action (competency-question-assistant STORY-012): grounded in the
	 *  question's already-chosen elements' real IRIs, drafts **one** SPARQL candidate (not three —
	 *  `GenerateQuery` returns a single draft), flags any IRI it still invented with a non-blocking
	 *  warning, and applies the (possibly edited) candidate into the form's own `sparqlText` state —
	 *  never written to GraphDB from here, and never executed. Modeled on `QuestionWriterModal`'s
	 *  `Modal`/busy/error shape, but for one editable candidate instead of three. */
	import Modal from './Modal.svelte';
	import { generateCompetencyQuestionQuery } from '#lib/services/question-writer.js';
	import { findUnknownIris } from '#lib/services/sparql-iri-check.js';

	interface Props {
		isOpen: boolean;
		/** Built by the caller via `buildQueryContext` (STORY-008). */
		context: string;
		/** The checked elements' real IRIs, for the warning check. */
		knownIris: string[];
		/** Fills the form's own `sparqlText` state; no GraphDB write happens here. */
		onApply: (text: string) => void;
		onClose: () => void;
		/** Injected for tests; defaults to the global `fetch`. */
		fetchFn?: typeof fetch;
	}

	let { isOpen, context, knownIris, onApply, onClose, fetchFn = fetch }: Props = $props();

	let candidate = $state<string | null>(null);
	let busy = $state(false);
	let error = $state<string | null>(null);

	const unknownIris = $derived(candidate === null ? [] : findUnknownIris(candidate, knownIris));

	function reset() {
		candidate = null;
		error = null;
	}

	// Every reopen (isOpen false→true) starts from a clean slate, mirroring QuestionWriterModal's
	// reset()-on-reopen pattern.
	$effect(() => {
		if (isOpen) reset();
	});

	function close() {
		reset();
		onClose();
	}

	async function generate() {
		error = null;
		busy = true;
		try {
			candidate = await generateCompetencyQuestionQuery(fetchFn, context);
		} catch (e) {
			error = e instanceof Error ? e.message : 'Generating the query failed';
		} finally {
			busy = false;
		}
	}

	function apply() {
		if (candidate === null) return;
		const text = candidate.trim();
		if (!text) return;
		onApply(text);
		close();
	}
</script>

<Modal {isOpen} title="Draft the query" onClose={close} maxWidth="640px">
	<button type="button" disabled={busy} onclick={generate}>
		{busy ? 'Generating…' : candidate === null ? 'Generate' : 'Regenerate'}
	</button>
	{#if error}
		<p class="error" role="alert">{error}</p>
	{/if}
	{#if candidate !== null}
		<div class="row">
			<textarea rows="6" class="mono" aria-label="Drafted SPARQL query" disabled={busy} bind:value={candidate}></textarea>
			{#if unknownIris.length > 0}
				<p class="warning" role="status">
					This query mentions an IRI not in your selected elements: {unknownIris.join(', ')}
				</p>
			{/if}
			<button type="button" disabled={busy} onclick={apply}>Apply</button>
		</div>
	{/if}
</Modal>

<style>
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

	.mono {
		font-family: monospace;
	}

	.row {
		margin-top: 1rem;
		padding-top: 0.75rem;
		border-top: 1px solid var(--color-border);
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}

	.error {
		color: var(--color-error);
		font-size: 0.85rem;
	}

	.warning {
		color: var(--color-warning);
		font-size: 0.82rem;
		margin: 0;
	}

	button {
		padding: 0.4rem 0.9rem;
		border-radius: 6px;
		font-size: 0.88rem;
		background: var(--color-accent);
		color: #fff;
		align-self: flex-start;
	}

	button:disabled {
		opacity: 0.6;
		cursor: default;
	}
</style>
