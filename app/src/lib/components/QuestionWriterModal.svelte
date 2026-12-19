<script lang="ts">
	/** The "Suggest questions" assist action (competency-question-assistant STORY-011): the editor
	 *  describes a use case/capability, gets three alternative atomic competency questions grounded in
	 *  the already-checked elements, edits and applies the one they like into the form's own `question`
	 *  state — never written to GraphDB from here. Modeled directly on `ConceptWriterModal.svelte`'s
	 *  `Modal`/busy/error/candidates shape, but with a free-text use case/capability textarea instead of
	 *  a short "what should change" box, and a synchronous `onApply` since there is no save to await. */
	import Modal from './Modal.svelte';
	import { generateCompetencyQuestions } from '#lib/services/question-writer.js';
	import { buildQuestionsContext, type GroundingElement } from '#lib/services/question-writer-context.js';

	/** The free-text use case/capability description's character budget — STORY-004's dedicated,
	 *  longer-than-`conceptwriter`'s `MaxInstructionsChars` (4000, not 2000). */
	const MAX_USE_CASE_CHARS = 4000;

	interface Props {
		isOpen: boolean;
		/** The form's currently-checked elements, resolved to `GroundingElement[]` by the caller. */
		elements: GroundingElement[];
		/** Fills the form's own `question` state; no GraphDB write happens here. */
		onApply: (text: string) => void;
		onClose: () => void;
		/** Injected for tests; defaults to the global `fetch`. */
		fetchFn?: typeof fetch;
	}

	let { isOpen, elements, onApply, onClose, fetchFn = fetch }: Props = $props();

	let useCaseText = $state('');
	let candidates = $state<string[] | null>(null);
	let busy = $state(false);
	let error = $state<string | null>(null);

	function reset() {
		useCaseText = '';
		candidates = null;
		error = null;
	}

	// Every reopen (isOpen false→true) starts from a clean slate, mirroring ConceptWriterModal's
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
			const context = buildQuestionsContext(elements);
			const result = await generateCompetencyQuestions(fetchFn, context, useCaseText);
			candidates = [...result];
		} catch (e) {
			error = e instanceof Error ? e.message : 'Generating alternatives failed';
		} finally {
			busy = false;
		}
	}

	function apply(index: number) {
		if (!candidates) return;
		const text = candidates[index].trim();
		if (!text) return;
		onApply(text);
		close();
	}
</script>

<Modal {isOpen} title="Suggest questions" onClose={close} maxWidth="640px">
	<label>
		What's the use case or capability this question should check?
		<textarea rows="4" maxlength={MAX_USE_CASE_CHARS} disabled={busy} bind:value={useCaseText}></textarea>
		<span class="hint">{useCaseText.length}/{MAX_USE_CASE_CHARS}</span>
	</label>
	<button type="button" disabled={busy} onclick={generate}>
		{busy ? 'Generating…' : candidates ? 'Regenerate' : 'Generate'}
	</button>
	{#if error}
		<p class="error" role="alert">{error}</p>
	{/if}
	{#if candidates}
		{#each candidates as _, i (i)}
			<div class="row">
				<textarea rows="2" aria-label="Alternative question {i + 1}" disabled={busy} bind:value={candidates[i]}></textarea>
				<button type="button" disabled={busy} onclick={() => apply(i)}>Apply</button>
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

	.hint {
		align-self: flex-end;
		font-size: 0.75rem;
		opacity: 0.7;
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
