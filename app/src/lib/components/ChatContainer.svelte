<script lang="ts">
	/**
	 * graph-assistant STORY-008: the `/chat` page's live wiring. Loads schema and the core
	 * vocabulary's concepts/schemes once (`schemaStore.ensureLoaded('schema')`, the same shared,
	 * cached call every non-canvas page already uses), builds the grounding context once with
	 * STORY-006's `buildOntologyContext`, and relays the active session's capped message history to
	 * STORY-005's `askAssistant` through the user's own authenticated `fetch` — the same cookie/CSRF
	 * flow every other write in this app already goes through. `ChatView` (STORY-007) stays
	 * presentational; this component owns the request/response flow, while the conversation itself
	 * (messages, title, persistence across page visits) lives in `chatSessionsStore`.
	 */
	import { onMount } from 'svelte';
	import ChatView from './ChatView.svelte';
	import { ASSISTANT_ENABLED } from '#lib/config.js';
	import { askAssistant, type AssistantMessage } from '#lib/services/assistant-chat.js';
	import { buildOntologyContext } from '#lib/services/assistant-context.js';
	import { sparqlConnector, type FetchedSchema } from '#lib/services/sparql-connector.js';
	import type { Concept, ConceptScheme } from '#lib/services/skos-concept.js';
	import { loadAllConcepts } from '#lib/services/vocabulary-actions.js';
	import { schemaStore } from '#lib/stores/schema-store.js';
	import { chatSessionsStore, type ChatSessionsStore } from '#lib/stores/chat-sessions-store.svelte.js';

	interface VocabularyData {
		schemes: ConceptScheme[];
		concepts: Concept[];
	}

	/** Recent turns resent to the model each request; independent of the backend's own
	 *  `assistant.MaxMessages` cap, which stays the server-side backstop. */
	const DEFAULT_HISTORY_CAP = 20;

	/** The core vocabulary namespace's schemes and concepts (per `CLAUDE.md`, at most one namespace
	 *  carries `rse:vocabularyNamespace true`); empty arrays, never an error, when there is none. */
	async function defaultLoadVocabulary(): Promise<VocabularyData> {
		const core = (await sparqlConnector.fetchVocabularyNamespaces())[0] ?? null;
		if (!core) return { schemes: [], concepts: [] };
		const [schemes, concepts] = await Promise.all([
			sparqlConnector.fetchConceptSchemes(core),
			loadAllConcepts({
				fetchVocabularyNamespaces: async () => [core],
				fetchConcepts: (c, o) => sparqlConnector.fetchConcepts(c, o)
			})
		]);
		return { schemes, concepts: concepts ?? [] };
	}

	interface Props {
		enabled?: boolean;
		/** Injected for tests; defaults to the shared schema store. */
		loadSchema?: () => Promise<FetchedSchema>;
		/** Injected for tests; defaults to the core vocabulary's schemes/concepts. */
		loadVocabulary?: () => Promise<VocabularyData>;
		/** Injected for tests; defaults to STORY-006's pure context builder. */
		buildContext?: (schema: FetchedSchema, schemes: ConceptScheme[], concepts: Concept[]) => { text: string; truncated: boolean };
		/** Injected for tests; defaults to STORY-005's `askAssistant`. */
		ask?: (fetchFn: typeof fetch, context: string, messages: AssistantMessage[]) => Promise<AssistantMessage>;
		/** Injected for tests; defaults to the global, cookie-carrying `fetch`. */
		fetchFn?: typeof fetch;
		/** Most recent messages resent to the model each turn; defaults to `DEFAULT_HISTORY_CAP`. */
		historyCap?: number;
		/** Injected for tests; defaults to the shared, `localStorage`-persisted singleton. */
		sessionsStore?: ChatSessionsStore;
	}

	let {
		enabled = ASSISTANT_ENABLED,
		loadSchema = () => schemaStore.ensureLoaded('schema'),
		loadVocabulary = defaultLoadVocabulary,
		buildContext = buildOntologyContext,
		ask = askAssistant,
		fetchFn = fetch,
		historyCap = DEFAULT_HISTORY_CAP,
		sessionsStore = chatSessionsStore
	}: Props = $props();

	let messages = $derived(sessionsStore.activeSession?.messages ?? []);
	let pending = $state(false);
	let error = $state<string | null>(null);
	let truncated = $state(false);
	let retryable = $state(false);
	let ready = $state(false);
	/** Not reactive state on purpose: built once and only ever read, never rendered directly. */
	let contextText = '';

	async function initialize() {
		pending = true;
		try {
			const [schema, vocabulary] = await Promise.all([loadSchema(), loadVocabulary()]);
			const built = buildContext(schema, vocabulary.schemes, vocabulary.concepts);
			contextText = built.text;
			truncated = built.truncated;
			ready = true;
		} catch (e) {
			error = e instanceof Error ? e.message : 'Failed to load the schema and vocabulary';
		} finally {
			pending = false;
		}
	}

	onMount(() => {
		if (!enabled) return;
		sessionsStore.ensureActiveSession();
		void initialize();
	});

	async function sendToAssistant(sessionId: string, history: AssistantMessage[]) {
		error = null;
		pending = true;
		try {
			const reply = await ask(fetchFn, contextText, history.slice(-historyCap));
			sessionsStore.appendMessage(sessionId, reply);
			retryable = false;
		} catch (e) {
			error = e instanceof Error ? e.message : 'Failed to reach the assistant';
			retryable = true;
		} finally {
			pending = false;
		}
	}

	function handleSend(text: string) {
		if (!ready || pending) return;
		const sessionId = sessionsStore.ensureActiveSession();
		sessionsStore.appendMessage(sessionId, { role: 'user', content: text });
		const next = sessionsStore.activeSession?.messages ?? [];
		void sendToAssistant(sessionId, next);
	}

	function handleRetry() {
		if (!retryable || pending || !sessionsStore.activeSessionId) return;
		void sendToAssistant(sessionsStore.activeSessionId, messages);
	}
</script>

{#if enabled && truncated}
	<p class="context-notice" data-testid="chat-context-notice">
		The ontology/vocabulary context was too large to send in full — some classes and/or concepts
		were left out. Answers may be incomplete.
	</p>
{/if}

<ChatView {messages} {pending} {enabled} {error} onSend={handleSend} onRetry={retryable ? handleRetry : undefined} />

<style>
	.context-notice {
		margin: 0;
		padding: 0.4rem 0.6rem;
		border-radius: 6px;
		background: var(--color-hover);
		color: var(--color-text-muted);
		font-size: 0.85rem;
	}
</style>
