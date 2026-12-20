<script lang="ts">
	import type { ImportedTripleInfo, ImportSummary } from '#lib/services/sparql-connector.js';
	import { extractLocalName } from '#lib/utils/iri.js';

	interface Props {
		summary: ImportSummary;
		/** Namespace list (STORY-037's store), used only to show a readable prefix next to each
		 *  triple's namespace — falls back to the bare base IRI when it isn't in the list (e.g. a
		 *  namespace deleted since). */
		namespaces?: { baseIri: string; prefix: string }[];
	}

	let { summary, namespaces = [] }: Props = $props();

	function namespaceLabel(baseIri: string): string {
		const match = namespaces.find((n) => n.baseIri === baseIri);
		return match ? `${match.prefix} — ${baseIri}` : baseIri;
	}

	function predicateLabel(t: ImportedTripleInfo): string {
		return extractLocalName(t.predicate);
	}
</script>

<div class="import-result">
	<ul class="counts">
		<li><strong>{summary.inserted.length}</strong> triple{summary.inserted.length === 1 ? '' : 's'} inserted</li>
		<li><strong>{summary.duplicates.length}</strong> skipped as duplicate{summary.duplicates.length === 1 ? '' : 's'}</li>
		<li><strong>{summary.conflicts.length}</strong> skipped due to conflict{summary.conflicts.length === 1 ? '' : 's'}</li>
	</ul>

	<p class="hint">
		Every subject keeps the exact IRI it had in the source file — importing never rewrites it,
		even when that IRI belongs to a different namespace (or none the editor knows about). The
		namespace named below each row is only where the triple's named graphs live, not necessarily
		a prefix of the subject's own IRI.
	</p>

	{#if summary.inserted.length > 0}
		<p class="section-label">Inserted:</p>
		<ul class="triple-list">
			{#each summary.inserted as t (t.subject + t.predicate)}
				<li>
					<span class="subject" title={t.subject}>{t.subject}</span>
					<span class="predicate">{predicateLabel(t)}</span>
					<span class="namespace">stored in: {namespaceLabel(t.namespace)}</span>
				</li>
			{/each}
		</ul>
	{/if}

	{#if summary.duplicates.length > 0}
		<p class="section-label">
			Already present in the graph (same subject, predicate and value) — not re-inserted:
		</p>
		<ul class="triple-list">
			{#each summary.duplicates as t (t.subject + t.predicate)}
				<li>
					<span class="subject" title={t.subject}>{t.subject}</span>
					<span class="predicate">{predicateLabel(t)}</span>
					<span class="namespace">found in: {namespaceLabel(t.namespace)}</span>
				</li>
			{/each}
		</ul>
	{/if}

	{#if summary.conflicts.length > 0}
		<p class="section-label conflict">
			Conflicts with an existing value for the same subject and predicate — skipped, not
			overwritten:
		</p>
		<ul class="triple-list conflict">
			{#each summary.conflicts as t (t.subject + t.predicate)}
				<li>
					<span class="subject" title={t.subject}>{t.subject}</span>
					<span class="predicate">{predicateLabel(t)}</span>
					<span class="namespace">found in: {namespaceLabel(t.namespace)}</span>
				</li>
			{/each}
		</ul>
	{/if}
</div>

<style>
	.import-result {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}

	.counts {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
		font-size: 0.9rem;
	}

	.hint {
		font-size: 0.8rem;
		opacity: 0.75;
		margin: 0.25rem 0 0.75rem;
	}

	.section-label {
		margin: 0.5rem 0 0;
		font-size: 0.85rem;
		color: var(--color-text-muted);
	}

	.section-label.conflict {
		color: var(--color-error);
	}

	.triple-list {
		margin: 0;
		padding-left: 1.25rem;
		max-height: 160px;
		overflow-y: auto;
		font-size: 0.85rem;
		color: var(--color-text-muted);
	}

	.triple-list.conflict {
		color: var(--color-error);
	}

	.triple-list li {
		display: flex;
		flex-wrap: wrap;
		column-gap: 0.4rem;
		align-items: baseline;
		margin-bottom: 0.2rem;
	}

	.subject {
		font-family: monospace;
		word-break: break-all;
	}

	.namespace {
		opacity: 0.75;
		font-size: 0.8em;
	}
</style>
