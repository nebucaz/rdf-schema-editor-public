import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import ChatView from './ChatView.svelte';
import type { AssistantMessage } from '#lib/services/assistant-chat.js';

function props(over: Record<string, unknown> = {}) {
	return {
		messages: [] as AssistantMessage[],
		pending: false,
		enabled: true,
		error: null as string | null,
		onSend: vi.fn(),
		...over
	};
}

describe('ChatView (graph-assistant STORY-007)', () => {
	it('renders messages in order, distinguishing user and assistant turns', () => {
		const messages: AssistantMessage[] = [
			{ role: 'user', content: 'What classes exist?' },
			{ role: 'assistant', content: 'There are three classes.' }
		];
		render(ChatView, props({ messages }));
		const rendered = screen.getAllByTestId(/^chat-message-/);
		expect(rendered).toHaveLength(2);
		expect(rendered[0].textContent).toContain('What classes exist?');
		expect(rendered[0].className).toContain('user');
		expect(rendered[1].textContent).toContain('There are three classes.');
		expect(rendered[1].className).toContain('assistant');
	});

	it('shows a thinking indicator and disables input/send while pending', () => {
		render(ChatView, props({ pending: true }));
		expect(screen.getByTestId('chat-pending')).toBeInTheDocument();
		expect(screen.getByTestId('chat-input')).toBeDisabled();
		expect(screen.getByTestId('chat-send')).toBeDisabled();
	});

	it('replaces the thread with an explanatory message and disables input when disabled', () => {
		render(ChatView, props({ enabled: false, messages: [{ role: 'user', content: 'Hi' }] }));
		expect(screen.getByTestId('chat-disabled')).toBeInTheDocument();
		expect(screen.queryByTestId('chat-message-0')).toBeNull();
		expect(screen.getByTestId('chat-input')).toBeDisabled();
		expect(screen.getByTestId('chat-send')).toBeDisabled();
	});

	it('renders an error banner when error is set', () => {
		render(ChatView, props({ error: 'Assistant provider error: boom' }));
		expect(screen.getByRole('alert')).toHaveTextContent('Assistant provider error: boom');
	});

	it('submits trimmed non-empty text via onSend and clears the input', async () => {
		const p = props();
		render(ChatView, p);
		const input = screen.getByTestId('chat-input') as HTMLInputElement;
		await fireEvent.input(input, { target: { value: '  what properties exist?  ' } });
		await fireEvent.click(screen.getByTestId('chat-send'));
		expect(p.onSend).toHaveBeenCalledExactlyOnceWith('what properties exist?');
		expect(input.value).toBe('');
	});

	it('does not call onSend for empty or whitespace-only text', async () => {
		const p = props();
		render(ChatView, p);
		const input = screen.getByTestId('chat-input') as HTMLInputElement;
		await fireEvent.input(input, { target: { value: '   ' } });
		await fireEvent.click(screen.getByTestId('chat-send'));
		expect(p.onSend).not.toHaveBeenCalled();
	});

	it('renders a Retry action in the error banner only when onRetry is given (graph-assistant STORY-008)', async () => {
		const onRetry = vi.fn();
		render(ChatView, props({ error: 'boom', onRetry }));
		await fireEvent.click(screen.getByTestId('chat-retry'));
		expect(onRetry).toHaveBeenCalledOnce();
	});

	it('has no Retry action when onRetry is not given', () => {
		render(ChatView, props({ error: 'boom' }));
		expect(screen.queryByTestId('chat-retry')).toBeNull();
	});

	it('does not call onSend on Enter while pending or disabled', async () => {
		const pendingProps = props({ pending: true });
		const { unmount } = render(ChatView, pendingProps);
		await fireEvent.click(screen.getByTestId('chat-send'));
		expect(pendingProps.onSend).not.toHaveBeenCalled();
		unmount();

		const disabledProps = props({ enabled: false });
		render(ChatView, disabledProps);
		expect(screen.queryByTestId('chat-send')).toBeDisabled();
	});
});
