<script lang="ts">
	import type { ConstraintSummary } from '#lib/services/constraint-summary.js';

	interface Props {
		summary: ConstraintSummary;
	}
	let { summary }: Props = $props();
</script>

<section class="summary" aria-label="Constraint summary">
	<h4>Constraint summary</h4>
	{#if summary.name}<p class="hint-name">{summary.name}</p>{/if}
	<p class="sentence">{summary.sentence}</p>
	{#if summary.description}<p class="description">{summary.description}</p>{/if}
	{#if summary.unsupported.length}
		<p class="other-title">Other constructs on this shape (kept as written):</p>
		<ul>
			{#each summary.unsupported as line (line)}
				<li><code>{line}</code></li>
			{/each}
		</ul>
	{/if}
</section>

<style>
	.summary {
		border: 1px solid var(--color-border);
		border-radius: 6px;
		padding: 0.5rem 0.75rem;
		font-size: 0.85rem;
		color: var(--color-text);
	}
	h4 {
		margin: 0 0 0.25rem;
		font-size: 0.8rem;
		color: var(--color-text-muted);
	}
	p {
		margin: 0.15rem 0;
	}
	.hint-name {
		font-weight: 600;
	}
	.description,
	.other-title {
		color: var(--color-text-muted);
	}
	ul {
		margin: 0.15rem 0 0;
		padding-left: 1.1rem;
	}
</style>
