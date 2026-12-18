/**
 * Reactive, `localStorage`-persisted chat sessions for the `/chat` page's session sidebar: each
 * session is its own capped `AssistantMessage[]` conversation (per `plan.md`'s ADR), but now kept
 * across page visits and browser tabs instead of only the one `ChatContainer` component's
 * lifetime. A conversation isn't semantic RDF, so it stays out of GraphDB and in `localStorage` —
 * the same choice `layout-store.ts` and `node-color-store.ts` made for their own per-browser
 * preferences.
 */
import type { AssistantMessage } from '#lib/services/assistant-chat.js';
import {
	appendMessageToSession,
	createChatSession,
	sessionFileName,
	sessionToMarkdown,
	type ChatSession
} from '#lib/services/chat-session.js';
import type { MinimalStorage } from './layout-store.js';

export type { ChatSession } from '#lib/services/chat-session.js';

const STORAGE_KEY = 'rdf-schema-editor:chat-sessions';

interface Persisted {
	sessions: ChatSession[];
	activeSessionId: string | null;
}

function isAssistantMessage(v: unknown): v is AssistantMessage {
	if (!v || typeof v !== 'object') return false;
	const m = v as Record<string, unknown>;
	return (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string';
}

function isChatSession(v: unknown): v is ChatSession {
	if (!v || typeof v !== 'object') return false;
	const s = v as Record<string, unknown>;
	return (
		typeof s.id === 'string' &&
		typeof s.title === 'string' &&
		typeof s.createdAt === 'string' &&
		typeof s.updatedAt === 'string' &&
		Array.isArray(s.messages) &&
		s.messages.every(isAssistantMessage)
	);
}

function loadPersisted(storage: MinimalStorage | undefined): Persisted {
	if (!storage) return { sessions: [], activeSessionId: null };
	try {
		const raw = storage.getItem(STORAGE_KEY);
		if (!raw) return { sessions: [], activeSessionId: null };
		const parsed = JSON.parse(raw) as Partial<Persisted>;
		const sessions = Array.isArray(parsed.sessions) ? parsed.sessions.filter(isChatSession) : [];
		const activeSessionId = typeof parsed.activeSessionId === 'string' ? parsed.activeSessionId : null;
		return { sessions, activeSessionId };
	} catch {
		// Corrupted/foreign data under this key — start with no sessions rather than throwing.
		return { sessions: [], activeSessionId: null };
	}
}

export interface ChatSessionsStore {
	/** Every session, most recently updated first. */
	readonly sessions: ChatSession[];
	readonly activeSessionId: string | null;
	readonly activeSession: ChatSession | null;
	createSession(): string;
	selectSession(id: string): void;
	deleteSession(id: string): void;
	appendMessage(sessionId: string, message: AssistantMessage): void;
	/** Returns the current active session's id, creating one first if there isn't one (or the
	 *  remembered active id no longer resolves) — what `ChatContainer` calls instead of
	 *  unconditionally creating a session on every mount. */
	ensureActiveSession(): string;
	/** Markdown for one session (the session list's Download action), or `null` if unknown. */
	exportMarkdown(id: string): string | null;
	/** Download filename for one session, or `null` if unknown. */
	exportFileName(id: string): string | null;
}

/** Exported (not just the default singleton below) so tests can inject an isolated, in-memory
 *  `storage` and deterministic `now`/`genId` instead of sharing real `localStorage` across tests. */
export function createChatSessionsStore(
	storage: MinimalStorage | undefined = typeof window !== 'undefined' ? window.localStorage : undefined,
	now: () => string = () => new Date().toISOString(),
	genId: () => string = () => crypto.randomUUID()
): ChatSessionsStore {
	const initial = loadPersisted(storage);
	let sessions = $state<ChatSession[]>(initial.sessions);
	let activeSessionId = $state<string | null>(initial.activeSessionId);

	function persist(): void {
		if (!storage) return;
		try {
			storage.setItem(STORAGE_KEY, JSON.stringify({ sessions, activeSessionId }));
		} catch {
			// Storage unavailable/full (e.g. private browsing) — sessions just won't survive a reload.
		}
	}

	function sortedSessions(): ChatSession[] {
		return [...sessions].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
	}

	const store: ChatSessionsStore = {
		get sessions() {
			return sortedSessions();
		},
		get activeSessionId() {
			return activeSessionId;
		},
		get activeSession() {
			return sessions.find((s) => s.id === activeSessionId) ?? null;
		},
		createSession(): string {
			const session = createChatSession(genId(), now());
			sessions = [...sessions, session];
			activeSessionId = session.id;
			persist();
			return session.id;
		},
		selectSession(id: string): void {
			if (!sessions.some((s) => s.id === id) || activeSessionId === id) return;
			activeSessionId = id;
			persist();
		},
		deleteSession(id: string): void {
			if (!sessions.some((s) => s.id === id)) return;
			const wasActive = activeSessionId === id;
			sessions = sessions.filter((s) => s.id !== id);
			if (wasActive) {
				activeSessionId = sortedSessions()[0]?.id ?? null;
			}
			persist();
		},
		appendMessage(sessionId: string, message: AssistantMessage): void {
			const idx = sessions.findIndex((s) => s.id === sessionId);
			if (idx === -1) return;
			const updated = appendMessageToSession(sessions[idx], message, now());
			sessions = sessions.map((s, i) => (i === idx ? updated : s));
			persist();
		},
		ensureActiveSession(): string {
			if (activeSessionId && sessions.some((s) => s.id === activeSessionId)) return activeSessionId;
			if (sessions.length > 0) {
				activeSessionId = sortedSessions()[0].id;
				persist();
				return activeSessionId;
			}
			return store.createSession();
		},
		exportMarkdown(id: string): string | null {
			const session = sessions.find((s) => s.id === id);
			return session ? sessionToMarkdown(session) : null;
		},
		exportFileName(id: string): string | null {
			const session = sessions.find((s) => s.id === id);
			return session ? sessionFileName(session) : null;
		}
	};
	return store;
}

export const chatSessionsStore: ChatSessionsStore = createChatSessionsStore();
