<script lang="ts">
	import type { XsdDatatype } from '#lib/utils/iri.js';
	import { addAllowedValue } from '#lib/services/shape-facets.js';

	interface Props {
		values: string[];
		datatype: XsdDatatype;
		/** Shown under the list, for example when a datatype change removed values. */
		notice?: string | null;
	}

	let { values = $bindable(), datatype, notice = null }: Props = $props();

	let draft = $state('');
	let error = $state<string | null>(null);

	function add() {
		if (draft.trim() === '') return;
		const result = addAllowedValue(values, draft, datatype);
		if ('error' in result) {
			error = result.error;
			return;
		}
		values = result.list;
		draft = '';
		error = null;
	}

	function remove(value: string) {
		values = values.filter((v) => v !== value);
	}
</script>

<fieldset>
	<legend>Allowed values (sh:in)</legend>
	{#if values.length}
		<ul>
			{#each values as value (value)}
				<li>
					<span>{value}</span>
					<button type="button" class="remove" aria-label={`Remove ${value}`} onclick={() => remove(value)}>×</button>
				</li>
			{/each}
		</ul>
	{/if}
	<div class="row">
		<input
			type="text"
			aria-label="New allowed value"
			placeholder="Add a value"
			bind:value={draft}
			onkeydown={(e) => {
				if (e.key === 'Enter') {
					e.preventDefault();
					add();
				}
			}}
		/>
		<button type="button" class="add" onclick={add}>Add value</button>
	</div>
	{#if error}<p class="error">{error}</p>{/if}
	{#if notice}<p class="hint">{notice}</p>{/if}
	<p class="hint">Leave the list empty to allow any value. Every value of this attribute must then be one of these.</p>
</fieldset>

<style>
	fieldset {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		border: 1px solid var(--color-border);
		border-radius: 6px;
		padding: 0.6rem 0.75rem;
	}
	legend {
		font-size: 0.85rem;
		color: var(--color-text-muted);
		padding: 0 0.25rem;
	}
	ul {
		display: flex;
		flex-wrap: wrap;
		gap: 0.35rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	li {
		display: inline-flex;
		align-items: center;
		gap: 0.25rem;
		background: var(--color-hover);
		border-radius: 999px;
		padding: 0.1rem 0.2rem 0.1rem 0.6rem;
		font-size: 0.85rem;
	}
	.remove {
		background: transparent;
		border: none;
		color: var(--color-text-muted);
		cursor: pointer;
		font-size: 1rem;
		line-height: 1;
		padding: 0 0.35rem;
	}
	.row {
		display: flex;
		gap: 0.5rem;
	}
	input {
		flex: 1;
		font-size: 0.95rem;
		color: var(--color-text);
		background: var(--color-bg);
		border: 1px solid var(--color-border);
		border-radius: 6px;
		padding: 0.4rem 0.6rem;
	}
	.add {
		background: transparent;
		border: 1px solid var(--color-border);
		border-radius: 6px;
		color: var(--color-text);
		padding: 0.4rem 0.8rem;
		cursor: pointer;
	}
	.error {
		color: var(--color-error);
		font-size: 0.85rem;
		margin: 0;
	}
	.hint {
		font-size: 0.78rem;
		color: var(--color-text-muted);
		opacity: 0.85;
		margin: 0;
	}
</style>
