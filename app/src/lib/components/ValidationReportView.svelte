<script lang="ts" module>
	import type { ValidationFinding } from '#lib/services/validation-report-model.js';

	/** One finding of the report; defined with the report model, kept here under its old name. */
	export type ValidationViolation = ValidationFinding;

	/** A constraint the run could not check (`backend/internal/validation/check.go`'s `NotChecked`). */
	export interface NotCheckedConstraint {
		shapeIri: string;
		ruleId: string;
		construct: string;
		reason: string;
	}
</script>

<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { appUrl } from '#lib/utils/urls.js';
	import { buildFindingLink, isFindingId, parseFindingParam } from '#lib/services/finding-link.js';
	import { fetchStoredReport, reconcile } from '#lib/services/issues-client.js';
	import { issueCounts, issuesByFinding } from '#lib/services/issue-merge.js';
	import { extractLocalName } from '#lib/utils/iri.js';
	import { buildIdentitySearchUrl } from '#lib/utils/identity-search-url.js';
	import { toCurie, curieifyText, namespaceOf } from '#lib/utils/curie.js';
	import { namespaceStore } from '#lib/stores/namespace-store.svelte.js';
	import { downloadFile } from '#lib/utils/download.js';
	import { APP_VERSION } from '#lib/utils/app-version.js';
	import {
		reportToCsv,
		reportToJson,
		reportToMarkdown,
		reportToTurtle,
		exportFilename,
		type ExportKind
	} from '#lib/services/validation-report-export.js';
	import {
		groupFindings,
		summarize,
		valueCell,
		findingKey,
		filterBySeverity,
		severityLevel,
		SEVERITY_LEVELS,
		type ReportView,
		type SeverityLevel
	} from '#lib/services/validation-report-model.js';
	import { validationReportSession } from '#lib/stores/validation-report-session.svelte.js';
	import { validationReportFilterStore } from '#lib/stores/validation-report-filter-store.svelte.js';

	/**
	 * STORY-132: a "Run Validation" button runs the check and renders the resulting violation list.
	 * Since validation-issues-tracker STORY-387 the run goes through `POST /issues/reconcile`, which
	 * runs the same check as `GET /validation/report` and also creates/updates one issue per finding;
	 * each row then shows its issue and a "new issue created" tag. The report itself stays transient
	 * (spec/validation Decision 4): the findings and their issue outcomes live in memory only, while
	 * the issues are stored by the backend. Never touches `sparqlConnector` directly.
	 */

	interface Props {
		/** The raw `?finding=` value of the page URL (validation-issues-tracker STORY-390); validated here, never interpolated. */
		findingParam?: string | null;
	}

	let { findingParam = null }: Props = $props();

	let loading = $state(false);
	/** True until the stored report of the last run was asked for (nothing to ask when the tab already has one). */
	let loadingStored = $state(!validationReportSession.hasRun);
	// Report state lives in a session store, so Back from an identity page restores the report.
	const session = validationReportSession;
	const hasRun = $derived(session.hasRun);
	const fromStore = $derived(session.fromStore);
	const loadError = $derived(session.loadError);
	const violations = $derived(session.violations);
	const notChecked = $derived(session.notChecked);
	const runAt = $derived(session.runAt);
	const view = $derived(session.view);
	const folded = $derived(session.folded);

	const VIEWS: { id: ReportView; label: string }[] = [
		{ id: 'identity', label: 'Identity' },
		{ id: 'rule', label: 'Rule' },
		{ id: 'dimension', label: 'Quality dimension' },
		{ id: 'none', label: 'None' }
	];
	/** Identity blocks the reader folded (by identity IRI); display only, never part of counts or exports. */
	/** Stamped on the client when the response arrives (no backend change). */
	let exportOpen = $state(false);

	function toggleFold(key: string) {
		const next = new Set(folded);
		if (!next.delete(key)) next.add(key);
		session.folded = next;
	}

	const notCheckedShapeCount = $derived(new Set(notChecked.map((n) => n.shapeIri)).size);
	const notCheckedSummary = $derived(
		`${notChecked.length} constraint${notChecked.length === 1 ? '' : 's'} in ${notCheckedShapeCount} shape${
			notCheckedShapeCount === 1 ? '' : 's'
		} ${notChecked.length === 1 ? 'is' : 'are'} not checked by this report`
	);

	/** The header's `NamespaceFilter` hides violations by the *individual's* own namespace (not its
	 *  type's — an individual can be typed by a class from a different namespace, e.g. a
	 *  Backstage-synced individual, but it's still that individual's own namespace the user is
	 *  choosing to show/hide). An individual whose namespace can't be resolved (no registered
	 *  namespace's base matches) is never hidden — there's nothing for the filter to name it by. */
	const issues = $derived(issuesByFinding(session.issues));
	const reconciled = $derived(session.issues.length > 0);

	/** The severity levels shown; all levels (the default). A display filter only: exports follow what is on screen. */
	let severityFilter = $state<Set<SeverityLevel>>(new Set(SEVERITY_LEVELS));
	/** The severity controls and badges only appear when some shape sets `sh:severity`. */
	const hasSeverities = $derived(violations.some((v) => severityLevel(v) !== 'violation'));
	const SEVERITY_LABELS: Record<SeverityLevel, string> = { violation: 'Violation', warning: 'Warning', info: 'Info' };
	function toggleSeverity(level: SeverityLevel) {
		const next = new Set(severityFilter);
		if (!next.delete(level)) next.add(level);
		severityFilter = next;
	}

	const visibleViolations = $derived(
		filterBySeverity(
			violations.filter((v) => {
				const ns = namespaceOf(v.individualIri, namespaceStore.namespaces);
				return ns === null || !validationReportFilterStore.hiddenNamespaces.has(ns);
			}),
			severityFilter
		)
	);

	const target = $derived(parseFindingParam(new URLSearchParams(findingParam === null ? '' : { finding: findingParam })));
	const targetFinding = $derived(
		target.kind === 'ok' && hasRun && !loadError ? violations.find((v) => v.id === target.id) : undefined
	);
	const targetVisible = $derived(targetFinding ? visibleViolations.includes(targetFinding) : false);
	const targetId = $derived(target.kind === 'ok' ? target.id : '');
	let focusedRunAt: Date | null = null;
	let copiedId = $state('');
	// After a run, unfold the linked finding's identity and bring its row into view (once per run).
	$effect(() => {
		const finding = targetVisible ? targetFinding : undefined;
		if (!finding || runAt === focusedRunAt) return;
		focusedRunAt = runAt;
		if (folded.has(finding.individualIri)) {
			session.folded = new Set([...folded].filter((key) => key !== finding.individualIri));
		}
		void tick().then(() => {
			document.querySelector(`[data-finding-id="${finding.id}"]`)?.scrollIntoView({ block: 'center' });
		});
	});

	async function copyLink(id: string) {
		try {
			await navigator.clipboard.writeText(buildFindingLink(window.location.origin, id));
			copiedId = id;
		} catch {
			copiedId = '';
		}
	}

	const groups = $derived(groupFindings(visibleViolations, view));
	const summary = $derived(summarize(visibleViolations));
	const summaryText = $derived(
		`${summary.findings} finding${summary.findings === 1 ? '' : 's'} in ${summary.identities} identit${
			summary.identities === 1 ? 'y' : 'ies'
		}`
	);
	const counts = $derived(
		issueCounts(visibleViolations.map((v) => v.id), issues, session.resolvedBySystem)
	);
	const issueSummary = $derived(
		!fromStore && (reconciled || session.resolvedBySystem > 0)
			? `${counts.new} new · ${counts.tracked} tracked · ${counts.resolved} resolved since the last run`
			: ''
	);
	const severityParts = $derived(
		hasSeverities ? SEVERITY_LEVELS.map((l) => `${SEVERITY_LABELS[l]}: ${summary.bySeverity[l]}`) : []
	);
	const summaryParts = $derived(
		view === 'rule'
			? summary.byRule.map((r) => `${r.ruleId || 'No rule id'}: ${r.count}`)
			: view === 'dimension'
				? summary.byDimension.map((d) => `${d.dimension || 'Unspecified'}: ${d.count}`)
				: []
	);

	const rowKey = findingKey;

	/** What the Value column prints: literals quoted so `""` and `"  "` are visible, IRIs as CURIEs. */
	function valueText(v: ValidationViolation): string {
		const cell = valueCell(v);
		if (cell.kind === 'none') return '';
		if (cell.kind === 'literal') return `"${cell.text}"`;
		return displayIri(cell.text);
	}

	function typesOf(rows: ValidationViolation[]): string {
		return [...new Set(rows.map((r) => displayIri(r.typeIri)))].join(', ');
	}

	const canExport = $derived(hasRun && !loadError && runAt !== null);

	const EXPORTS: Record<ExportKind, { label: string; mime: string; build: typeof reportToCsv }> = {
		csv: { label: 'CSV', mime: 'text/csv;charset=utf-8', build: reportToCsv },
		json: { label: 'JSON', mime: 'application/json', build: reportToJson },
		md: { label: 'Markdown', mime: 'text/markdown;charset=utf-8', build: reportToMarkdown },
		ttl: { label: 'Turtle (sh:ValidationReport)', mime: 'text/turtle;charset=utf-8', build: reportToTurtle }
	};

	/** Exports what is on screen: the namespace-filtered findings, the chosen view, plus notChecked. */
	function exportAs(kind: ExportKind) {
		exportOpen = false;
		if (!runAt) return;
		const { mime, build } = EXPORTS[kind];
		const text = build({
			findings: visibleViolations,
			notChecked,
			view,
			runAt,
			appVersion: APP_VERSION,
			hiddenNamespaces: [...validationReportFilterStore.hiddenNamespaces],
			issues
		});
		downloadFile(exportFilename(kind, runAt), text, mime);
	}

	function exportPdf() {
		exportOpen = false;
		window.print();
	}

	async function runValidation() {
		session.folded = new Set();
		loading = true;
		session.loadError = null;
		try {
			// Namespace prefixes for the CURIE-compacted display below — usually already loaded by
			// `+layout.svelte`'s own `ensureLoaded()` call, but calling it again here is a no-op once
			// loaded and keeps this component correct standalone.
			const [data] = await Promise.all([reconcile((...args) => fetch(...args)), namespaceStore.ensureLoaded()]);
			session.violations = Array.isArray(data?.violations) ? data.violations : [];
			session.notChecked = Array.isArray(data?.notChecked) ? data.notChecked : [];
			session.issues = Array.isArray(data?.issues) ? data.issues : [];
			session.resolvedBySystem = typeof data?.resolvedBySystem === 'number' ? data.resolvedBySystem : 0;
			session.runAt = new Date();
			session.fromStore = false;
		} catch (err) {
			session.loadError = err instanceof Error ? err.message : 'Failed to run validation';
			session.violations = [];
			session.notChecked = [];
			session.issues = [];
			session.resolvedBySystem = 0;
		} finally {
			session.hasRun = true;
			loading = false;
		}
	}

	/** Opens with the findings of the last run, which the backend keeps with the issues (STORY-393). */
	onMount(() => {
		if (!loadingStored) return;
		fetchStoredReport((...args) => fetch(...args))
			.then((stored) => {
				// A run started meanwhile, or one that came back first, wins.
				if (session.hasRun || !stored.runAt) return;
				session.violations = Array.isArray(stored.violations) ? stored.violations : [];
				session.notChecked = Array.isArray(stored.notChecked) ? stored.notChecked : [];
				session.issues = Array.isArray(stored.issues) ? stored.issues : [];
				session.resolvedBySystem = 0;
				session.runAt = new Date(stored.runAt);
				session.fromStore = true;
				session.hasRun = true;
			})
			.catch((err) => {
				if (session.hasRun) return;
				session.loadError = `The last report could not be loaded: ${err instanceof Error ? err.message : 'unknown error'}. Run Validation to create a new one.`;
			})
			.finally(() => (loadingStored = false));
	});

	/** `prefix:LocalName` display for a type/path IRI — falls back to a bare local name when no
	 *  registered namespace's base matches (e.g. an external vocabulary IRI). */
	function displayIri(iri: string): string {
		const curie = toCurie(iri, namespaceStore.namespaces);
		return curie === iri ? extractLocalName(iri) : curie;
	}

	/** The individual's real `rdfs:label` when it has one; otherwise its CURIE, which is more useful
	 *  here than a fabricated "Title Case" guess at a label. */
	function displayIndividual(v: ValidationViolation): string {
		return v.individualLabel && v.individualLabel.trim() ? v.individualLabel : displayIri(v.individualIri);
	}

	function displayMessage(message: string): string {
		return curieifyText(message, namespaceStore.namespaces);
	}
