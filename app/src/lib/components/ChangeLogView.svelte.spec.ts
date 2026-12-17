import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import ChangeLogView from './ChangeLogView.svelte';
import type { ChangeLogItem } from '#lib/services/change-log.js';

vi.mock('#lib/utils/download.js', () => ({ downloadFile: vi.fn(), downloadBlob: vi.fn() }));
import { downloadFile } from '#lib/utils/download.js';

const entry = (over: Partial<ChangeLogItem> = {}): ChangeLogItem => ({
	iri: 'urn:e:1', kind: 'change', summary: 'Added concept "Bank"', rationale: 'CQ-3 needs it', term: 'urn:c:Bank',
	question: 'urn:q:3', changeKind: 'addition', version: '1.0.0', changedBy: 'alice', changedAt: '2026-03-04T05:06:07.089Z', ...over
});

describe('ChangeLogView (STORY-331)', () => {
	it('lists who, when, what and why', () => {
		render(ChangeLogView, { props: { entries: [entry()], onFilter: vi.fn(async () => {}) } });
		expect(screen.getByText('Added concept "Bank"')).toBeTruthy();
		expect(screen.getByText('alice')).toBeTruthy();
		expect(screen.getByText('CQ-3 needs it')).toBeTruthy();
		expect(screen.getByText('1.0.0')).toBeTruthy();
	});

	it('says so when the log is empty', () => {
		render(ChangeLogView, { props: { entries: [], onFilter: vi.fn(async () => {}) } });
		expect(screen.getByText(/no entries/i)).toBeTruthy();
	});

	it('renders a rejection distinctly from an approval, at a glance (STORY-657)', () => {
		const approval = entry({ iri: 'urn:e:1', summary: 'Approved change request "Bank"' });
		const rejection = entry({ iri: 'urn:e:2', summary: 'Rejected change request "Bank"', changeKind: '' });
		render(ChangeLogView, { props: { entries: [approval, rejection], onFilter: vi.fn(async () => {}) } });
		expect(screen.getByText('Approved change request "Bank"')).toBeTruthy();
		expect(screen.getByText('Rejected change request "Bank"')).toBeTruthy();
	});

	it('filters by term, question and version, leaving empty fields out', async () => {
		const onFilter = vi.fn(async () => {});
		render(ChangeLogView, { props: { entries: [entry()], onFilter } });
		await fireEvent.input(screen.getByLabelText('Term (IRI)'), { target: { value: 'urn:c:Bank' } });
		await fireEvent.input(screen.getByLabelText('Version'), { target: { value: '1.0.0' } });
		await fireEvent.click(screen.getByRole('button', { name: 'Filter' }));
		await waitFor(() => expect(onFilter).toHaveBeenCalledWith({ term: 'urn:c:Bank', version: '1.0.0' }));
		await fireEvent.input(screen.getByLabelText('Question (IRI)'), { target: { value: 'urn:q:3' } });
		await fireEvent.click(screen.getByRole('button', { name: 'Filter' }));
		await waitFor(() => expect(onFilter).toHaveBeenLastCalledWith({ term: 'urn:c:Bank', question: 'urn:q:3', version: '1.0.0' }));
	});
});

describe('ChangeLogView export (STORY-658)', () => {
	it('offers CSV, JSON and Markdown export, disabled when there is nothing to export', () => {
		render(ChangeLogView, { props: { entries: [], onFilter: vi.fn(async () => {}) } });
		expect((screen.getByRole('button', { name: 'Export' }) as HTMLButtonElement).disabled).toBe(true);
	});

	it('downloads a CSV of the entries currently shown', async () => {
		vi.mocked(downloadFile).mockClear();
		render(ChangeLogView, { props: { entries: [entry()], onFilter: vi.fn(async () => {}) } });
		await fireEvent.click(screen.getByRole('button', { name: 'Export' }));
		await fireEvent.click(screen.getByRole('menuitem', { name: 'CSV' }));
		expect(downloadFile).toHaveBeenCalledTimes(1);
		const [name, text, mime] = vi.mocked(downloadFile).mock.calls[0];
		expect(name).toMatch(/^change-log-\d{4}-\d{2}-\d{2}\.csv$/);
		expect(text).toContain('alice');
		expect(mime).toContain('csv');
	});

	it('downloads JSON of the entries currently shown', async () => {
		vi.mocked(downloadFile).mockClear();
		render(ChangeLogView, { props: { entries: [entry()], onFilter: vi.fn(async () => {}) } });
		await fireEvent.click(screen.getByRole('button', { name: 'Export' }));
		await fireEvent.click(screen.getByRole('menuitem', { name: 'JSON' }));
		const [name, text, mime] = vi.mocked(downloadFile).mock.calls[0];
		expect(name).toMatch(/\.json$/);
		expect(JSON.parse(text)).toEqual([entry()]);
		expect(mime).toContain('json');
	});

	it('downloads Markdown of the entries currently shown', async () => {
		vi.mocked(downloadFile).mockClear();
		render(ChangeLogView, { props: { entries: [entry()], onFilter: vi.fn(async () => {}) } });
		await fireEvent.click(screen.getByRole('button', { name: 'Export' }));
		await fireEvent.click(screen.getByRole('menuitem', { name: 'Markdown' }));
		const [name, text, mime] = vi.mocked(downloadFile).mock.calls[0];
		expect(name).toMatch(/\.md$/);
		expect(text).toContain('Added concept "Bank"');
		expect(mime).toContain('markdown');
	});
});
