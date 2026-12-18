import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import ChatContainer from './ChatContainer.svelte';
import type { FetchedSchema } from '#lib/services/sparql-connector.js';
import type { AssistantMessage } from '#lib/services/assistant-chat.js';
import { createChatSessionsStore } from '#lib/stores/chat-sessions-store.svelte.js';
import type { MinimalStorage } from '#lib/stores/layout-store.js';

function emptySchema(): FetchedSchema {
	return {
		classes: [],
		datatypeProperties: [],
		objectProperties: [],
		subClassOf: [],
		individuals: [],
		individualClassRelations: [],
		individualIndividualRelations: [],
		shapes: []
	};
}

/** Each test gets its own isolated, in-memory-backed sessions store — otherwise every test would
 *  share the real `localStorage` and pollute each other's message indices/session state. */
function fakeStorage(): MinimalStorage {
	const data = new Map<string, string>();
	return {
		getItem: (key) => data.get(key) ?? null,
		setItem: (key, value) => void data.set(key, value)
	};
}

function props(over: Record<string, unknown> = {}) {
	return {
		enabled: true,
		loadSchema: vi.fn(async () => emptySchema()),
		loadVocabulary: vi.fn(async () => ({ schemes: [], concepts: [] })),
		buildContext: vi.fn(() => ({ text: 'CONTEXT', truncated: false })),
		ask: vi.fn(async (): Promise<AssistantMessage> => ({ role: 'assistant', content: 'reply' })),
		fetchFn: vi.fn() as unknown as typeof fetch,
		sessionsStore: createChatSessionsStore(fakeStorage()),
		...over
	};
}

async function waitUntilReady() {
	await waitFor(() => expect(screen.getByTestId('chat-input')).not.toBeDisabled());
}

async function send(text: string) {
	await fireEvent.input(screen.getByTestId('chat-input'), { target: { value: text } });
	await fireEvent.click(screen.getByTestId('chat-send'));
}

