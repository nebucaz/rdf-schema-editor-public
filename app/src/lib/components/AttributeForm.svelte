<script lang="ts">
	import { XSD_DATATYPES, type XsdDatatype } from '#lib/utils/iri.js';
	import type { ShapeSeverity } from '#lib/services/shape-severity.js';
	import {
		NODE_KINDS,
		PATTERN_FLAGS,
		RANGE_FIELDS,
		supportsRange,
		validateRange,
		type RangeKey,
		nodeKindAllows,
		patternDialectWarning,
		patternMatches,
		validateAllowedValue,
		validateLengths,
		validatePattern,
		type AttributeFacets,
		type NodeKindName
	} from '#lib/services/shape-facets.js';
	import { summarizeConstraint } from '#lib/services/constraint-summary.js';
	import type { ShapeExtras } from '#lib/services/shape-hints.js';
	import ConstraintSummary from './ConstraintSummary.svelte';
	import SeveritySelect from './SeveritySelect.svelte';
	import AllowedValuesField from './AllowedValuesField.svelte';
	import LanguageListField from './LanguageListField.svelte';

	interface Props {
		initialName?: string;
		initialDatatype?: XsdDatatype;
		initialRequired?: boolean;
		initialRepeatable?: boolean;
		/** Whether this attribute is required as a class-level value on direct subclasses of its
		 *  owning class, independent of `initialRequired`'s instance-level meaning — see
		 *  `REQUIRED_FOR_SUBCLASSES_PREDICATE_IRI` in `utils/iri.ts`. */
		initialRequiredForSubclasses?: boolean;
		/** The property's current `rse:sourceField` mapping information (STORY-102), empty when
		 *  unset. */
		initialSourceField?: string;
		/** Whether repeated values of this property should be merged into one Properties-page row
		 *  (`GROUP_ON_ONE_LINE_PREDICATE_IRI`/`DISPLAY_AS_CHIPS_PREDICATE_IRI`, `utils/iri.ts`),
		 *  comma-joined or as chips respectively. */
		initialGroupOnOneLine?: boolean;
		initialDisplayAsChips?: boolean;
		/** `sh:severity` of the attribute's constraints; Violation (the default) writes nothing. */
		initialSeverity?: ShapeSeverity;
		/** Value facets of the attribute's property shape (allowed values, ...), read when the edit form opens. */
		initialFacets?: AttributeFacets;
		/** Hints and verbatim other constructs of the attribute's property shape, read when the edit form opens (STORY-507/508). */
		shapeExtras?: ShapeExtras;
		/** Declared `owl:FunctionalProperty` (ontologist STORY-505). */
		initialFunctional?: boolean;
		submitLabel: string;
		onSubmit: (
			name: string,
			datatype: XsdDatatype,
			required: boolean,
			repeatable: boolean,
			sourceField: string,
			requiredForSubclasses: boolean,
			groupOnOneLine: boolean,
			displayAsChips: boolean,
			severity: ShapeSeverity,
			facets: AttributeFacets,
			functional: boolean
		) => Promise<void>;
		onCancel: () => void;
	}

	let {
		initialName = '',
		initialDatatype = 'string',
		initialRequired = false,
		initialRepeatable = false,
		initialRequiredForSubclasses = false,
		initialSourceField = '',
		initialGroupOnOneLine = false,
		initialDisplayAsChips = false,
		initialSeverity = 'violation',
		initialFacets = {},
		shapeExtras,
		initialFunctional = false,
		submitLabel,
		onSubmit,
		onCancel
	}: Props = $props();

	let name = $state(initialName);
	let datatype = $state<XsdDatatype>(initialDatatype);
	let required = $state(initialRequired);
	let repeatable = $state(initialRepeatable);
	let requiredForSubclasses = $state(initialRequiredForSubclasses);
	let sourceField = $state(initialSourceField);
	let groupOnOneLine = $state(initialGroupOnOneLine);
	let displayAsChips = $state(initialDisplayAsChips);
	let severity = $state<ShapeSeverity>(initialSeverity);
	let functional = $state(initialFunctional);
	let allowedValues = $state<string[]>([...(initialFacets.allowedValues ?? [])]);
	let allowedValuesNotice = $state<string | null>(null);
	let nodeKind = $state<NodeKindName | ''>(initialFacets.nodeKind ?? '');
	let minLength = $state<number | null>(initialFacets.minLength ?? null);
	let maxLength = $state<number | null>(initialFacets.maxLength ?? null);
	let pattern = $state(initialFacets.pattern ?? '');
	let flags = $state<string[]>([...(initialFacets.flags ?? '')]);
	let testValue = $state('');
	let languageIn = $state<string[]>([...(initialFacets.languageIn ?? [])]);
	let range = $state<Record<RangeKey, string>>({
		minInclusive: initialFacets.minInclusive ?? '',
		maxInclusive: initialFacets.maxInclusive ?? '',
		minExclusive: initialFacets.minExclusive ?? '',
		maxExclusive: initialFacets.maxExclusive ?? ''
	});
	const rangeFacets = $derived<AttributeFacets>(
		supportsRange(datatype) ? Object.fromEntries(RANGE_FIELDS.filter((f) => range[f.key].trim() !== '').map((f) => [f.key, range[f.key].trim()])) : {}
	);
	const rangeError = $derived(validateRange(rangeFacets, datatype));

	const flagString = $derived(PATTERN_FLAGS.map((f) => f.value).filter((f) => flags.includes(f)).join(''));
	const lengthError = $derived(validateLengths(minLength ?? undefined, maxLength ?? undefined));
	const patternError = $derived(validatePattern(pattern, flagString));
	const patternWarning = $derived(pattern && !patternError ? patternDialectWarning(pattern) : null);
	const testResult = $derived(pattern && testValue !== '' && !patternError ? patternMatches(pattern, flagString, testValue) : null);
	const summary = $derived(
		summarizeConstraint({
			datatype,
			minCount: required ? 1 : undefined,
			maxCount: repeatable ? undefined : 1,
			severity,
			facets: currentFacets(),
			name: shapeExtras?.name,
			description: shapeExtras?.description,
			unsupported: shapeExtras?.unsupported
		})
	);
	let error = $state<string | null>(null);
	let submitting = $state(false);

	/** A new datatype keeps the allowed values that are still valid for it and says how many it dropped. */
	function onDatatypeChange(next: XsdDatatype) {
		const kept = allowedValues.filter((v) => validateAllowedValue(v, next) === null);
		const dropped = allowedValues.length - kept.length;
		allowedValuesNotice = dropped ? `Removed ${dropped} allowed value(s) not valid for ${next}.` : null;
		allowedValues = kept;
	}

	function currentFacets(): AttributeFacets {
		return {
			...(allowedValues.length ? { allowedValues: [...allowedValues] } : {}),
			...(nodeKind ? { nodeKind } : {}),
			...rangeFacets,
			...(datatype === 'string' && languageIn.length ? { languageIn: [...languageIn] } : {}),
			...(minLength !== null ? { minLength } : {}),
			...(maxLength !== null ? { maxLength } : {}),
			...(pattern ? { pattern, ...(flagString ? { flags: flagString } : {}) } : {})
		};
	}

	async function handleSubmit(event: SubmitEvent) {
		event.preventDefault();
		if (!name.trim()) {
			error = 'Name must not be empty';
			return;
		}
		if (lengthError || patternError || rangeError) {
			error = lengthError ?? patternError ?? rangeError;
			return;
		}
		error = null;
		submitting = true;
		try {
			await onSubmit(
				name.trim(),
				datatype,
				required,
				repeatable,
				sourceField.trim(),
				requiredForSubclasses,
				repeatable && groupOnOneLine,
				repeatable && displayAsChips,
				severity,
				currentFacets(),
				functional
			);
		} catch (err) {
			error = err instanceof Error ? err.message : 'Something went wrong';
		} finally {
			submitting = false;
		}
	}