</script>

{#snippet findingsTable(rows: ValidationViolation[], withIdentity: boolean)}
	<!-- Fixed layout and shared column widths, so the columns line up across all tables of the report. -->
	<table class="findings" class:with-identity={withIdentity} class:with-issues={reconciled}>
		<thead>
			<tr>
				{#if withIdentity}
					<th class="col-identity">Identity</th>
					<th class="col-type">Type</th>
				{/if}
				<th class="col-message">Message</th>
				<th class="col-rule">Rule</th>
				<th class="col-path">Path</th>
				<th class="col-constraint">Constraint</th>
				<th class="col-value">Value</th>
				{#if reconciled}<th class="col-issue">Issue</th>{/if}
			</tr>
		</thead>
		<tbody>
			{#each rows as v (rowKey(v))}
				<tr data-finding-id={v.id} class:focused-finding={targetVisible && v.id === targetId}>
					{#if withIdentity}
						<td>
							<a href={buildIdentitySearchUrl({ node: v.individualIri })} title={v.individualIri}>
								{displayIndividual(v)}
							</a>
						</td>
						<td title={v.typeIri}>{displayIri(v.typeIri)}</td>
					{/if}
					<td>
						{#if severityLevel(v) !== 'violation'}
							<span class="severity-badge severity-{severityLevel(v)}">{SEVERITY_LABELS[severityLevel(v)]}</span>
						{/if}
						{displayMessage(v.message)}
						{#if isFindingId(v.id)}
							<button type="button" class="copy-link no-print" aria-label="Copy link to this finding" onclick={() => void copyLink(v.id)}>
								{copiedId === v.id ? 'Copied' : 'Copy link'}
							</button>
						{/if}
					</td>
					<td title={v.shapeIri}>{v.ruleId}</td>
					<td title={v.path}>{displayIri(v.path)}</td>
					<td>{v.constraint}</td>
					<td class="value">{valueText(v)}</td>
					{#if reconciled}
						{@const issue = issues.get(v.id)}
						<td class="issue">
							{#if issue}
								<a class="issue-link" href={appUrl(`/issues?issue=${encodeURIComponent(issue.issueId)}`)}>{issue.issueId}</a>
								{#if issue.assignee}<span class="issue-assignee">{issue.assignee}</span>{/if}
								{#if issue.externalUrl}
									<a class="issue-external" href={issue.externalUrl} target="_blank" rel="noopener noreferrer">ticket</a>
								{/if}
								{#if issue.isNew}<span class="new-issue-tag">new issue created</span>{/if}
							{/if}
						</td>
					{/if}
				</tr>
			{/each}
		</tbody>
	</table>
{/snippet}

{#snippet notCheckedTable()}
	<table class="not-checked">
		<thead>
			<tr><th>Rule</th><th>Construct</th><th>Reason</th></tr>
		</thead>
		<tbody>
			{#each notChecked as n, i (i)}
				<tr>
					<td title={n.shapeIri}>{n.ruleId || displayIri(n.shapeIri)}</td>
					<td>{n.construct}</td>
					<td>{n.reason}</td>
				</tr>
			{/each}
		</tbody>
	</table>
{/snippet}

<div class="report">
	{#if canExport && runAt}
		<div class="print-header print-only">
			<h2>Validation report</h2>
			<p>Run {runAt.toISOString()} · App version {APP_VERSION}</p>
			<p>Result: {summaryText}</p>
		</div>
	{/if}
	<div class="toolbar no-print">
		<button type="button" class="run-btn" onclick={() => void runValidation()} disabled={loading}>
			{loading ? 'Running…' : 'Run Validation'}
		</button>
		{#if runAt && !loadError}
			<span class="last-run">Last run {runAt.toLocaleString()}</span>
		{/if}
		<div class="export no-print">
			<button
				type="button"
				class="export-btn"
				aria-haspopup="menu"
				aria-expanded={exportOpen}
				disabled={!canExport}
				onclick={() => (exportOpen = !exportOpen)}
			>
				Export
			</button>
			{#if exportOpen && canExport}
				<div class="export-menu" role="menu">
					{#each Object.entries(EXPORTS) as [kind, entry] (kind)}
						<button type="button" role="menuitem" onclick={() => exportAs(kind as ExportKind)}>{entry.label}</button>
					{/each}
					<button type="button" role="menuitem" onclick={exportPdf}>PDF</button>
				</div>
			{/if}
		</div>
	</div>

	{#if target.kind === 'malformed'}
		<p class="notice no-print">This is not a valid finding link, so no finding is highlighted.</p>
	{:else if target.kind === 'ok' && !loadingStored}
		{#if !hasRun}
			<p class="notice no-print">
				Run validation to locate this finding.
				<button type="button" onclick={() => void runValidation()} disabled={loading}>Run validation to locate it</button>
			</p>
		{:else if !loadError && !targetFinding}
			<p class="notice no-print">
				This finding is not in this run; it may have been resolved.
				<a href={appUrl('/issues')}>Open the issues</a>
			</p>
		{:else if targetFinding && !targetVisible}
			<p class="notice no-print">This finding is hidden by the namespace filter.</p>
		{/if}
	{/if}

	{#if hasRun && !loadError && notChecked.length > 0}
		<div class="no-print">
		<details class="banner">
			<summary>{notCheckedSummary}</summary>
			{@render notCheckedTable()}
		</details>
		</div>
		<div class="print-only">
			<p class="print-note">Note: {notCheckedSummary}.</p>
			{@render notCheckedTable()}
		</div>
	{/if}

	{#if loadError}
		<p class="error">{loadError}</p>
	{:else if loadingStored}
		<p class="hint">Loading the last report…</p>
	{:else if !hasRun}
		<p class="hint">Click "Run Validation" to check every identity against its SHACL shapes.</p>
	{:else if violations.length === 0}
		<p class="hint">
			{notChecked.length > 0
				? 'No violations found among the checked constraints.'
				: 'No violations found — every identity conforms to its shapes.'}
		</p>
	{:else if visibleViolations.length === 0}
		<p class="hint">
			{violations.length} violation{violations.length === 1 ? '' : 's'} found, but every one is hidden by the
			current {severityFilter.size > 0 && severityFilter.size < SEVERITY_LEVELS.length ? 'namespace or severity' : 'namespace'} filter.
			{#if severityFilter.size > 0 && severityFilter.size < SEVERITY_LEVELS.length}
				<button type="button" onclick={() => (severityFilter = new Set(SEVERITY_LEVELS))}>Show all severities</button>
			{/if}
		</p>
	{:else}
		<div class="view-bar no-print">
			<div class="group-by" role="radiogroup" aria-label="Group by">
				<span class="group-by-label">Group by</span>
				{#each VIEWS as option (option.id)}
					<label>
						<input type="radio" name="report-view" value={option.id} bind:group={session.view} onchange={() => (session.folded = new Set())} />
						{option.label}
					</label>
				{/each}
			</div>
			{#if hasSeverities}
				<div class="group-by severity-filter" role="group" aria-label="Severity">
					<span class="group-by-label">Severity</span>
					{#each SEVERITY_LEVELS as level (level)}
						<label>
							<input type="checkbox" checked={severityFilter.size === 0 || severityFilter.has(level)} onchange={() => toggleSeverity(level)} />
							{SEVERITY_LABELS[level]}
						</label>
					{/each}
				</div>
			{/if}
		</div>
		<p class="summary no-print">
			<span>{summaryText}</span>
			{#if view === 'identity'}
				<span class="fold-all">
					<button type="button" onclick={() => (session.folded = new Set(groups.map((g) => g.key)))}>Collapse all</button>
					<button type="button" onclick={() => (session.folded = new Set())}>Expand all</button>
				</span>
			{/if}
			{#each severityParts as part (part)}
				<span class="summary-part severity-part">{part}</span>
			{/each}
			{#each summaryParts as part (part)}
				<span class="summary-part">{part}</span>
			{/each}
			{#if issueSummary}<span class="summary-part issue-summary">{issueSummary}</span>{/if}
		</p>
		{#if view === 'identity'}
			{#each groups as group (group.key)}
				<section class="identity-block">
					<h3 class="identity-heading">
						<button
							type="button"
							class="fold-btn no-print"
							class:is-folded={folded.has(group.key)}
							aria-expanded={!folded.has(group.key)}
							aria-label="{displayIndividual(group.findings[0])} findings"
							onclick={() => toggleFold(group.key)}
						></button>
						<a href={buildIdentitySearchUrl({ node: group.key })} title={group.key}>
							{displayIndividual(group.findings[0])}
						</a>
						<span class="identity-type">{typesOf(group.findings)}</span>
						<span class="identity-count">
							{group.findings.length} finding{group.findings.length === 1 ? '' : 's'}
						</span>
					</h3>
					<div class="block-body" class:folded={folded.has(group.key)}>
						{@render findingsTable(group.findings, false)}
					</div>
				</section>
			{/each}
		{:else if view === 'none'}
			{@render findingsTable(visibleViolations, true)}
		{:else}
			{#each groups as group (group.key)}
				<h3 class="group-heading">{group.title} ({group.findings.length})</h3>
				{@render findingsTable(group.findings, true)}
			{/each}
		{/if}
	{/if}
</div>

<style>
	.report {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
	}

	.toolbar {
		display: flex;
		gap: 0.5rem;
	}

	.export {
		position: relative;
	}

	.export-btn {
		padding: 0.5rem 0.9rem;
		border: 1px solid var(--color-border);
		border-radius: 6px;
		background: transparent;
		color: var(--color-text);
		font-size: 0.9rem;
		cursor: pointer;
	}

	.export-btn:disabled {
		opacity: 0.6;
		cursor: default;
	}

	.export-menu {
		position: absolute;
		top: 100%;
		left: 0;
		z-index: 10;
		display: flex;
		flex-direction: column;
		min-width: 9rem;
		margin-top: 0.25rem;
		border: 1px solid var(--color-border);
		border-radius: 6px;
		background: var(--color-bg-secondary);
	}

	.export-menu button {
		padding: 0.45rem 0.8rem;
		border: none;
		background: transparent;
		color: var(--color-text);
		font-size: 0.85rem;
		text-align: left;
		cursor: pointer;
	}

	.export-menu button:hover {
		background: var(--color-border);
	}

	.run-btn {
		padding: 0.5rem 0.9rem;
		border: 1px solid var(--color-accent);
		border-radius: 6px;
		background: transparent;
		color: var(--color-accent);
		font-size: 0.9rem;
		cursor: pointer;
	}

	.run-btn:hover:not(:disabled) {
		background: var(--color-accent);
		color: var(--color-bg-secondary);
	}

	.run-btn:disabled {
		opacity: 0.6;
		cursor: default;
	}

	.last-run {
		align-self: center;
		margin-left: auto;
		font-size: 0.85rem;
		color: var(--color-text-muted);
	}

	.notice {
		margin: 0;
		padding: 0.5rem 0.75rem;
		border: 1px solid var(--color-border);
		border-radius: 6px;
		font-size: 0.9rem;
		color: var(--color-text);
	}

	.notice button,
	.copy-link {
		padding: 0.1rem 0.5rem;
		border: 1px solid var(--color-border);
		border-radius: 4px;
		background: transparent;
		color: var(--color-text-muted);
		font-size: 0.75rem;
		cursor: pointer;
	}

	.copy-link {
		display: block;
		margin-top: 0.25rem;
	}

	tr.focused-finding td {
		background: var(--color-hover);
	}

	.hint {
		color: var(--color-text-muted);
		font-size: 0.9rem;
	}

	.error {
		color: var(--color-error);
		font-size: 0.9rem;
	}

	.banner {
		border: 1px solid var(--color-warning);
		border-radius: 6px;
		background: var(--color-warning-bg);
		color: var(--color-text);
		padding: 0.5rem 0.75rem;
		font-size: 0.9rem;
	}

	.banner summary {
		cursor: pointer;
		color: var(--color-warning);
		font-weight: 600;
	}

	.group-by {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.9rem;
		font-size: 0.85rem;
		color: var(--color-text-muted);
	}

	.group-by label {
		display: flex;
		align-items: center;
		gap: 0.3rem;
	}

	.severity-badge {
		display: inline-block;
		margin-right: 0.4rem;
		padding: 0 0.4rem;
		border-radius: 999px;
		font-size: 0.72rem;
		font-weight: 600;
	}

	.severity-warning {
		color: var(--color-warning);
		background: var(--color-warning-bg);
	}

	.severity-info {
		color: var(--color-text-muted);
		background: var(--color-primary);
		border: 1px solid var(--color-border);
	}

	.summary {
		display: flex;
		flex-wrap: wrap;
		gap: 0.3rem 1rem;
		margin: 0;
		font-size: 0.9rem;
		font-weight: 600;
		color: var(--color-text);
	}

	.summary-part {
		font-weight: 400;
		color: var(--color-text-muted);
	}

	.identity-block {
		border: 1px solid var(--color-border);
		border-radius: 6px;
		padding: 0.25rem 0.75rem 0.5rem;
	}

	.identity-heading {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0.25rem 0.75rem;
		margin: 0.4rem 0;
		font-size: 0.95rem;
		color: var(--color-text);
	}

	.identity-type,
	.identity-count {
		font-size: 0.8rem;
		font-weight: 400;
		color: var(--color-text-muted);
	}

	.fold-all {
		display: flex;
		gap: 0.4rem;
		font-weight: 400;
	}

	.fold-all button {
		padding: 0.15rem 0.5rem;
		border: 1px solid var(--color-border);
		border-radius: 4px;
		background: transparent;
		color: var(--color-text-muted);
		font-size: 0.8rem;
		cursor: pointer;
	}

	.fold-btn {
		width: 1.25rem;
		height: 1.25rem;
		padding: 0;
		border: none;
		background: transparent;
		color: var(--color-text-muted);
		cursor: pointer;
	}

	.fold-btn::before {
		content: '▾';
	}

	.fold-btn.is-folded::before {
		content: '▸';
	}

	.block-body.folded {
		display: none;
	}

	table.findings {
		table-layout: fixed;
	}

	.col-message {
		width: 34%;
	}

	.col-rule {
		width: 16%;
	}

	.col-path {
		width: 16%;
	}

	.col-constraint {
		width: 10%;
	}

	.col-value {
		width: 24%;
	}

	.with-identity .col-identity {
		width: 12%;
	}

	.with-identity .col-type {
		width: 10%;
	}

	.with-identity .col-message {
		width: 26%;
	}

	.with-identity .col-rule {
		width: 12%;
	}

	.with-identity .col-path {
		width: 12%;
	}

	.with-identity .col-constraint {
		width: 8%;
	}

	.with-identity .col-value {
		width: 20%;
	}

	table.findings td {
		overflow-wrap: anywhere;
	}

	.with-issues .col-message {
		width: 26%;
	}

	.with-issues .col-rule,
	.with-issues .col-path {
		width: 14%;
	}

	.with-issues .col-constraint {
		width: 8%;
	}

	.with-issues .col-value {
		width: 20%;
	}

	.with-issues .col-issue {
		width: 18%;
	}

	.with-issues.with-identity .col-identity {
		width: 10%;
	}

	.with-issues.with-identity .col-type {
		width: 8%;
	}

	.with-issues.with-identity .col-message {
		width: 22%;
	}

	.with-issues.with-identity .col-rule,
	.with-issues.with-identity .col-path {
		width: 10%;
	}

	.with-issues.with-identity .col-constraint {
		width: 7%;
	}

	.with-issues.with-identity .col-value {
		width: 15%;
	}

	td.issue {
		display: table-cell;
		font-size: 0.85rem;
	}

	.new-issue-tag {
		display: inline-block;
		margin-top: 0.2rem;
		padding: 0.05rem 0.45rem;
		border-radius: 4px;
		background: var(--issue-new-bg);
		color: var(--issue-new-fg);
		font-size: 0.78rem;
		font-weight: 600;
	}

	.issue-assignee {
		margin-left: 0.3rem;
		color: var(--color-text-muted);
	}

	td.value {
		font-family: monospace;
		white-space: pre-wrap;
		word-break: break-word;
	}

	.group-heading {
		margin: 0.5rem 0 0;
		font-size: 0.95rem;
		color: var(--color-text);
	}

	.not-checked {
		margin-top: 0.5rem;
	}

	table {
		width: 100%;
		border-collapse: collapse;
		font-size: 0.85rem;
	}

	th {
		text-align: left;
		color: var(--color-text-muted);
		font-weight: 600;
		font-size: 0.75rem;
		text-transform: uppercase;
		letter-spacing: 0.03em;
		padding: 0.4rem 0.6rem;
		border-bottom: 1px solid var(--color-border);
	}

	td {
		padding: 0.5rem 0.6rem;
		border-bottom: 1px solid var(--color-border);
		color: var(--color-text);
		vertical-align: top;
	}

	tr:last-child td {
		border-bottom: none;
	}

	td a {
		color: var(--color-accent);
	}

	.print-only {
		display: none;
	}

	@media print {
		.no-print {
			display: none !important;
		}
		.print-only {
			display: block;
		}
		.print-header h2,
		.print-header p {
			margin: 0 0 0.25rem;
		}
		.block-body.folded {
			display: block !important;
		}
		.identity-block {
			break-inside: avoid;
			border-color: #999;
		}
		tr {
			break-inside: avoid;
		}
		thead {
			display: table-header-group;
		}
		.report,
		td,
		th,
		.group-heading,
		.identity-heading,
		.identity-type,
		.identity-count,
		.print-note {
			background: #fff;
			color: #000;
		}
		td,
		th {
			border-bottom-color: #bbb;
		}
		td a {
			color: #000;
			text-decoration: none;
		}
	}
</style>
