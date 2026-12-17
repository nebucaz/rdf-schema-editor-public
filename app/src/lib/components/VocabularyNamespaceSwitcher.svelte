<script lang="ts">
	/** Shared namespace switcher (STORY-634): lists every namespace marked `rse:vocabularyNamespace true`
	 *  and lets the user pick which one is active. Used by `/vocabulary` and, from STORY-635 on, by
	 *  `/taxonomy` — a controlled component, so each page owns where the active selection lives (its own
	 *  `?ns=` URL state) and just passes it down. */
	import type { FetchedNamespace } from '#lib/services/sparql-connector.js';

	interface Props {
		namespaces: FetchedNamespace[];
		active: string | null;
		onSelect: (baseIri: string) => void;
	}

	let { namespaces, active, onSelect }: Props = $props();
</script>

<label class="switcher">
	Vocabulary
	<select value={active} onchange={(e) => onSelect(e.currentTarget.value)}>
		{#each namespaces as ns (ns.baseIri)}
			<option value={ns.baseIri}>{ns.prefix || ns.baseIri}</option>
		{/each}
	</select>
</label>

<style>
	.switcher {
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
		font-size: 0.8rem;
		color: var(--color-text-muted);
	}

	select {
		font-size: 0.9rem;
		color: var(--color-text);
		background: var(--color-bg);
		border: 1px solid var(--color-border);
		border-radius: 6px;
		padding: 0.4rem 0.55rem;
	}
</style>
