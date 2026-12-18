<script lang="ts">
	/** Left-hand session sidebar for `/chat`: start a new chat, switch between saved sessions,
	 *  download one as Markdown, or delete it (inline confirm, same pattern as
	 *  `SavedQueriesModal.svelte`'s "Delete “X”? Confirm/Cancel" — no browser `confirm()`).
	 *  Sessions live in `chatSessionsStore` (`localStorage`-persisted), so they survive navigating
	 *  away from `/chat` and back, not just the current page visit. */
	import { chatSessionsStore, type ChatSessionsStore } from '#lib/stores/chat-sessions-store.svelte.js';
	import { downloadFile } from '#lib/utils/download.js';

	interface Props {
		/** Injected for tests; defaults to the shared, persisted singleton. */
		store?: ChatSessionsStore;
	}

	let { store = chatSessionsStore }: Props = $props();

	let deletingId = $state<string | null>(null);

	function newChat(): void {
		deletingId = null;
		store.createSession();
	}

	function select(id: string): void {
		deletingId = null;
		store.selectSession(id);
	}

	function confirmDelete(id: string): void {
		store.deleteSession(id);
		deletingId = null;
	}

	function download(id: string): void {
		const markdown = store.exportMarkdown(id);
		const filename = store.exportFileName(id);
		if (markdown && filename) downloadFile(filename, markdown, 'text/markdown');
	}

	function formatUpdated(iso: string): string {
		const d = new Date(iso);
		return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
	}
</script>

<div class="chat-sessions" data-testid="chat-session-list">
	<button type="button" class="new-chat" onclick={newChat} data-testid="chat-new-session">+ New chat</button>
	{#if store.sessions.length === 0}
		<p class="empty">No conversations yet.</p>
	{:else}
		<ul class="sessions">
			{#each store.sessions as session (session.id)}
				<li class="session" class:active={session.id === store.activeSessionId} data-testid="chat-session-row">
					{#if deletingId === session.id}
						<span class="confirm-row">
							<span class="confirm-label">Delete “{session.title}”?</span>
							<button type="button" onclick={() => confirmDelete(session.id)} data-testid="chat-session-delete-confirm-{session.id}">
								Confirm
							</button>
							<button type="button" onclick={() => (deletingId = null)}>Cancel</button>
						</span>
					{:else}
						<button
							type="button"
							class="session-select"
							onclick={() => select(session.id)}
							aria-current={session.id === store.activeSessionId}
							data-testid="chat-session-select-{session.id}"
						>
							<span class="title">{session.title}</span>
							<span class="meta"
								>{formatUpdated(session.updatedAt)} · {session.messages.length} msg{session.messages.length === 1 ? '' : 's'}</span
							>
						</button>
						<span class="actions">
							<button
								type="button"
								title="Download as Markdown"
								aria-label="Download “{session.title}” as Markdown"
								onclick={() => download(session.id)}
								data-testid="chat-session-download-{session.id}"
							>
								⬇
							</button>
							<button
								type="button"
								title="Delete"
								aria-label="Delete “{session.title}”"
								onclick={() => (deletingId = session.id)}
								data-testid="chat-session-delete-{session.id}"
							>
								✕
							</button>
						</span>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}
</div>

<style>
	.chat-sessions {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		width: 220px;
		flex-shrink: 0;
		border-right: 1px solid var(--color-border);
		padding-right: 0.75rem;
		overflow-y: auto;
	}

	.new-chat {
		padding: 0.5rem 0.65rem;
		border: 1px solid var(--color-accent);
		border-radius: 6px;
		background: transparent;
		color: var(--color-accent);
		font-weight: 600;
		cursor: pointer;
	}

	.new-chat:hover {
		background: var(--color-hover);
	}

	.empty {
		color: var(--color-text-muted);
		font-size: 0.85rem;
	}

	.sessions {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
	}

	.session {
		display: flex;
		align-items: center;
		gap: 0.25rem;
		border-radius: 6px;
	}

	.session.active {
		background: var(--color-hover);
	}

	.session-select {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 0.1rem;
		padding: 0.4rem 0.5rem;
		border: none;
		background: transparent;
		color: var(--color-text);
		cursor: pointer;
		text-align: left;
	}

	.session-select .title {
		width: 100%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-size: 0.85rem;
	}

	.session-select .meta {
		font-size: 0.7rem;
		color: var(--color-text-muted);
	}

	.actions {
		display: flex;
		gap: 0.2rem;
		align-items: center;
		flex-shrink: 0;
	}

	.actions button {
		padding: 0.2rem 0.4rem;
		border: 1px solid var(--color-border);
		border-radius: 4px;
		background: var(--color-bg);
		color: var(--color-text);
		font-size: 0.75rem;
		cursor: pointer;
	}

	.confirm-row {
		display: flex;
		align-items: center;
		gap: 0.35rem;
		padding: 0.3rem 0.5rem;
		width: 100%;
	}

	.confirm-label {
		font-size: 0.75rem;
		color: var(--color-error);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		flex: 1;
		min-width: 0;
	}

	.confirm-row button {
		padding: 0.2rem 0.4rem;
		border: 1px solid var(--color-border);
		border-radius: 4px;
		background: var(--color-bg);
		color: var(--color-text);
		font-size: 0.75rem;
		cursor: pointer;
		flex-shrink: 0;
	}
</style>
