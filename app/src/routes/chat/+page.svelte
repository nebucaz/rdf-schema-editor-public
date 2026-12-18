<script lang="ts">
	/** graph-assistant STORY-007/008: the `/chat` route — mounts the session sidebar
	 *  (`ChatSessionList`, only once the feature is on) next to `ChatContainer`, which owns the
	 *  schema/vocabulary load, the grounding context and the backend wiring. Sessions themselves
	 *  (list, persistence, Markdown export, delete) live in `chatSessionsStore`. */
	import ChatContainer from '#lib/components/ChatContainer.svelte';
	import ChatSessionList from '#lib/components/ChatSessionList.svelte';
	import { ASSISTANT_ENABLED } from '#lib/config.js';
</script>

<svelte:head>
	<title>Chat — RDF Schema Editor</title>
</svelte:head>

<div class="chat-page">
	<h1>Chat</h1>
	<div class="chat-layout">
		{#if ASSISTANT_ENABLED}
			<ChatSessionList />
		{/if}
		<div class="chat-main">
			<ChatContainer />
		</div>
	</div>
</div>

<style>
	.chat-page {
		display: flex;
		flex-direction: column;
		height: 100%;
		padding: 1rem;
		gap: 1rem;
		box-sizing: border-box;
		min-height: 0;
	}

	h1 {
		margin: 0;
		font-size: 1.25rem;
	}

	.chat-layout {
		display: flex;
		flex: 1;
		min-height: 0;
		gap: 1rem;
	}

	.chat-main {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
	}
</style>