</script>

<form onsubmit={handleSubmit}>
	<label>
		Name
		<input type="text" bind:value={name} placeholder="e.g. birthDate" />
	</label>
	<label>
		Datatype
		<select bind:value={datatype} onchange={(e) => onDatatypeChange(e.currentTarget.value as XsdDatatype)}>
			{#each XSD_DATATYPES as dt (dt)}
				<option value={dt}>{dt}</option>
			{/each}
		</select>
	</label>
	<label class="checkbox">
		<input type="checkbox" bind:checked={required} />
		Required (sh:minCount 1)
	</label>
	<label class="checkbox">
		<input type="checkbox" bind:checked={repeatable} />
		Repeatable (allows multiple values)
	</label>
	<label class="checkbox">
		<input type="checkbox" bind:checked={functional} />
		At most one value (functional)
	</label>
	<p class="hint">
		Declares <code>owl:FunctionalProperty</code>. The check on data is <code>sh:maxCount 1</code>; this app does no reasoning from the declaration.
	</p>
	{#if repeatable}
		<label class="checkbox">
			<input type="checkbox" bind:checked={groupOnOneLine} />
			Group values on one line (comma-separated)
		</label>
		<label class="checkbox">
			<input type="checkbox" bind:checked={displayAsChips} />
			Display values as chips
		</label>
		<p class="hint">
			Applies to the Identities resource page's Properties table. With neither checked, each value
			shows as its own row. "Display as chips" also groups the values, even without "Group values on
			one line" checked.
		</p>
	{/if}
	<label class="checkbox">
		<input type="checkbox" bind:checked={requiredForSubclasses} />
		Required for direct subclasses
	</label>
	<p class="hint">
		When checked, every class directly declared <code>rdfs:subClassOf</code> this one must set its own
		value for this attribute at the class level — instances are never asked for it, regardless of the
		"Required" checkbox above.
	</p>
	<AllowedValuesField bind:values={allowedValues} {datatype} notice={allowedValuesNotice} />
	{#if datatype === 'string'}
		<LanguageListField bind:tags={languageIn} />
	{/if}
	{#if supportsRange(datatype)}
		<fieldset class="facet">
			<legend>Value range</legend>
			<div class="row">
				{#each RANGE_FIELDS as field (field.key)}
					<label>
						{field.label}
						<input type="text" bind:value={range[field.key]} placeholder={datatype === 'date' ? 'YYYY-MM-DD' : datatype === 'dateTime' ? 'YYYY-MM-DDThh:mm:ss' : 'a number'} />
					</label>
				{/each}
			</div>
			{#if rangeError}<p class="error">{rangeError}</p>{/if}
			<p class="hint">Values are compared as {datatype === 'date' || datatype === 'dateTime' ? 'dates' : 'numbers'}, not as text. Leave a bound empty to leave that side open.</p>
		</fieldset>
	{/if}
	<fieldset class="facet">
		<legend>Length and pattern</legend>
		<div class="row">
			<label>
				Minimum length
				<input type="number" min="0" step="1" bind:value={minLength} />
			</label>
			<label>
				Maximum length
				<input type="number" min="0" step="1" bind:value={maxLength} />
			</label>
		</div>
		{#if lengthError}<p class="error">{lengthError}</p>{/if}
		<label>
			Pattern
			<input type="text" bind:value={pattern} placeholder="e.g. ^[A-Z]{'{'}3{'}'}-[0-9]+$" />
		</label>
		<div class="flags">
			{#each PATTERN_FLAGS as flag (flag.value)}
				<label class="checkbox">
					<input type="checkbox" value={flag.value} bind:group={flags} />
					{flag.label}
				</label>
			{/each}
		</div>
		{#if patternError}<p class="error">{patternError}</p>{/if}
		{#if patternWarning}<p class="hint">{patternWarning}</p>{/if}
		<label>
			Test value
			<input type="text" bind:value={testValue} placeholder="Try a value against the pattern" />
		</label>
		{#if testResult !== null}
			<p class={testResult ? 'hint' : 'error'}>{testResult ? 'Matches' : 'Does not match'}</p>
		{/if}
		<p class="hint">
			Lengths count characters. The pattern is searched anywhere in the value (anchor it with ^ and $). The browser
			test uses JavaScript's regular expressions, the validation engine uses Go's: lookahead, lookbehind and
			backreferences only work in the test.
		</p>
	</fieldset>
	<label>
		Node kind
		<select bind:value={nodeKind}>
			<option value="">No restriction</option>
			{#each NODE_KINDS as kind (kind.value)}
				<option value={kind.value}>{kind.label} (sh:{kind.value})</option>
			{/each}
		</select>
	</label>
	{#if nodeKind && !nodeKindAllows(nodeKind, 'literal')}
		<p class="hint">Every value of an attribute is a literal, so this kind makes every value a finding.</p>
	{/if}
	<SeveritySelect bind:value={severity} />
	<label>
		Mapping information
		<textarea
			bind:value={sourceField}
			rows="3"
			placeholder="e.g. spec.type"
		></textarea>
		<span class="hint">
			Tells the ingestion source configured for this class how to populate this property from its
			own data. The exact syntax — a field path, a JSON pointer, a query, or something else — is
			up to that source to interpret. Leave empty to leave this property unmapped.
		</span>
	</label>
	<ConstraintSummary {summary} />
	{#if error}
		<p class="error">{error}</p>
	{/if}
	<div class="actions">
		<button type="button" class="secondary" onclick={onCancel} disabled={submitting}>Cancel</button>
		<button type="submit" class="primary" disabled={submitting}>{submitting ? 'Saving…' : submitLabel}</button>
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

	label.checkbox {
		flex-direction: row;
		align-items: center;
		gap: 0.5rem;
	}

	input[type='text'],
	select,
	textarea {
		font-size: 0.95rem;
		color: var(--color-text);
		background: var(--color-bg);
		border: 1px solid var(--color-border);
		border-radius: 6px;
		padding: 0.5rem 0.65rem;
	}

	textarea {
		font-family: inherit;
		resize: vertical;
	}

	fieldset.facet {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		border: 1px solid var(--color-border);
		border-radius: 6px;
		padding: 0.6rem 0.75rem;
	}

	fieldset.facet legend {
		font-size: 0.85rem;
		color: var(--color-text-muted);
		padding: 0 0.25rem;
	}

	.row,
	.flags {
		display: flex;
		gap: 0.75rem;
		flex-wrap: wrap;
	}

	.row label {
		flex: 1;
	}

	input[type='number'] {
		font-size: 0.95rem;
		color: var(--color-text);
		background: var(--color-bg);
		border: 1px solid var(--color-border);
		border-radius: 6px;
		padding: 0.5rem 0.65rem;
	}

	.error {
		color: var(--color-error);
		font-size: 0.85rem;
	}

	.hint {
		font-size: 0.78rem;
		color: var(--color-text-muted);
		opacity: 0.85;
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