describe('ChatContainer (graph-assistant STORY-008)', () => {
	it('loads schema and vocabulary once on mount when enabled, and builds the context once', async () => {
		const p = props();
		render(ChatContainer, p);
		await waitUntilReady();
		expect(p.loadSchema).toHaveBeenCalledTimes(1);
		expect(p.loadVocabulary).toHaveBeenCalledTimes(1);
		expect(p.buildContext).toHaveBeenCalledTimes(1);
	});

	it('skips the schema/vocabulary load entirely when the feature is disabled', () => {
		const p = props({ enabled: false });
		render(ChatContainer, p);
		expect(screen.getByTestId('chat-disabled')).toBeInTheDocument();
		expect(p.loadSchema).not.toHaveBeenCalled();
		expect(p.loadVocabulary).not.toHaveBeenCalled();
	});

	it('sends a message with the built context and the full history, then appends the reply', async () => {
		const p = props();
		render(ChatContainer, p);
		await waitUntilReady();
		await send('What classes exist?');
		await waitFor(() => expect(screen.getByTestId('chat-message-1')).toBeInTheDocument());
		expect(p.ask).toHaveBeenCalledWith(p.fetchFn, 'CONTEXT', [{ role: 'user', content: 'What classes exist?' }]);
		expect(screen.getByTestId('chat-message-0')).toHaveTextContent('What classes exist?');
		expect(screen.getByTestId('chat-message-1')).toHaveTextContent('reply');
	});

	it('does not recompute the context on a second send', async () => {
		const p = props();
		render(ChatContainer, p);
		await waitUntilReady();
		await send('one');
		await waitFor(() => expect(screen.getByTestId('chat-message-1')).toBeInTheDocument());
		await send('two');
		await waitFor(() => expect(screen.getByTestId('chat-message-3')).toBeInTheDocument());
		expect(p.loadSchema).toHaveBeenCalledTimes(1);
		expect(p.buildContext).toHaveBeenCalledTimes(1);
	});

	it('shows the error and keeps the failed user message visible, offering Retry', async () => {
		const ask = vi.fn(async () => {
			throw new Error('Assistant provider error: boom');
		});
		const p = props({ ask });
		render(ChatContainer, p);
		await waitUntilReady();
		await send('Hi');
		await waitFor(() => expect(screen.getByTestId('chat-error')).toHaveTextContent('boom'));
		expect(screen.getByTestId('chat-message-0')).toHaveTextContent('Hi');
		expect(screen.queryByTestId('chat-message-1')).toBeNull();
		expect(screen.getByTestId('chat-retry')).toBeInTheDocument();
	});

	it('retries the same failed turn without re-appending the user message', async () => {
		const ask = vi
			.fn()
			.mockRejectedValueOnce(new Error('boom'))
			.mockResolvedValueOnce({ role: 'assistant', content: 'recovered' });
		const p = props({ ask });
		render(ChatContainer, p);
		await waitUntilReady();
		await send('Hi');
		await waitFor(() => expect(screen.getByTestId('chat-retry')).toBeInTheDocument());
		await fireEvent.click(screen.getByTestId('chat-retry'));
		await waitFor(() => expect(screen.getByTestId('chat-message-1')).toHaveTextContent('recovered'));
		expect(screen.queryByTestId('chat-message-2')).toBeNull();
		expect(ask).toHaveBeenCalledTimes(2);
		expect(ask.mock.calls[1][2]).toEqual([{ role: 'user', content: 'Hi' }]);
	});

	it('shows a truncation notice when the built context is truncated', async () => {
		const p = props({ buildContext: vi.fn(() => ({ text: 'CONTEXT', truncated: true })) });
		render(ChatContainer, p);
		await waitUntilReady();
		expect(screen.getByTestId('chat-context-notice')).toBeInTheDocument();
	});

	it('shows no truncation notice when the context was not truncated', async () => {
		const p = props();
		render(ChatContainer, p);
		await waitUntilReady();
		expect(screen.queryByTestId('chat-context-notice')).toBeNull();
	});

	it('caps the resent history while keeping every turn visible in the thread', async () => {
		const ask = vi.fn(
			async (_fetchFn: typeof fetch, _context: string, _messages: AssistantMessage[]): Promise<AssistantMessage> => ({
				role: 'assistant',
				content: 'ok'
			})
		);
		const p = props({ ask, historyCap: 2 });
		render(ChatContainer, p);
		await waitUntilReady();

		for (const text of ['one', 'two', 'three']) {
			await send(text);
			await waitUntilReady();
		}

		expect(screen.getAllByTestId(/^chat-message-/)).toHaveLength(6);
		const lastCallMessages = ask.mock.calls.at(-1)?.[2];
		expect(lastCallMessages).toHaveLength(2);
		expect(lastCallMessages).toEqual([
			{ role: 'assistant', content: 'ok' },
			{ role: 'user', content: 'three' }
		]);
	});

	it('persists the conversation in the sessions store under the active session', async () => {
		const p = props();
		render(ChatContainer, p);
		await waitUntilReady();
		await send('What classes exist?');
		await waitFor(() => expect(screen.getByTestId('chat-message-1')).toBeInTheDocument());
		expect(p.sessionsStore.activeSession?.messages).toEqual([
			{ role: 'user', content: 'What classes exist?' },
			{ role: 'assistant', content: 'reply' }
		]);
		expect(p.sessionsStore.activeSession?.title).toBe('What classes exist?');
	});

	it('resumes an existing active session on mount instead of starting a new one', async () => {
		const sessionsStore = createChatSessionsStore(fakeStorage());
		const id = sessionsStore.createSession();
		sessionsStore.appendMessage(id, { role: 'user', content: 'earlier question' });
		sessionsStore.appendMessage(id, { role: 'assistant', content: 'earlier answer' });

		const p = props({ sessionsStore });
		render(ChatContainer, p);
		await waitUntilReady();

		expect(sessionsStore.sessions).toHaveLength(1);
		expect(screen.getByTestId('chat-message-0')).toHaveTextContent('earlier question');
		expect(screen.getByTestId('chat-message-1')).toHaveTextContent('earlier answer');
	});
});
