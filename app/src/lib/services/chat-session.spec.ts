import { describe, expect, it } from 'vitest';
import {
	appendMessageToSession,
	createChatSession,
	DEFAULT_SESSION_TITLE,
	deriveTitle,
	sessionFileName,
	sessionToMarkdown
} from './chat-session.js';

describe('chat-session', () => {
	describe('createChatSession', () => {
		it('starts empty with the default title and matching created/updated timestamps', () => {
			const session = createChatSession('id-1', '2026-01-01T00:00:00.000Z');
			expect(session).toEqual({
				id: 'id-1',
				title: DEFAULT_SESSION_TITLE,
				createdAt: '2026-01-01T00:00:00.000Z',
				updatedAt: '2026-01-01T00:00:00.000Z',
				messages: []
			});
		});
	});

	describe('deriveTitle', () => {
		it('falls back to the default title with no user message', () => {
			expect(deriveTitle([])).toBe(DEFAULT_SESSION_TITLE);
			expect(deriveTitle([{ role: 'assistant', content: 'hi' }])).toBe(DEFAULT_SESSION_TITLE);
		});

		it('uses the first user message, trimmed and whitespace-collapsed', () => {
			expect(deriveTitle([{ role: 'user', content: '  what   classes exist?  ' }])).toBe('what classes exist?');
		});

		it('caps long questions with an ellipsis', () => {
			const long = 'x'.repeat(100);
			const title = deriveTitle([{ role: 'user', content: long }]);
			expect(title.length).toBe(60);
			expect(title.endsWith('…')).toBe(true);
		});

		it('falls back to the default title when the user message is blank after trimming', () => {
			expect(deriveTitle([{ role: 'user', content: '   ' }])).toBe(DEFAULT_SESSION_TITLE);
		});
	});

	describe('appendMessageToSession', () => {
		it('appends the message and bumps updatedAt, leaving createdAt untouched', () => {
			const session = createChatSession('id-1', '2026-01-01T00:00:00.000Z');
			const next = appendMessageToSession(session, { role: 'user', content: 'What classes exist?' }, '2026-01-01T00:01:00.000Z');
			expect(next.messages).toEqual([{ role: 'user', content: 'What classes exist?' }]);
			expect(next.createdAt).toBe('2026-01-01T00:00:00.000Z');
			expect(next.updatedAt).toBe('2026-01-01T00:01:00.000Z');
		});

		it('derives the title from the first user message while still untitled', () => {
			const session = createChatSession('id-1', '2026-01-01T00:00:00.000Z');
			const next = appendMessageToSession(session, { role: 'user', content: 'What classes exist?' }, '2026-01-01T00:01:00.000Z');
			expect(next.title).toBe('What classes exist?');
		});

		it('keeps a once-derived title on later messages, even another user turn', () => {
			let session = createChatSession('id-1', '2026-01-01T00:00:00.000Z');
			session = appendMessageToSession(session, { role: 'user', content: 'First question' }, '2026-01-01T00:01:00.000Z');
			session = appendMessageToSession(session, { role: 'assistant', content: 'answer' }, '2026-01-01T00:02:00.000Z');
			session = appendMessageToSession(session, { role: 'user', content: 'Second question' }, '2026-01-01T00:03:00.000Z');
			expect(session.title).toBe('First question');
		});

		it('does not mutate the original session object', () => {
			const session = createChatSession('id-1', '2026-01-01T00:00:00.000Z');
			appendMessageToSession(session, { role: 'user', content: 'hi' }, '2026-01-01T00:01:00.000Z');
			expect(session.messages).toEqual([]);
		});
	});

	describe('sessionToMarkdown', () => {
		it('renders the title, timestamps, and every message in order', () => {
			let session = createChatSession('id-1', '2026-01-01T00:00:00.000Z');
			session = appendMessageToSession(session, { role: 'user', content: 'What classes exist?' }, '2026-01-01T00:01:00.000Z');
			session = appendMessageToSession(session, { role: 'assistant', content: 'Person and Order.' }, '2026-01-01T00:02:00.000Z');
			const md = sessionToMarkdown(session);
			expect(md).toContain('# What classes exist?');
			expect(md).toContain('_Created: 2026-01-01T00:00:00.000Z_');
			expect(md).toContain('_Updated: 2026-01-01T00:02:00.000Z_');
			const youIndex = md.indexOf('## You');
			const questionIndex = md.indexOf('What classes exist?', youIndex);
			const assistantIndex = md.indexOf('## Assistant');
			const answerIndex = md.indexOf('Person and Order.', assistantIndex);
			expect(youIndex).toBeGreaterThanOrEqual(0);
			expect(questionIndex).toBeGreaterThan(youIndex);
			expect(assistantIndex).toBeGreaterThan(questionIndex);
			expect(answerIndex).toBeGreaterThan(assistantIndex);
		});

		it('renders just the header for an empty session', () => {
			const session = createChatSession('id-1', '2026-01-01T00:00:00.000Z');
			const md = sessionToMarkdown(session);
			expect(md).not.toContain('## You');
			expect(md).not.toContain('## Assistant');
		});
	});

	describe('sessionFileName', () => {
		it('slugifies the title and appends the update date', () => {
			let session = createChatSession('id-1', '2026-01-01T00:00:00.000Z');
			session = appendMessageToSession(session, { role: 'user', content: "What's X's domain?" }, '2026-03-05T12:00:00.000Z');
			expect(sessionFileName(session)).toBe('what-s-x-s-domain-2026-03-05.md');
		});

		it('falls back to a generic slug for an all-punctuation or empty title', () => {
			const session = createChatSession('id-1', '2026-01-01T00:00:00.000Z');
			expect(sessionFileName(session)).toBe('new-chat-2026-01-01.md');
		});
	});
});
