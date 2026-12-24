<script lang="ts">
	/** Import wizard of the Vocabulary page (skos-support STORY-418): choose a Turtle or CSV file, review a dry-run
	 *  preview, apply. The file is read in the browser and nothing is written until Apply; `onApply` does the single
	 *  write. Skipped content is a visible banner, never ignored silently. */
	import Modal from './Modal.svelte';
	import { DEFAULT_NAMESPACE_BASE_IRI } from '#lib/config.js';
	import { buildImportPlan, parseSkosTurtle, ImportRefused, type ImportPlan, type PlanEntry } from '#lib/services/skos-import.js';
	import { applyDefaultLanguage, parseCsv, parseSkosCsv, readCsvHeaders } from '#lib/services/skos-import-csv.js';
	import { commonImportBase, retargetImport, retargetProblem, type RetargetOptions, type SchemeTarget } from '#lib/services/skos-import-retarget.js';
	import { isHierarchyCsvHeader, parseHierarchyCsv } from '#lib/services/skos-import-hierarchy-csv.js';
	import { readXlsxRows } from '#lib/services/skos-import-xlsx.js';
	import { conceptSchemeIri } from '#lib/utils/iri.js';
	import { COMMON_LANG_TAGS, conceptTitle, isValidLangTag, schemeDisplayName } from '#lib/services/skos-concept.js';
	import { importChangeSummary, selectImportWrites, type EntryDecision, type ImportWrites } from '#lib/services/skos-import-apply.js';
	import type { SkosVocabulary } from '#lib/services/skos-export.js';
	import type { GateFinding } from '#lib/services/gates/types.js';
	import type { FetchedNamespace } from '#lib/services/sparql-connector.js';
	import { appUrl } from '#lib/utils/urls.js';

	interface Props {
		isOpen: boolean;
		/** What the vocabulary holds now; the preview compares the file with it. */
		existing: SkosVocabulary;
		coreBaseIri?: string;
		/** Every namespace already marked `rse:vocabularyNamespace true` (STORY-639); offered as the import's
		 *  destination. Falls back to `coreBaseIri` alone when omitted, for backward compatibility. */
		vocabNamespaces?: Pick<FetchedNamespace, 'baseIri' | 'prefix'>[];
		/** Namespaces with no `/vocab` graph yet, offered as "start a new vocabulary here" (STORY-639). */
		otherNamespaces?: Pick<FetchedNamespace, 'baseIri' | 'prefix'>[];
		/** Loads `baseIri`'s current vocabulary, so switching the destination keeps the preview's conflict/
		 *  similar detection scoped to where the import will actually land. */
		onSelectNamespace?: (baseIri: string) => Promise<SkosVocabulary>;
		/** Marks a namespace from `otherNamespaces` as vocabulary-owning, before it can be chosen. */
		onMarkVocabulary?: (baseIri: string) => Promise<void>;
		/** Writes the selection into `namespaceBaseIri`; resolves with the log problem (if any) and the gate findings. */
		onApply: (writes: ImportWrites, namespaceBaseIri: string) => Promise<{ logProblem: string | null; findings: GateFinding[] }>;
		onClose: () => void;
	}

	let {
		isOpen,
		existing,
		coreBaseIri = DEFAULT_NAMESPACE_BASE_IRI,
		vocabNamespaces = [],
		otherNamespaces = [],
		onSelectNamespace,
		onMarkVocabulary,
		onApply,
		onClose
	}: Props = $props();

	/** Where the import will land; starts on the namespace active on the Vocabulary page. */
	let targetNamespace = $state(coreBaseIri);
	/** `existing`, rescoped to `targetNamespace` whenever it changes (STORY-639) — the preview must compare
	 *  the file against the namespace it will actually be written into, not always the one that was active
	 *  when the modal opened. */
	let targetExisting = $state(existing);
	const namespaceOptions = $derived(vocabNamespaces.length ? vocabNamespaces : [{ baseIri: coreBaseIri, prefix: '' }]);

	async function chooseNamespace(baseIri: string) {
		if (baseIri === targetNamespace) return;
		error = null;
		try {
			if (!namespaceOptions.some((ns) => ns.baseIri === baseIri)) await onMarkVocabulary?.(baseIri);
			targetNamespace = baseIri;
			if (onSelectNamespace) targetExisting = await onSelectNamespace(baseIri);
			toBase = `${targetNamespace}#`;
		} catch (e) {
			error = e instanceof Error ? e.message : 'The namespace could not be switched';
		}
	}

	const COLUMN_CHOICES = ['ignore', 'scheme', 'iri', 'notation', 'prefLabel', 'definition', 'altLabel', 'hiddenLabel', 'broader', 'related'];
	const TABS = ['New', 'Changed', 'Conflicting', 'Similar', 'Skipped', 'Import Log'] as const;
	type Tab = (typeof TABS)[number];

	let step = $state<1 | 2 | 3>(1);
	let fileName = $state('');
	let text = $state('');
	let format = $state<'turtle' | 'csv' | 'hierarchy'>('turtle');
	/** The hierarchical format's rows (header included), from a `.csv` or STORY-627's `.xlsx` reader. */
	let hierarchyRows = $state<string[][]>([]);
	let headers = $state<string[]>([]);
	let unknownColumns = $state<string[]>([]);
	let columnMap = $state<Record<string, string>>({});
	/** Dialog-level "Import language" default (STORY-624; Turtle too per STORY-684): fills in `@lang` on every
	 *  column/literal that does not already carry one of its own. */
	let importLanguage = $state('');
	let error = $state<string | null>(null);
	let plan = $state<ImportPlan | null>(null);
	let entryDecisions = $state<Record<string, EntryDecision>>({});
	let sameAs = $state<Record<string, string>>({});
	let tab = $state<Tab>('New');
	let busy = $state(false);
	// Where the import lands (all optional): own IRIs for the file's, and one scheme for every concept.
	const NEW_SCHEME = '__new__';
	let rewriteIris = $state(false);
	let fromBase = $state('');
	let toBase = $state('');
	let schemeChoice = $state('');
	let newSchemeName = $state('');
	let result = $state<{ summary: string; logProblem: string | null; findings: GateFinding[]; rejected: ImportWrites['rejected'] } | null>(null);

	async function readText(file: File): Promise<string> {
		if (typeof file.text === 'function') return file.text();
		return new Promise((resolve, reject) => {
			const reader = new FileReader();
			reader.onload = () => resolve(String(reader.result ?? ''));
			reader.onerror = () => reject(reader.error);
			reader.readAsText(file);
		});
	}

	async function pick(file: File | undefined) {
		error = null;
		plan = null;
		if (!file) return;
		fileName = file.name;
		columnMap = {};
		importLanguage = '';
		newSchemeName = '';
		schemeChoice = '';
		headers = [];
		unknownColumns = [];
		hierarchyRows = [];
		text = '';
		try {
			if (/\.xlsx$/i.test(file.name)) {
				format = 'hierarchy';
				hierarchyRows = await readXlsxRows(file);
			} else {
				text = await readText(file);
				if (/\.csv$/i.test(file.name)) {
					const h = readCsvHeaders(text);
					if (isHierarchyCsvHeader(h.headers)) {
						format = 'hierarchy';
						hierarchyRows = parseCsv(text);
					} else {
						format = 'csv';
						headers = h.headers;
						unknownColumns = h.unknown;
					}
				} else {
					format = 'turtle';
				}
			}
			rewriteIris = false;
			fromBase = format === 'turtle' ? detectBase(text) : '';
			toBase = `${targetNamespace}#`;
		} catch (e) {
			error = e instanceof ImportRefused || e instanceof Error ? e.message : 'The file could not be read.';
		}
	}

	/** The IRI start the file's concepts share, offered as the part to replace; '' when the file cannot be read yet. */
	function detectBase(source: string): string {
		try {
			return commonImportBase(parseSkosTurtle(source));
		} catch {
			return '';
		}
	}

	function retargetOptions(): RetargetOptions {
		const options: RetargetOptions = {};
		if (rewriteIris && format === 'turtle') {
			options.fromBase = fromBase;
			options.toBase = toBase;
		}
		if (schemeChoice === NEW_SCHEME) options.scheme = { kind: 'new', name: newSchemeName, iri: newSchemeName.trim() ? conceptSchemeIri(newSchemeName.trim(), targetNamespace) : '' };
		else if (schemeChoice) options.scheme = { kind: 'existing', iri: schemeChoice };
		return options;
	}

	/** An invalid dialog-level or per-column language tag, in the user's words, or null. */
	function languageTagProblem(): string | null {
		if (format !== 'csv' && format !== 'hierarchy' && format !== 'turtle') return null;
		if (importLanguage.trim() && !isValidLangTag(importLanguage.trim())) return `Invalid language tag "${importLanguage.trim()}"`;
		for (const header of unknownColumns) {
			const mapped = columnMap[header] ?? '';
			const at = mapped.indexOf('@');
			const lang = at >= 0 ? mapped.slice(at + 1).trim() : '';
			if (lang && !isValidLangTag(lang)) return `Invalid language tag "${lang}" for column "${header}"`;
		}
		return null;
	}

	function preview() {
		error = null;
		try {
			const langProblem = languageTagProblem();
			if (langProblem) {
				error = langProblem;
				return;
			}
			let parsed;
			if (format === 'hierarchy') {
				const name = newSchemeName.trim();
				const target: SchemeTarget = { kind: 'new', name: newSchemeName, iri: name ? conceptSchemeIri(name, targetNamespace) : '' };
				const problem = retargetProblem({ scheme: target });
				if (problem) {
					error = problem;
					return;
				}
				parsed = parseHierarchyCsv(hierarchyRows, { coreBaseIri: targetNamespace, taxonomyName: name, language: importLanguage.trim() || undefined });
			} else {
				const options = retargetOptions();
				const problem = retargetProblem(options);
				if (problem) {
					error = problem;
					return;
				}
				const read =
					format === 'csv'
						? parseSkosCsv(text, { coreBaseIri: targetNamespace, existing: targetExisting.concepts, columnMap: applyDefaultLanguage(headers, columnMap, importLanguage) })
						: parseSkosTurtle(text, {}, { language: importLanguage.trim() || undefined });
				parsed = retargetImport(read, options);
			}
			plan = buildImportPlan(parsed, targetExisting);
			entryDecisions = {};
			sameAs = {};
			tab = plan.errors.length > 0 ? 'Import Log' : plan.counts.new ? 'New' : plan.counts.changed ? 'Changed' : plan.counts.conflicting ? 'Conflicting' : 'New';
			step = 2;
		} catch (e) {
			error = e instanceof ImportRefused || e instanceof Error ? e.message : 'The file could not be read.';
		}
	}

	const localName = (iri: string) => iri.split(/[#/]/).pop() ?? iri;
	const titleOf = (e: PlanEntry) => {
		if (e.kind === 'scheme') return e.imported.name[0]?.text || localName(e.iri);
		if (e.kind === 'concept') return e.imported.prefLabels.length ? conceptTitle(e.imported) : localName(e.iri);
		return e.imported.prefLabels[0]?.text || localName(e.iri);
	};
	/** Whether a file has been read (CSV/Turtle text, or the hierarchical format's rows from `.xlsx`). */
	const loaded = $derived(text !== '' || hierarchyRows.length > 0);
	const existingTitle = (iri: string) => targetExisting.concepts.find((c) => c.iri === iri)?.prefLabels[0]?.text ?? localName(iri);

	const byStatus = (status: PlanEntry['status']) => (plan?.entries ?? []).filter((e) => e.status === status);
	const writes = $derived(plan ? selectImportWrites(plan, targetExisting, { entries: entryDecisions, sameAs: Object.fromEntries(Object.entries(sameAs).filter(([, v]) => v)) }, fileName, importLanguage) : null);
	const nothingToWrite = $derived(!writes || writes.schemes.length + writes.concepts.length + writes.collections.length === 0);
	const count = (t: Tab) =>
		!plan
			? 0
			: t === 'Import Log'
				? plan.errors.length + plan.info.length
				: t === 'Skipped'
					? plan.skipped.length
					: t === 'Similar'
						? plan.similar.length
						: plan.counts[t.toLowerCase() as 'new' | 'changed' | 'conflicting'];

	async function apply() {
		if (!writes) return;
		busy = true;
		error = null;
		try {
			const { logProblem, findings } = await onApply(writes, targetNamespace);
			result = { summary: importChangeSummary(writes), logProblem, findings, rejected: writes.rejected };
			step = 3;
		} catch (e) {
			error = e instanceof Error ? e.message : 'The import failed';
		} finally {
			busy = false;
		}
	}

	function close() {
		step = 1;
		plan = null;
		text = '';
		fileName = '';
		targetNamespace = coreBaseIri;
		targetExisting = existing;
		rewriteIris = false;
		fromBase = '';
		toBase = '';
		schemeChoice = '';
		newSchemeName = '';
		headers = [];
		unknownColumns = [];
		hierarchyRows = [];
		columnMap = {};
		importLanguage = '';
		error = null;
		result = null;
		onClose();
	}
</script>

<Modal {isOpen} title="Import vocabulary" onClose={close} maxWidth="760px" dismissible={false}>
	{#if step === 1}
		<div class="step">
			<label>
				Vocabulary file
				<input
					type="file"
					accept=".ttl,.turtle,.csv,.xlsx,text/turtle,text/csv,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
					onchange={(e) => pick(e.currentTarget.files?.[0])}
				/>
			</label>
			<p class="hint">SKOS Turtle, a spreadsheet saved as CSV, or a Group/Term/Definition .xlsx spreadsheet. The file is read in your browser; nothing is changed until you choose Apply.</p>
			{#if fileName}<p>{fileName} ({format === 'csv' ? 'CSV' : format === 'hierarchy' ? 'Hierarchical (Group/Term)' : 'Turtle'})</p>{/if}
			{#if unknownColumns.length}
				<fieldset>
					<legend>Columns the import does not know</legend>
					{#each unknownColumns as header (header)}
						{@const mapped = columnMap[header] ?? ''}
						{@const at = mapped.indexOf('@')}
						{@const mappedField = at >= 0 ? mapped.slice(0, at) : mapped}
						{@const mappedLang = at >= 0 ? mapped.slice(at + 1) : ''}
						<label class="inline">
							{header}
							<select
								aria-label="Column {header}"
								value={mappedField}
								onchange={(e) => (columnMap[header] = mappedLang.trim() ? `${e.currentTarget.value}@${mappedLang.trim()}` : e.currentTarget.value)}
							>
								<option value="">(choose)</option>
								{#each COLUMN_CHOICES as choice (choice)}<option value={choice}>{choice}</option>{/each}
							</select>
							<input
								type="text"
								aria-label="Language for column {header}"
								placeholder="lang (optional)"
								list="lang-tags"
								value={mappedLang}
								oninput={(e) => (columnMap[header] = e.currentTarget.value.trim() ? `${mappedField}@${e.currentTarget.value.trim()}` : mappedField)}
							/>
						</label>
					{/each}
				</fieldset>
			{/if}
			{#if (format === 'csv' || format === 'hierarchy' || format === 'turtle') && loaded}
				<label>
					Import language
					<input type="text" aria-label="Import language" list="lang-tags" placeholder="e.g. de (optional)" bind:value={importLanguage} />
				</label>
			{/if}
			<datalist id="lang-tags">
				{#each COMMON_LANG_TAGS as tag (tag)}<option value={tag}></option>{/each}
			</datalist>
			{#if loaded}
				<fieldset class="landing">
					<legend>Where it lands</legend>
					<label>
						Vocabulary namespace
						<select value={targetNamespace} onchange={(e) => chooseNamespace(e.currentTarget.value)}>
							{#each namespaceOptions as ns (ns.baseIri)}
								<option value={ns.baseIri}>{ns.prefix || ns.baseIri}</option>
							{/each}
							{#if onMarkVocabulary && otherNamespaces.length}
								<optgroup label="Start a new vocabulary in…">
									{#each otherNamespaces as ns (ns.baseIri)}
										<option value={ns.baseIri}>{ns.prefix || ns.baseIri}</option>
									{/each}
								</optgroup>
							{/if}
						</select>
					</label>
					<p class="hint">
						{#if format === 'hierarchy'}
							Every row becomes a concept in one new scheme, named below.
						{:else}
							You can also choose the IRIs and the scheme.
						{/if}
					</p>
					{#if format === 'turtle'}
						<label class="inline">
							<input type="checkbox" bind:checked={rewriteIris} />
							Use my own IRIs instead of the file's
						</label>
						{#if rewriteIris}
							<label>
								IRI start in the file
								<input type="text" bind:value={fromBase} placeholder="http://example.org/sample#" />
							</label>
							<label>
								Replace it with
								<input type="text" bind:value={toBase} placeholder="{targetNamespace}#" />
							</label>
						{/if}
					{/if}
					{#if format === 'hierarchy'}
						<label>
							New scheme name
							<input type="text" bind:value={newSchemeName} placeholder="e.g. IKT Taxonomie" />
						</label>
					{:else}
						<label>
							Scheme for every concept
							<select bind:value={schemeChoice}>
								<option value="">As in the file</option>
								{#each targetExisting.schemes as sch (sch.iri)}<option value={sch.iri}>{schemeDisplayName(sch)}</option>{/each}
								<option value={NEW_SCHEME}>A new scheme…</option>
							</select>
						</label>
						{#if schemeChoice === NEW_SCHEME}
							<label>
								New scheme name
								<input type="text" bind:value={newSchemeName} placeholder="e.g. Asset classification" />
							</label>
						{/if}
					{/if}
				</fieldset>
			{/if}
			{#if error}<p class="error" role="alert">{error}</p>{/if}
			<div class="actions">
				<button type="button" onclick={close}>Cancel</button>
				<button type="button" onclick={preview} disabled={!loaded}>Preview import</button>
			</div>
		</div>
	{:else if step === 2 && plan}
		<div class="step">
			{#if plan.counts.skipped > 0}
				<p class="banner" role="status">
					{plan.counts.skipped} {plan.counts.skipped === 1 ? 'triple was' : 'triples were'} not imported (see Skipped).
				</p>
			{/if}
			{#if plan.errors.length > 0}
				<p class="banner error" role="alert">
					{plan.errors.length} {plan.errors.length === 1 ? 'issue' : 'issues'} found — see Import Log.
				</p>
			{/if}
			<div role="tablist" class="tabs">
				{#each TABS as t (t)}
					<button type="button" role="tab" aria-selected={tab === t} onclick={() => (tab = t)}>{t} ({count(t)})</button>
				{/each}
			</div>
			<ul class="entries">
				{#if tab === 'New'}
					{#each byStatus('new') as e (e.iri)}
						<li>
							<label class="inline">
								<input type="checkbox" aria-label="Import {titleOf(e)}" checked={entryDecisions[e.iri] !== 'skip'} onchange={(ev) => (entryDecisions[e.iri] = ev.currentTarget.checked ? 'take' : 'skip')} />
								{titleOf(e)} <span class="hint">{e.kind}</span>
								{#if e.hasDefaultedLanguage}<span class="hint">(default language)</span>{/if}
							</label>
						</li>
					{/each}
				{:else if tab === 'Changed' || tab === 'Conflicting'}
					{#each byStatus(tab === 'Changed' ? 'changed' : 'conflicting') as e (e.iri)}
						<li>
							<strong>{titleOf(e)}</strong>
							{#if e.reason}<span class="hint">{e.reason}</span>{/if}
							<ul>
								{#each e.changes as ch (ch.property + ch.after)}<li class="hint">{ch.property}: {ch.before || '(none)'} → {ch.after}{#if ch.defaulted} (default language){/if}</li>{/each}
							</ul>
							<select aria-label="Decision for {titleOf(e)}" value={entryDecisions[e.iri] ?? 'keep'} onchange={(ev) => (entryDecisions[e.iri] = ev.currentTarget.value as EntryDecision)}>
								<option value="keep">Keep existing</option>
								<option value="take">Take imported</option>
								<option value="skip">Skip</option>
							</select>
						</li>
					{/each}
				{:else if tab === 'Similar'}
					{#each plan.similar as s (s.importedIri + s.existingIri)}
						{@const title = localName(s.importedIri)}
						<li>
							<strong>{title}</strong> <span class="hint">looks like {existingTitle(s.existingIri)} ({s.match}, {s.via} label "{s.label}")</span>
							<select aria-label="Same as for {title}" value={sameAs[s.importedIri] ?? ''} onchange={(ev) => (sameAs[s.importedIri] = ev.currentTarget.value)}>
								<option value="">Import as a new concept</option>
								<option value={s.existingIri}>Same as {existingTitle(s.existingIri)}</option>
							</select>
						</li>
					{/each}
				{:else if tab === 'Skipped'}
					{#each plan.skipped as s (s.predicate)}
						<li><code>{localName(s.predicate)}</code> × {s.count}: <span class="hint">{s.reason}</span></li>
					{/each}
				{:else}
					{#each plan.errors as issue (issue.message)}<li class="error" role="alert">{issue.message}</li>{/each}
					{#each plan.info as issue (issue.message)}<li class="hint">{issue.message}</li>{/each}
				{/if}
			</ul>
			{#if error}<p class="error" role="alert">{error}</p>{/if}
			<div class="actions">
				<button type="button" onclick={() => (step = 1)}>Back</button>
				<button type="button" onclick={apply} disabled={busy || nothingToWrite}>{busy ? 'Importing…' : 'Apply import'}</button>
			</div>
		</div>
	{:else if result}
		<div class="step">
			<p role="status">{result.summary}</p>
			{#if result.logProblem}<p class="error" role="alert">{result.logProblem}</p>{/if}
			{#each result.rejected as r (r.iri)}<p class="error">{localName(r.iri)} was not imported: {r.reason}</p>{/each}
			{#if result.findings.length}
				<h3>Findings on the imported concepts</h3>
				<ul class="entries">
					{#each result.findings as f (f.gateId + f.elementIri)}
						<li>
							<span>{f.message}</span>
							<a href={appUrl(`/vocabulary?concept=${encodeURIComponent(f.elementIri)}`)}>Open</a>
						</li>
					{/each}
				</ul>
			{:else}
				<p class="hint">No gate findings on the imported concepts.</p>
			{/if}
			<div class="actions"><button type="button" onclick={close}>Done</button></div>
		</div>
	{/if}
</Modal>

<style>
	.step {
		display: flex;
		flex-direction: column;
		gap: 0.6rem;
	}

	label {
		display: flex;
		flex-direction: column;
		gap: 0.3rem;
		font-size: 0.85rem;
		color: var(--color-text-muted);
	}

	.inline {
		flex-direction: row;
		align-items: center;
		gap: 0.4rem;
	}

	input[type='text'] {
		font-family: inherit;
		font-size: 0.9rem;
		color: var(--color-text);
		background: var(--color-bg);
		border: 1px solid var(--color-border);
		border-radius: 6px;
		padding: 0.4rem 0.6rem;
	}

	input[type='file'] {
		font-size: 0.85rem;
		color: var(--color-text);
	}

	input[type='file']::file-selector-button {
		font-family: inherit;
		font-size: 0.85rem;
		color: var(--color-accent);
		background: transparent;
		border: 1px solid var(--color-accent);
		border-radius: 6px;
		padding: 0.3rem 0.7rem;
		margin-right: 0.6rem;
		cursor: pointer;
	}

	input[type='file']::file-selector-button:hover {
		background: var(--color-accent);
		color: var(--color-bg);
	}

	.hint {
		font-size: 0.8rem;
		color: var(--color-text-muted);
	}

	.banner {
		border: 1px solid var(--color-border);
		border-radius: 6px;
		padding: 0.5rem 0.75rem;
	}

	.error {
		color: var(--color-error);
		font-size: 0.85rem;
	}

	.tabs {
		display: flex;
		gap: 0.25rem;
		flex-wrap: wrap;
		border-bottom: 1px solid var(--color-border);
	}

	.tabs button {
		padding: 0.4rem 0.8rem;
		border: 1px solid transparent;
		border-bottom: none;
		border-radius: 6px 6px 0 0;
		background: transparent;
		color: var(--color-text-muted);
		font-size: 0.85rem;
		cursor: pointer;
	}

	.tabs button:hover:not([aria-selected='true']) {
		color: var(--color-text);
	}

	.tabs button[aria-selected='true'] {
		border-color: var(--color-border);
		background: var(--color-bg-secondary);
		font-weight: 600;
		color: var(--color-accent);
	}

	.entries {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		height: 18rem;
		overflow: auto;
	}

	fieldset {
		border: 1px solid var(--color-border);
		border-radius: 6px;
	}

	select {
		font-size: 0.9rem;
		color: var(--color-text);
		background: var(--color-bg);
		border: 1px solid var(--color-border);
		border-radius: 6px;
		padding: 0.3rem 0.5rem;
	}

	.actions {
		display: flex;
		justify-content: flex-end;
		gap: 0.5rem;
	}
	.actions button {
		padding: 0.3rem 0.8rem;
		border: 1px solid var(--color-accent);
		border-radius: 6px;
		background: transparent;
		color: var(--color-accent);
		font-size: 0.85rem;
	}

	.actions button:hover:not(:disabled) {
		background: var(--color-accent);
		color: var(--color-bg);
	}

	.actions button:disabled {
		opacity: 0.5;
		cursor: default;
	}

	.actions button:last-child:not(:first-child) {
		background: var(--color-accent);
		color: var(--color-bg);
	}

	.actions button:last-child:not(:first-child):hover:not(:disabled) {
		background: var(--color-accent-hover);
	}

	a {
		text-decoration: underline;
	}
</style>
