<script lang="ts">
	/**
	 * Props-driven chat UI shell (graph-assistant STORY-007): a message thread, an input box and a
	 * send button, a one-shot "thinking" indicator (no streaming, see plan.md's ADR) and a grayed-out
	 * state when the feature is off — the same pattern Translate's UI already uses for
	 * `TRANSLATION_ENABLED`. Reports intent only (`onSend`); it never calls the assistant itself —
	 * that wiring is STORY-008's `ChatContainer`.
	 */
	import type { AssistantMessage } from '#lib/services/assistant-chat.js';

	interface Props {
		messages: AssistantMessage[];
		/** True while a request to the assistant is in flight. */
		pending: boolean;
		/** False when the backend has no chat-capable provider configured. */
		enabled: boolean;
		error: string | null;
		onSend: (text: string) => void;
		/** Resends the last failed turn without retyping it (graph-assistant STORY-008); omitted (or
		 *  `pending`) hides the Retry action. */
		onRetry?: () => void;
	}

	let { messages, pending, enabled, error, onSend, onRetry }: Props = $props();

	let draft = $state('');

	function handleSubmit(e: SubmitEvent) {
		e.preventDefault();
		if (pending || !enabled) return;
		const trimmed = draft.trim();
		if (!trimmed) return;
		onSend(trimmed);
		draft = '';
	}
</script>

<div class="chat-view">
	{#if !enabled}
		<p class="disabled-notice" data-testid="chat-disabled">
			The chat assistant is not configured. Ask an administrator to set up a chat-capable LLM
			provider (the same connection used for Translate).
		</p>
	{:else}
		<div class="thread" data-testid="chat-thread">
			{#if messages.length === 0 && !pending}
				<p class="empty">Ask a question about the graph's classes, properties, shapes, concepts or schemes.</p>
			{/if}
			{#each messages as m, i (i)}
				<div class="message {m.role}" data-testid="chat-message-{i}">
					<span class="role-label">{m.role === 'user' ? 'You' : 'Assistant'}</span>
					<p>{m.content}</p>
				</div>
			{/each}
			{#if pending}
				<div class="message assistant pending" data-testid="chat-pending" role="status" aria-label="Assistant is thinking">
					<span class="role-label">Assistant</span>
					<span class="thinking-dots" aria-hidden="true"></span>
					<span class="sr-only">Thinking…</span>
				</div>
			{/if}
		</div>
		{#if error}
			<div class="error-banner" role="alert" data-testid="chat-error">
				<span>{error}</span>
				{#if onRetry}
					<button type="button" class="retry" onclick={onRetry} disabled={pending} data-testid="chat-retry">
						Retry
					</button>
				{/if}
			</div>
		{/if}
	{/if}

	<form class="composer" onsubmit={handleSubmit}>
		<input
			type="text"
			bind:value={draft}
			placeholder="Ask about the ontology or vocabulary…"
			disabled={pending || !enabled}
			data-testid="chat-input"
			aria-label="Your question"
		/>
		<button type="submit" disabled={pending || !enabled} data-testid="chat-send">Send</button>
	</form>
</div>

<style>
	.chat-view {
		display: flex;
		flex-direction: column;
		flex: 1;
		min-height: 0;
		gap: 0.75rem;
	}

	.thread {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
		display: flex;
		flex-direction: column;
		gap: 0.6rem;
		padding: 0.75rem;
		border: 1px solid var(--color-border);
		border-radius: 8px;
		background: var(--color-surface);
	}

	.empty {
		color: var(--color-text-muted);
		margin: auto;
	}

	.disabled-notice {
		color: var(--color-text-muted);
		padding: 1rem;
		border: 1px dashed var(--color-border);
		border-radius: 8px;
		background: var(--color-surface);
	}

	.message {
		max-width: 75%;
		padding: 0.5rem 0.75rem;
		border-radius: 8px;
		box-sizing: border-box;
	}

	.message p {
		margin: 0;
		white-space: pre-wrap;
	}

	.message .role-label {
		display: block;
		font-size: 0.7rem;
		font-weight: 600;
		color: var(--color-text-muted);
		margin-bottom: 0.15rem;
	}

	.message.user {
		align-self: flex-end;
		background: var(--color-accent);
		color: var(--color-bg);
	}

	.message.user .role-label {
		color: var(--color-bg);
		opacity: 0.8;
	}

	.message.assistant {
		align-self: flex-start;
		background: var(--color-bg);
		border: 1px solid var(--color-border);
		color: var(--color-text);
	}

	.message.pending {
		display: flex;
		align-items: center;
		gap: 0.4rem;
	}

	.thinking-dots {
		width: 1rem;
		height: 1rem;
		border: 2px solid var(--color-border);
		border-top-color: var(--color-accent);
		border-radius: 50%;
		animation: chat-spin 0.8s linear infinite;
	}

	@keyframes chat-spin {
		to {
			transform: rotate(360deg);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.thinking-dots {
			animation: none;
		}
	}

	.sr-only {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip: rect(0 0 0 0);
		white-space: nowrap;
	}

	.error-banner {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		margin: 0;
		padding: 0.5rem 0.75rem;
		border-radius: 6px;
		background: var(--color-error-bg);
		color: var(--color-error);
	}

	.error-banner .retry {
		flex-shrink: 0;
		padding: 0.25rem 0.6rem;
		border: 1px solid var(--color-error);
		border-radius: 6px;
		background: transparent;
		color: var(--color-error);
	}

	.error-banner .retry:hover:not(:disabled) {
		background: var(--color-error);
		color: var(--color-bg);
	}

	.error-banner .retry:disabled {
		opacity: 0.5;
		cursor: default;
	}

	.composer {
		display: flex;
		gap: 0.5rem;
	}

	.composer input {
		flex: 1;
		padding: 0.5rem 0.65rem;
		border: 1px solid var(--color-border);
		border-radius: 6px;
		background: var(--color-bg);
		color: var(--color-text);
	}

	.composer input:disabled {
		opacity: 0.6;
	}

	.composer button {
		padding: 0.5rem 1rem;
		border: 1px solid var(--color-accent);
		border-radius: 6px;
		background: var(--color-accent);
		color: var(--color-bg);
	}

	.composer button:hover:not(:disabled) {
		background: var(--color-accent-hover);
		border-color: var(--color-accent-hover);
	}

	.composer button:disabled {
		opacity: 0.5;
		cursor: default;
	}
</style>
