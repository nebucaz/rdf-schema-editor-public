/** Pure chat-session domain logic: session shape, title derivation from the first question, and
 *  Markdown export — no persistence, no Svelte state. `stores/chat-sessions-store.svelte.ts`
 *  wraps this with `localStorage` persistence and reactive state for the `/chat` page's session
 *  sidebar (each session is its own capped conversation, per `plan.md`'s ADR; sessions themselves
 *  are a later, user-requested addition on top of that). */
import type { AssistantMessage } from './assistant-chat.js';

export interface ChatSession {
	id: string;
	title: string;
	createdAt: string;
	updatedAt: string;
	messages: AssistantMessage[];
}

export const DEFAULT_SESSION_TITLE = 'New chat';
const TITLE_MAX_LENGTH = 60;

/** A brand-new, empty session. `id`/`now` are passed in rather than generated here, so this stays
 *  deterministic and easy to test — the store supplies `crypto.randomUUID()`/the current time. */
export function createChatSession(id: string, now: string): ChatSession {
	return { id, title: DEFAULT_SESSION_TITLE, createdAt: now, updatedAt: now, messages: [] };
}

/** The first user question, trimmed/collapsed and capped — the session's auto-title. Falls back
 *  to the default title when there's no user turn yet (or it was blank). */
export function deriveTitle(messages: AssistantMessage[]): string {
	const firstUser = messages.find((m) => m.role === 'user');
	if (!firstUser) return DEFAULT_SESSION_TITLE;
	const collapsed = firstUser.content.trim().replace(/\s+/g, ' ');
	if (!collapsed) return DEFAULT_SESSION_TITLE;
	return collapsed.length > TITLE_MAX_LENGTH ? `${collapsed.slice(0, TITLE_MAX_LENGTH - 1)}…` : collapsed;
}

/** Appends one message, bumps `updatedAt`, and — only while the session still has the default
 *  title — derives a real title from the conversation so far. */
export function appendMessageToSession(session: ChatSession, message: AssistantMessage, now: string): ChatSession {
	const messages = [...session.messages, message];
	return {
		...session,
		messages,
		updatedAt: now,
		title: session.title === DEFAULT_SESSION_TITLE ? deriveTitle(messages) : session.title
	};
}

/** Whole-session Markdown export, every question and answer in order — the session list's
 *  Download action. */
export function sessionToMarkdown(session: ChatSession): string {
	const lines = [`# ${session.title}`, '', `_Created: ${session.createdAt}_`, `_Updated: ${session.updatedAt}_`, ''];
	for (const message of session.messages) {
		lines.push(`## ${message.role === 'user' ? 'You' : 'Assistant'}`, '', message.content, '');
	}
	return lines.join('\n');
}

/** A filesystem-safe `.md` filename for `downloadFile`, derived from the title and the last
 *  update date so repeated downloads of the same session on different days don't collide. */
export function sessionFileName(session: ChatSession): string {
	const slug = session.title
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '');
	const date = session.updatedAt.slice(0, 10);
	return `${slug || 'chat-session'}-${date}.md`;
}
