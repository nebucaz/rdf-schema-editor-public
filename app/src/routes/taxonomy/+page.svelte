<script lang="ts">
	/** The taxonomy (ontology-pipeline STORY-328): the `skos:broader` outline of each scheme beside the read-only
	 *  class hierarchy of one namespace. Stage 3 of the pipeline. Each drop or top-concept change is one write,
	 *  followed by a reload of the concepts. */
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import TaxonomyViews from '#lib/components/TaxonomyViews.svelte';
	import VocabularyNamespaceSwitcher from '#lib/components/VocabularyNamespaceSwitcher.svelte';
	import { DEFAULT_NAMESPACE_BASE_IRI } from '#lib/config.js';
	import type { Concept, ConceptScheme } from '#lib/services/skos-concept.js';
	import { runGates } from '#lib/services/gates/index.js';
	import { resolveActiveNamespace, withNamespaceParam } from '#lib/services/namespace-switcher-url.js';
	import { sparqlConnector, type FetchedNamespace, type FetchedSchema } from '#lib/services/sparql-connector.js';
	import { buildClassTree, referencedNamespaces, type TaxonomyNode } from '#lib/services/taxonomy-tree.js';
	import { conceptInVocabularyHref, parseTaxonomyUrlState, taxonomyHref, type TaxonomyUrlState } from '#lib/services/taxonomy-url-state.js';
	import { loadAllConcepts, loadAllConceptsAcrossNamespaces } from '#lib/services/vocabulary-actions.js';
	import { namespaceStore } from '#lib/stores/namespace-store.svelte.js';
	import { schemaStore } from '#lib/stores/schema-store.js';
	import { appUrl, stripBase } from '#lib/utils/urls.js';

	/** `undefined` while loading, `null` when no vocab namespace is marked yet. */
	let core = $state<string | null | undefined>(undefined);
	/** Every namespace marked `rse:vocabularyNamespace true` (STORY-635), for the shared switcher. */
	let vocabNamespaces = $state<FetchedNamespace[]>([]);
	let concepts = $state<Concept[]>([]);
	let schemes = $state<ConceptScheme[]>([]);
	let classTree = $state<TaxonomyNode[]>([]);
	let schema = $state<FetchedSchema | null>(null);
	let classNamespace = $state(DEFAULT_NAMESPACE_BASE_IRI);
	let error = $state<string | null>(null);

	/** The view and the scheme live in the URL (`?view=`, `?scheme=`), so a link or a reload lands on the same picture. */
	const urlState = $derived(parseTaxonomyUrlState(page.url.searchParams));
	function setUrlState(next: TaxonomyUrlState) {
		void goto(taxonomyHref(stripBase(page.url.pathname), page.url.searchParams, next), { replace: true, reset: false });
	}

	/** Taxonomy findings over what is already loaded: no query of their own. */
	const findings = $derived(schema ? runGates(schema, { concepts, stages: ['taxonomy'] }) : []);

	async function loadClasses() {
		schema = await schemaStore.ensureLoaded('schema');
		classTree = buildClassTree(schema, classNamespace);
	}

	/** Loads the active namespace's own concepts, then merges in only the vocab namespaces that a `broader`
	 *  pointer leaving that set actually references (STORY-638) — so ancestor/cycle detection and the
	 *  outline can resolve a cross-namespace parent, without fetching every vocab namespace unconditionally. */
	async function loadConcepts() {
		if (!core) return;
		const activeCore = core;
		const [loadedSchemes, loaded] = await Promise.all([
			sparqlConnector.fetchConceptSchemes(activeCore),
			loadAllConcepts({ fetchVocabularyNamespaces: async () => [activeCore], fetchConcepts: (c, o) => sparqlConnector.fetchConcepts(c, o) })
		]);
		schemes = loadedSchemes;
		const own = loaded ?? [];
		const refs = referencedNamespaces(own, activeCore, vocabNamespaces.map((n) => n.baseIri));
		// Best effort: the outline still works on the active namespace's own concepts if this fails.
		const extra = refs.length
			? await loadAllConceptsAcrossNamespaces((c, o) => sparqlConnector.fetchConcepts(c, o), refs).catch(() => [])
			: [];
		concepts = [...own, ...extra];
	}

	/** Loads the vocab-namespace list and the active one's schemes/concepts. `targetCore` overrides the
	 *  `?ns=` URL param — the switcher's own selection, read before `goto()` resolves it. Sharing `?ns=`'s
	 *  name and resolution with `/vocabulary` (STORY-634) means a cross-page link already lands on the
	 *  same namespace there, with no extra "last active" state of its own. */
	async function load(targetCore?: string) {
		error = null;
		try {
			await namespaceStore.ensureLoaded();
			vocabNamespaces = namespaceStore.namespaces.filter((n) => n.vocabulary);
			const requested = targetCore ?? page.url.searchParams.get('ns');
			core = resolveActiveNamespace(requested, vocabNamespaces.map((n) => n.baseIri));
			await Promise.all([loadConcepts(), loadClasses()]);
		} catch (e) {
			error = e instanceof Error ? e.message : 'Failed to load the taxonomy';
		}
	}

	/** Switches the active vocab namespace (STORY-635): reloads its own schemes/concepts and reflects the
	 *  choice in `?ns=`. The scheme filter is cleared since the old selection may not exist here; the view
	 *  (outline/graph) is kept. */
	function switchNamespace(baseIri: string) {
		if (baseIri === core) return;
		const params = withNamespaceParam(page.url.searchParams, baseIri, vocabNamespaces[0]?.baseIri ?? null);
		void goto(taxonomyHref(stripBase(page.url.pathname), params, { ...urlState, scheme: '' }), { replace: true, reset: false });
		void load(baseIri);
	}

	async function move(childIri: string, fromIri: string | null, toIri: string | null) {
		if (!core) return;
		await sparqlConnector.setBroader(core, childIri, { from: fromIri, to: toIri });
		await loadConcepts();
	}

	async function setTop(iri: string, top: boolean) {
		if (!core) return;
		await sparqlConnector.setTopConcept(core, iri, top);
		await loadConcepts();
	}

	onMount(() => {
		if (page.data.user) void load();
	});
