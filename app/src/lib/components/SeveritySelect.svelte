<script lang="ts">
	import type { ShapeSeverity } from '#lib/services/shape-severity.js';

	interface Props {
		value: ShapeSeverity;
		id?: string;
	}

	let { value = $bindable('violation'), id }: Props = $props();
</script>

<label class="severity">
	Severity
	<select {id} bind:value>
		<option value="violation">Violation</option>
		<option value="warning">Warning</option>
		<option value="info">Info</option>
	</select>
</label>
<p class="hint">
	How serious a finding of this constraint is in the validation report (<code>sh:severity</code>). Violation is the default and
	writes nothing.
</p>

<style>
	.severity {
		display: flex;
		flex-direction: column;
		gap: 0.35rem;
		font-size: 0.85rem;
		color: var(--color-text-muted);
	}

	select {
		font-size: 0.95rem;
		color: var(--color-text);
		background: var(--color-bg);
		border: 1px solid var(--color-border);
		border-radius: 6px;
		padding: 0.5rem 0.65rem;
	}

	.hint {
		margin: 0;
		font-size: 0.8rem;
		color: var(--color-text-muted);
	}
</style>
