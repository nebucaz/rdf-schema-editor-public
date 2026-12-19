<script lang="ts">
	/** The "AI-assisted definition" action (ai-writer STORY-008): the editor describes what the
	 *  Definition field should say, gets three alternatives grounded in the already-built context
	 *  (STORY-006's output, supplied by the caller), edits and applies the one they like — or
	 *  regenerates with new instructions, or cancels without changing anything. Modeled directly on
	 *  `TranslateConceptModal.svelte`'s `Modal` wrapper and busy/error shape, but for one field's
	 *  three whole-definition alternatives instead of a per-field translated-value row: applying ends
	 *  the modal immediately, since only one alternative can ever be chosen for the one open field. */
	import Modal from './Modal.svelte';
	import { generateConceptDefinitions } from '#lib/services/concept-writer.js';

	interface Props {
		isOpen: boolean;
		/** STORY-006's output, built by the caller. */
		context: string;
		/** Shown read-only for reference, like `TranslateConceptModal`'s "Existing" line. */
		currentDefinition: string;
		onApply: (text: string) => Promise<void>;
		onClose: () => void;
		/** Injected for tests; defaults to the global `fetch`. */
		fetchFn?: typeof fetch;
	}

	let { isOpen, context, currentDefinition, onApply, onClose, fetchFn = fetch }: Props = $props();

	let instructions = $state('');
	let candidates = $state<string[] | null>(null);
	let busy = $state(false);
	let error = $state<string | null>(null);

	function reset() {
		instructions = '';
		candidates = null;
		error = null;
	}

	// Every reopen (isOpen false→true) starts from a clean slate, mirroring TranslateConceptModal's
	// reset()-on-close pattern — this fires on the transition, not on every render while open, since
	// the effect only reads `isOpen`.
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
			const result = await generateConceptDefinitions(fetchFn, context, instructions);
			candidates = [...result];
		} catch (e) {
			error = e instanceof Error ? e.message : 'Generating alternatives failed';
		} finally {
			busy = false;
		}
	}

	async function apply(index: number) {
		if (!candidates) return;
		const text = candidates[index].trim();
		if (!text) return;
		busy = true;
		error = null;
		try {
			await onApply(text);
			close();
		} catch (e) {
			error = e instanceof Error ? e.message : 'Saving the definition failed';
		} finally {
			busy = false;
		}
	}
</script>

<Modal {isOpen} title="AI-assisted definition" onClose={close} maxWidth="640px">
	{#if currentDefinition.trim()}
		<p class="existing">Current definition: {currentDefinition}</p>
	{/if}
	<label>
		What should the definition say, or what should change?
		<textarea rows="3" disabled={busy} bind:value={instructions}></textarea>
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
				<textarea rows="3" aria-label="Alternative definition {i + 1}" disabled={busy} bind:value={candidates[i]}></textarea>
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

	.existing {
		font-size: 0.85rem;
		color: var(--color-text-muted);
		margin: 0 0 0.75rem;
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
