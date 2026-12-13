<script lang="ts">
	/** Printable scheme, `/review/scheme?scheme=<id>` (skos-support STORY-427). The id is only compared with the IRIs
	 *  of the fetched schemes (`scheme-id.ts`). Only reads. */
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import SchemePrintView from '#lib/components/SchemePrintView.svelte';
	import { reviewConceptUrl } from '#lib/services/review-links.js';
	import { resolveScheme } from '#lib/services/scheme-id.js';
	import { scopeToRequestedNamespace } from '#lib/services/namespace-switcher-url.js';
	import type { SkosCollection } from '#lib/services/skos-collection.js';
	import { schemeDisplayName, type Concept, type ConceptScheme } from '#lib/services/skos-concept.js';
	import { sparqlConnector } from '#lib/services/sparql-connector.js';
	import { loadAllConceptsAcrossNamespaces } from '#lib/services/vocabulary-actions.js';
	import { namespaceStore } from '#lib/stores/namespace-store.svelte.js';

	/** Every namespace marked `rse:vocabularyNamespace true` (STORY-636), to search for `?scheme=` across. */
	let vocabBaseIris = $state<string[]>([]);
	let concepts = $state<Concept[]>([]);
	let schemes = $state<ConceptScheme[]>([]);
	let collections = $state<SkosCollection[]>([]);
	let loading = $state(true);
	let error = $state<string | null>(null);

	/** `?ns=` scopes resolution to one namespace (a fast path and disambiguator); absent, search every
	 *  known vocab namespace (STORY-636) — so an old link (no `?ns=`) still resolves unchanged. */
	const searchBaseIris = $derived(scopeToRequestedNamespace(page.url.searchParams.get('ns'), vocabBaseIris));

	const scheme = $derived(resolveScheme(schemes, page.url.searchParams.get('scheme') ?? '', searchBaseIris));

	onMount(async () => {
		if (!page.data.user) return;
		try {
			await namespaceStore.ensureLoaded();
			vocabBaseIris = namespaceStore.namespaces.filter((n) => n.vocabulary).map((n) => n.baseIri);
			const bases = scopeToRequestedNamespace(page.url.searchParams.get('ns'), vocabBaseIris);
			if (bases.length) {
				[concepts, schemes, collections] = await Promise.all([
					loadAllConceptsAcrossNamespaces((c, o) => sparqlConnector.fetchConcepts(c, o), bases),
					sparqlConnector.fetchConceptSchemes(bases),
					sparqlConnector.fetchCollections(bases)
				]);
			}
		} catch (e) {
			error = e instanceof Error ? e.message : 'Failed to load the scheme';
		} finally {
			loading = false;
		}
	});
</script>

<svelte:head>
	<title>{scheme ? `${scheme.metadata?.title || schemeDisplayName(scheme)} (review)` : 'Scheme (review)'} — RDF Schema Editor</title>
</svelte:head>

<div class="review-page">
	{#if error}
		<p class="error" role="alert">{error}</p>
	{:else if loading}
		<p>Loading…</p>
	{:else}
		<SchemePrintView {scheme} {concepts} {collections} onOpenConcept={(iri) => void goto(reviewConceptUrl(iri))} />
		{#if scheme}<button type="button" class="print-button" onclick={() => window.print()}>Print</button>{/if}
	{/if}
</div>

<style>
	.review-page {
		padding: 1rem 1.5rem;
		overflow-y: auto;
		height: 100%;
		box-sizing: border-box;
	}

	.error {
		color: var(--color-error);
	}

	.print-button {
		margin-top: 1rem;
	}

	@media print {
		.review-page {
			padding: 0;
			overflow: visible;
			height: auto;
		}

		.print-button {
			display: none;
		}

		:global(body:has(.review-page) .app-header) {
			display: none;
		}

		:global(body:has(.review-page) .app-main) {
			overflow: visible;
			height: auto;
		}
	}
</style>
