<script lang="ts">
	/** The one book-glyph badge for a class's link to a vocabulary concept (ontology-pipeline
	 *  class-description plan, STORY-645): struck when unlinked, unstruck and link-out when linked.
	 *  Rich mode (`definitions` given) adds a CSS-only hover/focus popover listing every language;
	 *  simple mode (only `linkedConceptIri`) shows a plain title instead — used where the caller has
	 *  no `Concept` loaded (the canvas node, STORY-647). Pure presentation: no SPARQL access of its own. */
	import type { ConceptStatus, LangText } from '#lib/services/skos-concept.js';
	import { taggedTexts } from '#lib/services/skos-concept.js';
	import { appUrl } from '#lib/utils/urls.js';
	import TaggedTextList from './TaggedTextList.svelte';

	interface Props {
		/** The already-computed `showNoConceptBadge(...)` result — this component doesn't recompute the gate. */
		showWhenUnlinked: boolean;
		/** Native-title text for the struck/unlinked state; caller-provided since wording differs by call site. */
		unlinkedHint: string;
		/** Present only when linked — drives the unstruck book + link, and whether that state renders at all. */
		linkedConceptIri?: string;
		/** Rich mode when given: every language renders in the hover/focus popover instead of a plain title. */
		definitions?: LangText[];
		status?: ConceptStatus;
		/** Shown in the popover only alongside `definitions`, and only for a deprecated/retired concept. */
		replacementHint?: string;
	}

	let { showWhenUnlinked, unlinkedHint, linkedConceptIri, definitions, status, replacementHint }: Props = $props();

	const rich = $derived(definitions !== undefined);
	const showReplacementHint = $derived(
		rich && (status === 'deprecated' || status === 'retired') && !!replacementHint
	);
</script>

{#if linkedConceptIri}
	<a
		class="concept-definition-badge linked"
		href={appUrl(`/vocabulary?concept=${encodeURIComponent(linkedConceptIri)}`)}
		title={rich ? undefined : 'Defined by a vocabulary concept — open in Vocabulary'}
	>
		<svg
			xmlns="http://www.w3.org/2000/svg"
			width="14"
			height="14"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			stroke-width="2.5"
			stroke-linecap="round"
			stroke-linejoin="round"
			role="img"
			aria-label="Defined by a vocabulary concept"
		>
			<path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20" />
		</svg>
		{#if rich}
			<span class="popover" role="tooltip">
				<dl>
					<TaggedTextList texts={taggedTexts(definitions ?? [])} empty="This concept has no definition yet." />
				</dl>
				{#if showReplacementHint}<p class="replacement">{replacementHint}</p>{/if}
			</span>
		{/if}
	</a>
{:else if showWhenUnlinked}
	<svg
		class="concept-definition-badge unlinked"
		xmlns="http://www.w3.org/2000/svg"
		width="14"
		height="14"
		viewBox="0 0 24 24"
		fill="none"
		stroke="currentColor"
		stroke-width="2.5"
		stroke-linecap="round"
		stroke-linejoin="round"
		role="img"
		aria-label="No vocabulary concept"
	>
		<title>{unlinkedHint}</title>
		<path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20" />
		<path d="m3 3 18 18" />
	</svg>
{/if}

<style>
	.concept-definition-badge {
		flex: 0 0 auto;
		opacity: 0.9;
	}

	a.concept-definition-badge {
		position: relative;
		display: inline-flex;
		color: inherit;
	}

	.popover {
		display: none;
		position: absolute;
		z-index: 10;
		top: calc(100% + 4px);
		left: 0;
		min-width: 14rem;
		max-width: 22rem;
		padding: 0.5rem 0.65rem;
		border: 1px solid var(--color-border);
		border-radius: 6px;
		background: var(--color-bg-secondary);
		color: var(--color-text);
		box-shadow: 0 4px 12px rgba(0, 0, 0, 0.18);
		white-space: normal;
		text-align: left;
		font-size: 0.85rem;
		line-height: 1.35;
		font-weight: normal;
	}

	a.linked:hover .popover,
	a.linked:focus .popover,
	a.linked:focus-within .popover {
		display: block;
	}

	.popover dl {
		margin: 0;
	}

	.popover dl :global(dd) {
		margin: 0;
	}

	.replacement {
		margin: 0.35rem 0 0;
		color: var(--color-text-muted);
	}
</style>
