import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import ChatSessionList from './ChatSessionList.svelte';
import { createChatSessionsStore, type ChatSessionsStore } from '#lib/stores/chat-sessions-store.svelte.js';
import type { MinimalStorage } from '#lib/stores/layout-store.js';

function fakeStorage(): MinimalStorage {
	const data = new Map<string, string>();
	return {
		getItem: (key) => data.get(key) ?? null,
		setItem: (key, value) => void data.set(key, value)
	};
}

function sequentialClock(startIso = '2026-01-01T00:00:00.000Z') {
	let t = Date.parse(startIso);
	return () => {
		const iso = new Date(t).toISOString();
		t += 1000;
		return iso;
	};
}

function sequentialIds(prefix = 'id') {
	let n = 0;
	return () => `${prefix}-${++n}`;
}

function newStore(): ChatSessionsStore {
	return createChatSessionsStore(fakeStorage(), sequentialClock(), sequentialIds());
}

describe('ChatSessionList', () => {
	it('shows an empty-state message with no sessions', () => {
		render(ChatSessionList, { store: newStore() });
		expect(screen.getByText('No conversations yet.')).toBeInTheDocument();
	});

	it('"+ New chat" creates and activates a session, replacing the empty state', async () => {
		const store = newStore();
		render(ChatSessionList, { store });
		await fireEvent.click(screen.getByTestId('chat-new-session'));
		expect(screen.queryByText('No conversations yet.')).toBeNull();
		expect(screen.getAllByTestId('chat-session-row')).toHaveLength(1);
		expect(store.sessions).toHaveLength(1);
	});

	it('lists sessions with title and message count, marking the active one', async () => {
		const store = newStore();
		const id = store.createSession();
		store.appendMessage(id, { role: 'user', content: 'What classes exist?' });
		render(ChatSessionList, { store });
		const row = screen.getByTestId(`chat-session-select-${id}`);
		expect(row).toHaveTextContent('What classes exist?');
		expect(row).toHaveTextContent('1 msg');
		expect(row.getAttribute('aria-current')).toBe('true');
	});

	it('clicking another session selects it', async () => {
		const store = newStore();
		const first = store.createSession();
		const second = store.createSession();
		render(ChatSessionList, { store });
		await fireEvent.click(screen.getByTestId(`chat-session-select-${first}`));
		expect(store.activeSessionId).toBe(first);
		await fireEvent.click(screen.getByTestId(`chat-session-select-${second}`));
		expect(store.activeSessionId).toBe(second);
	});

	it('delete requires an inline confirm before the session is removed', async () => {
		const store = newStore();
		const id = store.createSession();
		render(ChatSessionList, { store });
		await fireEvent.click(screen.getByTestId(`chat-session-delete-${id}`));
		expect(store.sessions).toHaveLength(1);
		expect(screen.getByText(/Delete “New chat”\?/)).toBeInTheDocument();
		await fireEvent.click(screen.getByTestId(`chat-session-delete-confirm-${id}`));
		expect(store.sessions).toHaveLength(0);
	});

	it('Cancel leaves the session in place', async () => {
		const store = newStore();
		const id = store.createSession();
		render(ChatSessionList, { store });
		await fireEvent.click(screen.getByTestId(`chat-session-delete-${id}`));
		await fireEvent.click(screen.getByText('Cancel'));
		expect(store.sessions).toHaveLength(1);
		expect(screen.getByTestId(`chat-session-select-${id}`)).toBeInTheDocument();
	});

	it('download triggers a Markdown file download for that session', async () => {
		const store = newStore();
		const id = store.createSession();
		store.appendMessage(id, { role: 'user', content: 'What classes exist?' });
		render(ChatSessionList, { store });

		const created: { filename: string; type: string; text: string }[] = [];
		const originalCreate = URL.createObjectURL;
		const originalRevoke = URL.revokeObjectURL;
		URL.createObjectURL = vi.fn((blob: Blob) => {
			created.push({ filename: '', type: blob.type, text: '' });
			return 'blob:mock';
		}) as unknown as typeof URL.createObjectURL;
		URL.revokeObjectURL = vi.fn();
		const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

		try {
			await fireEvent.click(screen.getByTestId(`chat-session-download-${id}`));
			expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
			expect(clickSpy).toHaveBeenCalledTimes(1);
			expect(created[0].type).toContain('text/markdown');
		} finally {
			URL.createObjectURL = originalCreate;
			URL.revokeObjectURL = originalRevoke;
			clickSpy.mockRestore();
		}
	});
});
