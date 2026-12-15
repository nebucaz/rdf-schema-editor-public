<script lang="ts">
	/** Content of the "Move to namespace…" dialog (move-concept STORY-654); hosted in a `Modal` by the
	 *  Vocabulary page. Pick the target namespace, read what follows the concept there, then move it.
	 *  Nothing is written until Move; `incomingReferences`/`classes`/`conceptPropertyIris` are read once
	 *  when the dialog opens (the page's job, like `MergeConceptDialog`'s pre-fetched `classLinks`). */
	import { planMoveConcept, type IncomingReference, type MovePlan } from '#lib/services/concept-move.js';
	import { conceptTitle, type Concept } from '#lib/services/skos-concept.js';
	import type { SkosCollection } from '#lib/services/skos-collection.js';
	import type { FetchedNamespace } from '#lib/services/sparql-connector.js';

	interface Props {
		concept: Concept;
		concepts: Concept[];
		/** Every class with a label, to display a retargeted `rse:definedByConcept` link. */
		classes: { iri: string; label: string }[];
		conceptPropertyIris: string[];
		collections: SkosCollection[];
		/** `fetchIncomingReferences(concept.iri)`, read once when the dialog opens. */
		incomingReferences: IncomingReference[];
		currentNamespaceBaseIri: string;
		/** Every namespace flagged `rse:vocabularyNamespace true`; this dialog excludes the concept's own. */
		namespaces: FetchedNamespace[];
		onConfirm: (plan: MovePlan) => Promise<void>;
		onCancel: () => void;
	}

	let { concept, concepts, classes, conceptPropertyIris, collections, incomingReferences, currentNamespaceBaseIri, namespaces, onConfirm, onCancel }: Props = $props();

	const targets = $derived(namespaces.filter((n) => n.vocabulary && n.baseIri !== currentNamespaceBaseIri));
	let target = $state('');
	let busy = $state(false);
	let error = $state<string | null>(null);

	$effect(() => {
		if (!targets.some((n) => n.baseIri === target)) target = targets[0]?.baseIri ?? '';
	});

	const plan = $derived(
		target
			? planMoveConcept({
					concepts,
					classes,
					conceptPropertyIris,
					collections,
					incomingReferences,
					concept: concept.iri,
					currentNamespaceBaseIri,
					targetNamespaceBaseIri: target,
					vocabularyNamespaces: namespaces.filter((n) => n.vocabulary).map((n) => n.baseIri)
				})
			: null
	);
	const ready = $derived(plan !== null && plan.error === null);

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (!plan || !ready) return;
		busy = true;
		error = null;
		try {
			await onConfirm(plan);
		} catch (e) {
			error = e instanceof Error ? e.message : 'Something went wrong';
		} finally {
			busy = false;
		}
	}
</script>

<form onsubmit={submit}>
	<p>
		Move <strong>{conceptTitle(concept)}</strong> to another vocabulary namespace. It gets a new IRI there;
		every class link, property value, related concept and collection membership that points at it follows automatically.
	</p>

	{#if targets.length === 0}
		<p class="muted">No other vocabulary namespace exists to move this concept to.</p>
	{:else}
		<label>
			Move to namespace
			<select bind:value={target}>
				{#each targets as n (n.baseIri)}
					<option value={n.baseIri}>{n.prefix || n.baseIri}</option>
				{/each}
			</select>
		</label>

		{#if plan?.error}
			<p class="error" role="alert">{plan.error}</p>
		{:else if plan}
			<p class="muted">New IRI: <code>{plan.newIri}</code></p>
			{#each plan.warnings as w (w)}
				<p class="warning" role="status">{w}</p>
			{/each}
			<h4>What moves with it</h4>
			{#if plan.moves.length}
				<ul aria-label="What moves">
					{#each plan.moves as m (m)}
						<li>{m}</li>
					{/each}
				</ul>
			{:else}
				<p class="muted">Nothing else references this concept.</p>
			{/if}
		{/if}

		<p class="caveat" role="note">
			Saved Workbench queries or reports that filter on this concept are not updated by this move and may need manual follow-up.
		</p>
	{/if}

	{#if error}
		<p class="error" role="alert">{error}</p>
	{/if}
	<div class="actions">
		<button type="button" class="secondary" onclick={onCancel} disabled={busy}>Cancel</button>
		{#if targets.length > 0}
			<button type="submit" class="primary" disabled={busy || !ready}>Move</button>
		{/if}
	</div>
</form>

<style>
	form {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
	}
	p,
	ul {
		margin: 0;
		font-size: 0.9rem;
	}
	ul {
		padding-left: 1.25rem;
	}
	h4 {
		margin: 0.25rem 0 0;
		font-size: 0.9rem;
	}
	label {
		display: flex;
		flex-direction: column;
		gap: 0.3rem;
		font-size: 0.85rem;
		color: var(--color-text-muted);
	}
	select {
		font-size: 0.95rem;
		color: var(--color-text);
		background: var(--color-bg);
		border: 1px solid var(--color-border);
		border-radius: 6px;
		padding: 0.5rem 0.65rem;
	}
	.muted {
		color: var(--color-text-muted);
	}
	.caveat {
		color: var(--color-text-muted);
		font-style: italic;
	}
	.warning {
		color: var(--color-warning);
		background: var(--color-warning-bg);
		padding: 0.4rem 0.6rem;
		border-radius: 6px;
	}
	.error {
		color: var(--color-error);
	}
	.actions {
		display: flex;
		justify-content: flex-end;
		gap: 0.5rem;
	}
	button {
		padding: 0.45rem 0.9rem;
		border-radius: 6px;
		border: 1px solid var(--color-border);
		background: var(--color-bg);
		color: var(--color-text);
		cursor: pointer;
	}
	button.primary {
		background: var(--color-accent);
		border-color: var(--color-accent);
		color: #fff;
	}
	button:disabled {
		opacity: 0.55;
		cursor: not-allowed;
	}
</style>
