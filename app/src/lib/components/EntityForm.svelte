<script lang="ts">
	import ColorSwatchPicker from './ColorSwatchPicker.svelte';
	import ConceptPicker from './ConceptPicker.svelte';
	import RationaleField from './RationaleField.svelte';
	import type { GateFinding } from '#lib/services/gates/types.js';
	import type { Concept } from '#lib/services/skos-concept.js';
	import type { FetchedNamespace, NameableEntity } from '#lib/services/sparql-connector.js';
	import type { CanvasClassLevelAttributeSpec } from '#lib/services/canvas-model.js';
	import type { XsdDatatype } from '#lib/utils/iri.js';

	interface Props {
		mode?: 'create' | 'edit';
		iri?: string;
		initialName?: string;
		initialDescription?: string;
		initialColor?: string;
		/** Current `backstageKind` annotation (Story 005), if any — empty string means unset. */
		initialBackstageKind?: string;
		/** STORY-100: this class's own `rse:namespace` value (base IRI), if it declares one directly
		 *  — empty string means unset (inherits, per `effectiveConceptNamespace`'s indicator below).
		 *  Rendered as a `<select>` constrained to `namespaceOptions` (a *registered* namespace, same
		 *  set the "Namespace" field below picks from) — a value here that isn't itself in
		 *  `namespaceOptions` (a stale value set before this constraint existed) won't appear selected
		 *  until the field is explicitly re-picked, since an unregistered Concept Namespace is exactly
		 *  what orphaned data before (nothing ever queries an unregistered namespace's graph again). */
		initialConceptNamespace?: string;
		/** STORY-100: the currently-effective Backstage-sync Concept Namespace (own declaration or
		 *  inherited from an ancestor via `rdfs:subClassOf*`), for the "own vs inherited" indicator —
		 *  `null` when neither this class nor any ancestor declares one; omitted (`undefined`)
		 *  suppresses the indicator entirely (e.g. create mode, where there's no existing class to
		 *  walk ancestry from yet). */
		effectiveConceptNamespace?: { baseIri: string; own: boolean } | null;
		/** Whether this class is a direct `rdfs:subClassOf` the user-configured Catalog marker class
		 *  (Settings' "Catalog marker class" — the same marker `isAuthoritativeEntity` already checks
		 *  for DCAT catalog eligibility; never a hardcoded class name). When true, Concept Namespace
		 *  becomes a required field (must resolve to *some* effective value, own or inherited) rather
		 *  than the purely optional field it is for every other class. Edit mode only, like
		 *  `effectiveConceptNamespace`, since create mode has no `rdfs:subClassOf` relationship yet to
		 *  check. */
		requireConceptNamespace?: boolean;
		/** Attributes a direct superclass marks "required for subclasses" (general mechanism, not
		 *  Backstage-specific — `REQUIRED_FOR_SUBCLASSES_PREDICATE_IRI`) — one input rendered per
		 *  entry, required regardless of the "Required" checkbox on the attribute itself. Edit mode
		 *  only, like `requireConceptNamespace` above (no `rdfs:subClassOf` relationship exists yet
		 *  at create time). */
		subclassRequiredAttributes?: CanvasClassLevelAttributeSpec[];
		/** This class's own current value per `subclassRequiredAttributes` entry, keyed by attribute
		 *  IRI — the edit-mode pre-population, fetched alongside `initialConceptNamespace`. */
		subclassAttributeValues?: Record<string, string>;
		/** Registered namespaces — backs both the "Namespace" select (create mode, this class's own
		 *  declaring namespace) and the "Concept namespace" select above (any mode, STORY-100's
		 *  Backstage-sync target namespace). Empty hides the "Namespace" field entirely (create mode
		 *  still needs *some* namespace to mint the class into, so it falls back silently); the
		 *  "Concept namespace" field stays visible either way since it's always optional. */
		namespaceOptions?: FetchedNamespace[];
		initialNamespaceBaseIri?: string;
		/** Create mode only: existing classes/individuals to match the typed name against, so a name
		 *  that already exists in the graph can be placed on the canvas instead of creating a
		 *  duplicate. Omit (or leave empty) to disable the lookup. */
		existingOptions?: NameableEntity[];
		/** The core vocabulary's concepts (ontology-pipeline STORY-325), for linking the class to the concept
		 *  that defines it and suggesting matches while naming it. */
		concepts?: Concept[];
		/** A namespace is marked as the vocabulary namespace (`hasVocabularyNamespace`). The picker shows
		 *  whenever this is true, even with zero `concepts` yet, so a class already linked, or one the
		 *  "has neither a vocabulary concept nor a description" gate finding is about, always has the
		 *  widget to act on it — not just once the vocabulary happens to hold at least one concept. */
		vocabularyExists?: boolean;
		/** IRI of the concept the class is already linked to, or empty. */
		initialConceptIri?: string;
		/** Gate findings about this class (STORY-327), shown read-only; they never block saving. */
		gateFindings?: GateFinding[];
		/** Classes already declared `owl:disjointWith` this one (ontologist STORY-504), edit mode only. */
		disjointWith?: { iri: string; name: string }[];
		/** Classes the "Disjoint with" field may offer; this class and the declared partners are left out. */
		disjointCandidates?: NameableEntity[];
		/** Adds/removes one disjoint partner at once (no Save needed). The "Disjoint with" field shows only when
		 *  `onAddDisjoint` is given, in edit mode. A rejection is shown and leaves the list as it was. */
		onAddDisjoint?: (classIri: string) => Promise<void>;
		onRemoveDisjoint?: (classIri: string) => Promise<void>;
		submitLabel: string;
		onSubmit: (
			name: string,
			description: string,
			color: string | undefined,
			namespaceBaseIri: string | undefined,
			backstageKind: string,
			conceptNamespace: string,
			subclassAttributeValues: Record<string, string>,
			/** The defining concept's IRI, empty for none. */
			definedByConcept: string
		) => Promise<void>;
		/** Create mode only, paired with `existingOptions`: called instead of `onSubmit` when the typed
		 *  name exactly matches an existing class/individual — adds that existing element to the
		 *  workspace rather than minting a new one. */
		onSelectExisting?: (entity: NameableEntity) => Promise<void>;
		onCancel: () => void;
		/** Why the change is made; the page writes it to the change log. */
		rationale?: string;
	}

	let {
		mode = 'create',
		iri,
		initialName = '',
		initialDescription = '',
		initialColor,
		initialBackstageKind = '',
		initialConceptNamespace = '',
		effectiveConceptNamespace = undefined,
		requireConceptNamespace = false,
		subclassRequiredAttributes = [],
		subclassAttributeValues = {},
		namespaceOptions = [],
		initialNamespaceBaseIri = '',
		existingOptions = [],
		concepts = [],
		vocabularyExists = false,
		initialConceptIri = '',
		gateFindings = [],
		disjointWith = [],
		disjointCandidates = [],
		onAddDisjoint,
		onRemoveDisjoint,
		submitLabel,
		onSubmit,
		onSelectExisting,
		onCancel,
		rationale = $bindable('')
	}: Props = $props();

	// -- Disjoint classes (ontologist STORY-504) ----------------------------------------------
	let disjointList = $state<{ iri: string; name: string }[]>([...disjointWith]);
	let disjointQuery = $state('');
	let disjointError = $state<string | null>(null);
	const MAX_DISJOINT_ROWS = 20;
	let disjointRows = $derived(
		disjointQuery.trim()
			? disjointCandidates
					.filter(
						(c) =>
							c.iri !== iri &&
							!disjointList.some((d) => d.iri === c.iri) &&
							c.label.toLowerCase().includes(disjointQuery.trim().toLowerCase())
					)
					.slice(0, MAX_DISJOINT_ROWS)
			: []
	);

	async function addDisjoint(candidate: NameableEntity) {
		if (!onAddDisjoint) return;
		disjointError = null;
		try {
			await onAddDisjoint(candidate.iri);
			disjointList = [...disjointList, { iri: candidate.iri, name: candidate.label }];
			disjointQuery = '';
		} catch (err) {
			disjointError = err instanceof Error ? err.message : 'Something went wrong';
		}
	}

	async function removeDisjoint(partner: { iri: string; name: string }) {
		if (!onRemoveDisjoint) return;
		disjointError = null;
		try {
			await onRemoveDisjoint(partner.iri);
			disjointList = disjointList.filter((d) => d.iri !== partner.iri);
		} catch (err) {
			disjointError = err instanceof Error ? err.message : 'Something went wrong';
		}
	}

	const existingKindLabels: Record<string, string> = { class: 'Class', individual: 'Individual' };

	let name = $state(initialName);
	let description = $state(initialDescription);
	let color = $state<string | undefined>(initialColor);
	let backstageKind = $state(initialBackstageKind);
	let conceptNamespace = $state(initialConceptNamespace);
	let namespaceBaseIri = $state(initialNamespaceBaseIri);
	let definedByConcept = $state(initialConceptIri);
	let subclassAttrValues = $state<Record<string, string>>({ ...subclassAttributeValues });
	let error = $state<string | null>(null);
	let submitting = $state(false);

	const inputTypeByDatatype: Record<XsdDatatype, string> = {
		string: 'text',
		integer: 'number',
		decimal: 'number',
		date: 'date',
		dateTime: 'datetime-local',
		boolean: 'text',
		anyURI: 'url'
	};

	/** Registered-namespace prefix an element belongs to, so same-named elements in different
	 *  namespaces stay distinguishable in the lookup. Prefers the entity's own `namespaceBaseIri`
	 *  (graph-sourced, always correct) when present; falls back to matching the IRI's own authority
	 *  against each namespace's base IRI (`<base>#x` instances, `<base>/schema#x` classes) for
	 *  entities that don't carry it — fix-import: the fallback silently finds nothing for e.g. a
	 *  Turtle-imported class whose literal IRI uses a different authority than the namespace it was
	 *  filed under, which is why the tagged field is checked first. */
	function namespaceLabel(entity: Pick<NameableEntity, 'iri' | 'namespaceBaseIri'>): string {
		if (entity.namespaceBaseIri) {
			const direct = namespaceOptions.find((n) => n.baseIri === entity.namespaceBaseIri);
			if (direct) return direct.prefix;
		}
		const ns = namespaceOptions
			.filter((n) => entity.iri.startsWith(`${n.baseIri}#`) || entity.iri.startsWith(`${n.baseIri}/`))
			.sort((a, b) => b.baseIri.length - a.baseIri.length)[0];
		return ns?.prefix ?? '';
	}

	/** The entry the user explicitly chose from the picker. Held by identity (IRI), so two same-named
	 *  entries in different namespaces stay distinguishable — the typed label alone cannot say which
	 *  was meant. Cleared as soon as the name text is edited. */
	let pickedExisting = $state<NameableEntity | undefined>();
	let pickerOpen = $state(false);
	let activeIndex = $state(-1);

	/** Whether `entity` belongs to namespace `base` — same tagged-field-first, IRI-prefix-fallback
	 *  order as `namespaceLabel` above, and for the same reason. */
	function inNamespace(entity: Pick<NameableEntity, 'iri' | 'namespaceBaseIri'>, base: string): boolean {
		if (entity.namespaceBaseIri) return entity.namespaceBaseIri === base;
		return entity.iri.startsWith(`${base}#`) || entity.iri.startsWith(`${base}/`);
	}

	const MAX_PICKER_ROWS = 50;
	let pickerRows = $derived(
		mode === 'create' && name.trim() && !pickedExisting
			? existingOptions
					.filter((o) => o.label.toLowerCase().includes(name.trim().toLowerCase()))
					.slice(0, MAX_PICKER_ROWS)
			: []
	);

	function handleNameInput() {
		pickedExisting = undefined;
		pickerOpen = true;
		activeIndex = -1;
	}

	function pick(entity: NameableEntity) {
		pickedExisting = entity;
		name = entity.label;
		pickerOpen = false;
		activeIndex = -1;
	}

	function handleNameKeydown(event: KeyboardEvent) {
		if (!pickerOpen || pickerRows.length === 0) return;
		if (event.key === 'ArrowDown') {
			event.preventDefault();
			activeIndex = (activeIndex + 1) % pickerRows.length;
		} else if (event.key === 'ArrowUp') {
			event.preventDefault();
			activeIndex = activeIndex <= 0 ? pickerRows.length - 1 : activeIndex - 1;
		} else if (event.key === 'Enter' && activeIndex >= 0) {
			event.preventDefault();
			pick(pickerRows[activeIndex]);
		} else if (event.key === 'Escape') {
			pickerOpen = false;
		}
	}

	let nameMatches = $derived(
		mode === 'create'
			? existingOptions.filter((o) => o.label.trim().toLowerCase() === name.trim().toLowerCase())
			: []
	);
	/** The match sitting in the namespace currently picked below — a new element with this name
	 *  there would be a duplicate, so only "Add Existing" is offered. */
	let matchInSelectedNamespace = $derived(
		namespaceBaseIri
			? (pickedExisting ? [pickedExisting] : nameMatches).find((o) => inNamespace(o, namespaceBaseIri))
			: undefined
	);
	/** An explicit pick wins; otherwise the same-named entry in the selected namespace, else the first. */
	let matchedExisting = $derived(pickedExisting ?? matchInSelectedNamespace ?? nameMatches[0]);
	/** Same name exists, but only in other namespaces: offer both "Add Existing" and "Add New". */
	let canAddNew = $derived(!!matchedExisting && !matchInSelectedNamespace);
	/** Fields feed "Add New", so they stay editable whenever it is offered. */
	let fieldsLocked = $derived(!!matchedExisting && !canAddNew);

	async function handleSubmit(event: SubmitEvent) {
		event.preventDefault();
		await submit(false);
	}

	async function submit(forceNew: boolean) {
		if (!name.trim()) {
			error = 'Name must not be empty';
			return;
		}
		if (
			requireConceptNamespace &&
			!conceptNamespace.trim() &&
			(effectiveConceptNamespace === null || effectiveConceptNamespace === undefined)
		) {
			error = 'Concept namespace is required for a direct subclass of the configured Catalog marker class';
			return;
		}
		for (const attr of subclassRequiredAttributes) {
			if (!(subclassAttrValues[attr.iri] ?? '').trim()) {
				error = `"${attr.name}" is required for a direct subclass of ${attr.ownerClassName}`;
				return;
			}
		}
		error = null;
		submitting = true;
		try {
			if (matchedExisting && onSelectExisting && !forceNew) {
				await onSelectExisting(matchedExisting);
			} else {
				await onSubmit(
					name.trim(),
					description.trim(),
					color,
					mode === 'create' ? namespaceBaseIri : undefined,
					backstageKind.trim(),
					conceptNamespace.trim(),
					Object.fromEntries(
						subclassRequiredAttributes.map((attr) => [attr.iri, (subclassAttrValues[attr.iri] ?? '').trim()])
					),
					definedByConcept
				);
			}
		} catch (err) {
			error = err instanceof Error ? err.message : 'Something went wrong';
		} finally {
			submitting = false;
		}
	}