</script>

<svelte:head>
	<title>Taxonomy — RDF Schema Editor</title>
</svelte:head>

<div class="taxonomy-page">
	<header>
		<h1>Taxonomy</h1>
		<div class="header-controls">
			{#if core}
				<VocabularyNamespaceSwitcher namespaces={vocabNamespaces} active={core} onSelect={switchNamespace} />
			{/if}
			<label>
				Class namespace
				<select
					bind:value={classNamespace}
					onchange={() => loadClasses().catch((e) => (error = e instanceof Error ? e.message : 'Failed to load classes'))}
				>
					{#each namespaceStore.namespaces as ns (ns.baseIri)}
						<option value={ns.baseIri}>{ns.prefix || ns.baseIri}</option>
					{/each}
				</select>
			</label>
		</div>
	</header>

	{#if error}
		<p class="error" role="alert">{error}</p>
	{/if}

	{#if core === undefined}
		<p>Loading…</p>
	{:else if core === null}
		<p>No namespace is marked as the core vocabulary yet. <a href={appUrl('/vocabulary')}>Set it up in Vocabulary</a>.</p>
	{:else}
		<TaxonomyViews
			{concepts}
			{schemes}
			{classTree}
			{findings}
			view={urlState.view}
			scheme={urlState.scheme}
			onViewChange={(view) => setUrlState({ ...urlState, view })}
			onSchemeChange={(scheme) => setUrlState({ ...urlState, scheme })}
			onOpenConcept={(iri) => void goto(conceptInVocabularyHref(iri))}
			onMove={move}
			onTopChange={setTop}
		/>
	{/if}
</div>

<style>
	.taxonomy-page {
		padding: 1rem 1.5rem;
	}

	header {
		display: flex;
		align-items: flex-end;
		justify-content: space-between;
		gap: 1rem;
		margin-bottom: 1rem;
	}

	.header-controls {
		display: flex;
		align-items: flex-end;
		gap: 1rem;
	}

	h1 {
		font-size: 1.3rem;
		margin: 0;
	}

	label {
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

	.error {
		color: var(--color-error);
		font-size: 0.85rem;
	}
</style>
