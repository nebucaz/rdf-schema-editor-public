import { describe, expect, it } from 'vitest';
import { createChatSessionsStore } from './chat-sessions-store.svelte.js';
import type { MinimalStorage } from './layout-store.js';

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

function newStore(storage: MinimalStorage = fakeStorage()) {
	return createChatSessionsStore(storage, sequentialClock(), sequentialIds());
}

describe('chat-sessions-store', () => {
	it('starts with no sessions and no active session', () => {
		const store = newStore();
		expect(store.sessions).toEqual([]);
		expect(store.activeSessionId).toBeNull();
		expect(store.activeSession).toBeNull();
	});

	it('createSession adds an empty session and makes it active', () => {
		const store = newStore();
		const id = store.createSession();
		expect(store.sessions).toHaveLength(1);
		expect(store.activeSessionId).toBe(id);
		expect(store.activeSession?.id).toBe(id);
		expect(store.activeSession?.messages).toEqual([]);
	});

	it('appendMessage updates the right session and derives its title from the first question', () => {
		const store = newStore();
		const id = store.createSession();
		store.appendMessage(id, { role: 'user', content: 'What classes exist?' });
		expect(store.activeSession?.messages).toEqual([{ role: 'user', content: 'What classes exist?' }]);
		expect(store.activeSession?.title).toBe('What classes exist?');
	});

	it('appendMessage on an unknown session id is a no-op', () => {
		const store = newStore();
		store.createSession();
		const before = store.sessions;
		store.appendMessage('does-not-exist', { role: 'user', content: 'hi' });
		expect(store.sessions).toEqual(before);
	});

	it('selectSession switches the active session without altering its messages', () => {
		const store = newStore();
		const first = store.createSession();
		store.appendMessage(first, { role: 'user', content: 'first' });
		const second = store.createSession();
		store.appendMessage(second, { role: 'user', content: 'second' });
		store.selectSession(first);
		expect(store.activeSessionId).toBe(first);
		expect(store.activeSession?.messages).toEqual([{ role: 'user', content: 'first' }]);
	});

	it('selectSession ignores an unknown id', () => {
		const store = newStore();
		const id = store.createSession();
		store.selectSession('nope');
		expect(store.activeSessionId).toBe(id);
	});

	it('deleteSession removes the session and, if it was active, activates the most recently updated remaining one', () => {
		const store = newStore();
		const first = store.createSession();
		const second = store.createSession();
		store.appendMessage(first, { role: 'user', content: 'touch first again' });
		store.deleteSession(second);
		expect(store.sessions.map((s) => s.id)).toEqual([first]);
		expect(store.activeSessionId).toBe(first);
	});

	it('deleteSession on the only session leaves no sessions and no active session', () => {
		const store = newStore();
		const id = store.createSession();
		store.deleteSession(id);
		expect(store.sessions).toEqual([]);
		expect(store.activeSessionId).toBeNull();
	});

	it('deleteSession switching away from the active session leaves the other session untouched', () => {
		const store = newStore();
		const first = store.createSession();
		const second = store.createSession();
		store.deleteSession(first);
		expect(store.sessions.map((s) => s.id)).toEqual([second]);
		expect(store.activeSessionId).toBe(second);
	});

	it('ensureActiveSession creates a session when there is none', () => {
		const store = newStore();
		const id = store.ensureActiveSession();
		expect(store.sessions).toHaveLength(1);
		expect(store.activeSessionId).toBe(id);
	});

	it('ensureActiveSession reuses the current active session when it still exists', () => {
		const store = newStore();
		const id = store.createSession();
		expect(store.ensureActiveSession()).toBe(id);
		expect(store.sessions).toHaveLength(1);
	});

	it('ensureActiveSession falls back to the most recent session when a persisted active id no longer resolves', () => {
		const storage = fakeStorage();
		storage.setItem(
			'rdf-schema-editor:chat-sessions',
			JSON.stringify({
				sessions: [
					{ id: 'a', title: 'A', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', messages: [] },
					{ id: 'b', title: 'B', createdAt: '2026-01-02T00:00:00.000Z', updatedAt: '2026-01-02T00:00:00.000Z', messages: [] }
				],
				activeSessionId: 'stale-id'
			})
		);
		const store = newStore(storage);
		expect(store.ensureActiveSession()).toBe('b');
	});

	it('sessions are sorted most-recently-updated first', () => {
		const store = newStore();
		const first = store.createSession();
		const second = store.createSession();
		store.appendMessage(first, { role: 'user', content: 'touch first last' });
		expect(store.sessions.map((s) => s.id)).toEqual([first, second]);
	});

	it('persists sessions across store instances sharing the same storage', () => {
		const storage = fakeStorage();
		const store1 = newStore(storage);
		const id = store1.createSession();
		store1.appendMessage(id, { role: 'user', content: 'What classes exist?' });

		const store2 = newStore(storage);
		expect(store2.sessions).toHaveLength(1);
		expect(store2.activeSessionId).toBe(id);
		expect(store2.activeSession?.messages).toEqual([{ role: 'user', content: 'What classes exist?' }]);
	});

	it('ignores corrupted data under its storage key instead of throwing', () => {
		const storage = fakeStorage();
		storage.setItem('rdf-schema-editor:chat-sessions', 'not json');
		const store = newStore(storage);
		expect(store.sessions).toEqual([]);
		expect(store.activeSessionId).toBeNull();
	});

	it('exportMarkdown/exportFileName return null for an unknown session id', () => {
		const store = newStore();
		expect(store.exportMarkdown('nope')).toBeNull();
		expect(store.exportFileName('nope')).toBeNull();
	});

	it('exportMarkdown/exportFileName return the session export for a known id', () => {
		const store = newStore();
		const id = store.createSession();
		store.appendMessage(id, { role: 'user', content: 'What classes exist?' });
		expect(store.exportMarkdown(id)).toContain('# What classes exist?');
		expect(store.exportFileName(id)).toMatch(/^what-classes-exist-\d{4}-\d{2}-\d{2}\.md$/);
	});
});