</script>

<form onsubmit={handleSubmit}>
	{#if mode === 'edit' && iri}
		<label>
			IRI
			<input type="text" class="iri" value={iri} readonly title={iri} />
		</label>
	{/if}
	<label>
		Name
		<input
			type="text"
			bind:value={name}
			placeholder="e.g. Person"
			autocomplete="off"
			role={mode === 'create' && existingOptions.length > 0 ? 'combobox' : undefined}
			aria-expanded={pickerOpen && pickerRows.length > 0}
			aria-controls="entity-existing-names"
			oninput={handleNameInput}
			onkeydown={handleNameKeydown}
			onblur={() => (pickerOpen = false)}
		/>
	</label>
	{#if pickerOpen && pickerRows.length > 0}
		<ul class="picker" id="entity-existing-names" role="listbox">
			{#each pickerRows as o, i (o.iri)}
				<!-- svelte-ignore a11y_click_events_have_key_events -->
				<!-- mousedown is prevented so the input keeps focus (and doesn't blur-close) before the click lands -->
				<li
					role="option"
					aria-selected={i === activeIndex}
					class:active={i === activeIndex}
					onmousedown={(e) => e.preventDefault()}
					onclick={() => pick(o)}
				>
					{o.label}
					<span class="picker-meta">
						{existingKindLabels[o.kind] ?? o.kind}{#if namespaceLabel(o)} · {namespaceLabel(o)}{/if}
					</span>
				</li>
			{/each}
		</ul>
	{/if}
	{#if matchedExisting}
		<p class="hint">
			A {existingKindLabels[matchedExisting.kind]?.toLowerCase() ?? matchedExisting.kind} named "{matchedExisting.label}"{#if namespaceLabel(matchedExisting)} ({namespaceLabel(matchedExisting)}){/if}
			{#if canAddNew}
				already exists in another namespace — add that one, or create a new one in the selected namespace.
			{:else}
				already exists in this namespace — submitting will add it to the workspace instead of creating a duplicate.
			{/if}
		</p>
	{/if}
	<label>
		Description
		<textarea
			bind:value={description}
			placeholder="Optional description"
			rows="3"
			disabled={fieldsLocked}
		></textarea>
	</label>
	{#if vocabularyExists || concepts.length > 0 || initialConceptIri}
		<ConceptPicker
			{concepts}
			value={definedByConcept}
			suggestFor={mode === 'create' ? name : ''}
			onChange={(iri) => (definedByConcept = iri)}
			namespaces={namespaceOptions}
		/>
	{/if}
	{#if gateFindings.length > 0}
		<ul class="gate-findings" aria-label="Gate findings">
			{#each gateFindings as f (f.gateId)}
				<li class:info={f.severity === 'info'}>{f.message}</li>
			{/each}
		</ul>
	{/if}
	<label>
		Color
		<ColorSwatchPicker {color} onChange={(c) => (color = c)} disabled={fieldsLocked} />
	</label>
	<label>
		Concept namespace{#if requireConceptNamespace}<span class="required-mark"> *</span>{/if}
		<select bind:value={conceptNamespace} disabled={fieldsLocked}>
			<option value="">
				{effectiveConceptNamespace?.own === false
					? `— None — inherits ${effectiveConceptNamespace.baseIri} —`
					: '— None —'}
			</option>
			{#each namespaceOptions as ns (ns.baseIri)}
				<option value={ns.baseIri}>{ns.prefix}</option>
			{/each}
		</select>
	</label>
	{#if effectiveConceptNamespace !== undefined}
		<p class="hint">
			{#if effectiveConceptNamespace === null}
				No Concept Namespace configured (own or inherited) — Backstage sync will skip this class.
			{:else if effectiveConceptNamespace.own}
				Set directly on this class.
			{:else}
				Inherited from an ancestor class: <code>{effectiveConceptNamespace.baseIri}</code>
			{/if}
		</p>
	{/if}
	{#each subclassRequiredAttributes as attr (attr.iri)}
		<label>
			{attr.name}<span class="required-mark"> *</span>
			<input
				type={inputTypeByDatatype[attr.datatype]}
				value={subclassAttrValues[attr.iri] ?? ''}
				oninput={(e) => (subclassAttrValues = { ...subclassAttrValues, [attr.iri]: (e.currentTarget as HTMLInputElement).value })}
				disabled={fieldsLocked}
			/>
		</label>
		<p class="hint">Required for a direct subclass of <code>{attr.ownerClassName}</code>.</p>
	{/each}
	{#if mode === 'edit' && onAddDisjoint}
		<div class="disjoint">
			<span class="disjoint-title">Disjoint with</span>
			{#if disjointList.length > 0}
				<ul class="disjoint-list">
					{#each disjointList as d (d.iri)}
						<li>
							<span title={d.iri}>{d.name}</span>
							<button
								type="button"
								class="link"
								aria-label={`Remove disjoint ${d.name}`}
								onclick={() => removeDisjoint(d)}>×</button
							>
						</li>
					{/each}
				</ul>
			{/if}
			<input
				type="text"
				bind:value={disjointQuery}
				placeholder="Add a disjoint class"
				autocomplete="off"
				aria-label="Add a disjoint class"
			/>
			{#if disjointRows.length > 0}
				<ul class="picker" role="listbox" aria-label="Disjoint class suggestions">
					{#each disjointRows as c (c.iri)}
						<!-- svelte-ignore a11y_click_events_have_key_events -->
						<li role="option" aria-selected="false" onclick={() => addDisjoint(c)}>
							{c.label}
							{#if namespaceLabel(c)}<span class="picker-meta">{namespaceLabel(c)}</span>{/if}
						</li>
					{/each}
				</ul>
			{/if}
			{#if disjointError}<p class="error">{disjointError}</p>{/if}
			<p class="hint">
				A class cannot be both. Stored once, shown on both classes; nothing is inferred from it. In SHACL terms
				the check is a gate on individuals typed with both.
			</p>
		</div>
	{/if}
	{#if mode === 'create' && namespaceOptions.length > 0}
		<label>
			Namespace
			<select bind:value={namespaceBaseIri} disabled={fieldsLocked}>
				{#each namespaceOptions as ns (ns.baseIri)}
					<option value={ns.baseIri}>{ns.prefix}</option>
				{/each}
			</select>
		</label>
	{/if}
	{#if error}
		<p class="error">{error}</p>
	{/if}
	<RationaleField bind:value={rationale} />
	<div class="actions">
		<button type="button" class="secondary" onclick={onCancel} disabled={submitting}>Cancel</button>
		{#if canAddNew}
			<button type="button" class="secondary" disabled={submitting} onclick={() => submit(true)}>
				Add New
			</button>
			<button type="submit" class="primary" disabled={submitting}>
				{submitting ? 'Saving…' : 'Add Existing'}
			</button>
		{:else}
			<button type="submit" class="primary" disabled={submitting}>
				{submitting ? 'Saving…' : matchedExisting ? 'Add Existing' : submitLabel}
			</button>
		{/if}
	</div>
</form>

<style>
	form {
		display: flex;
		flex-direction: column;
		gap: 1rem;
	}

	label {
		display: flex;
		flex-direction: column;
		gap: 0.35rem;
		font-size: 0.85rem;
		color: var(--color-text-muted);
	}

	input,
	textarea,
	select {
		font-size: 0.95rem;
		color: var(--color-text);
		background: var(--color-bg);
		border: 1px solid var(--color-border);
		border-radius: 6px;
		padding: 0.5rem 0.65rem;
	}

	.picker {
		list-style: none;
		margin: 0;
		padding: 0;
		max-height: 12rem;
		overflow-y: auto;
		border: 1px solid var(--color-border);
		border-radius: 4px;
	}
	.picker li {
		padding: 0.3rem 0.5rem;
		cursor: pointer;
	}
	.picker li.active,
	.picker li:hover {
		background: var(--color-hover);
	}
	.picker-meta {
		opacity: 0.65;
		font-size: 0.85em;
		margin-left: 0.4rem;
	}
	input.iri {
		font-family: 'SF Mono', Menlo, Consolas, monospace;
		font-size: 0.8rem;
		color: var(--color-text-muted);
		background: var(--color-bg-secondary);
	}

	input:disabled,
	textarea:disabled,
	select:disabled {
		opacity: 0.6;
		cursor: not-allowed;
	}

	.gate-findings {
		margin: 0;
		padding-left: 1.1rem;
		font-size: 0.82rem;
		color: var(--color-error);
	}

	.gate-findings .info {
		color: var(--color-text-muted);
	}

	.error {
		color: var(--color-error);
		font-size: 0.85rem;
	}

	.hint {
		color: var(--color-text-muted);
		font-size: 0.8rem;
		margin: -0.5rem 0 0;
	}

	.hint code {
		font-family: 'SF Mono', Menlo, Consolas, monospace;
		font-size: 0.75rem;
	}

	.disjoint {
		display: flex;
		flex-direction: column;
		gap: 0.35rem;
		font-size: 0.85rem;
		color: var(--color-text-muted);
	}
	.disjoint-list {
		display: flex;
		flex-wrap: wrap;
		gap: 0.35rem;
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.disjoint-list li {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		padding: 0.15rem 0.5rem;
		border: 1px solid var(--color-border);
		border-radius: 999px;
		color: var(--color-text);
	}
	.disjoint .link {
		padding: 0 0.2rem;
		background: transparent;
		color: var(--color-text-muted);
		font-size: 1rem;
		line-height: 1;
	}
	.disjoint .hint {
		margin: 0;
	}

	.required-mark {
		color: var(--color-error);
	}

	.actions {
		display: flex;
		justify-content: flex-end;
		gap: 0.5rem;
	}

	button {
		padding: 0.5rem 1rem;
		border-radius: 6px;
		font-size: 0.9rem;
	}

	.primary {
		background: var(--color-accent);
		color: #fff;
	}

	.primary:hover:not(:disabled) {
		background: var(--color-accent-hover);
	}

	.secondary {
		background: transparent;
		border: 1px solid var(--color-border);
		color: var(--color-text);
	}

	.secondary:hover:not(:disabled) {
		background: var(--color-hover);
	}

	button:disabled {
		opacity: 0.6;
		cursor: default;
	}
</style>
