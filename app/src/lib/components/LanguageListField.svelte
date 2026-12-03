<script lang="ts">
	import { addLanguage } from '#lib/services/shape-facets.js';

	interface Props {
		tags: string[];
	}

	let { tags = $bindable() }: Props = $props();

	let draft = $state('');
	let error = $state<string | null>(null);

	function add() {
		if (draft.trim() === '') return;
		const result = addLanguage(tags, draft);
		if ('error' in result) {
			error = result.error;
			return;
		}
		tags = result.list;
		draft = '';
		error = null;
	}
</script>

<fieldset>
	<legend>Allowed languages (sh:languageIn)</legend>
	{#if tags.length}
		<ul>
			{#each tags as tag (tag)}
				<li>
					<span>{tag}</span>
					<button type="button" class="remove" aria-label={`Remove language ${tag}`} onclick={() => (tags = tags.filter((t) => t !== tag))}>×</button>
				</li>
			{/each}
		</ul>
	{/if}
	<div class="row">
		<input
			type="text"
			aria-label="New language tag"
			placeholder="e.g. en or de-CH"
			bind:value={draft}
			onkeydown={(e) => {
				if (e.key === 'Enter') {
					e.preventDefault();
					add();
				}
			}}
		/>
		<button type="button" class="add" onclick={add}>Add language</button>
	</div>
	{#if error}<p class="error">{error}</p>{/if}
	<p class="hint">
		Every value must carry one of these language tags. A tag also covers its regional forms (en covers en-US); * allows any
		tag. Empty allows any value.
	</p>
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
