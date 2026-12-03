import { describe, expect, it } from 'vitest';
import type { IssueOutcome } from './issues-client';
import { issueCounts, issuesByFinding } from './issue-merge';

const outcome = (over: Partial<IssueOutcome> = {}): IssueOutcome => ({
	findingId: 'f1', issueId: over.findingId ?? 'f1', status: 'open', assignee: '', externalUrl: '', isNew: false, ...over
});

describe('issue merge (STORY-387)', () => {
	it('indexes the outcomes by finding id', () => {
		const map = issuesByFinding([outcome(), outcome({ findingId: 'f2', issueId: 'f2', isNew: true })]);
		expect(map.get('f2')?.isNew).toBe(true);
		expect(map.get('f1')?.status).toBe('open');
		expect(map.get('nope')).toBeUndefined();
	});

	it('counts new, tracked and system-resolved over the findings shown', () => {
		const outcomes = [outcome({ findingId: 'a' }), outcome({ findingId: 'b', isNew: true }), outcome({ findingId: 'c' })];
		expect(issueCounts(['a', 'b', 'c'], issuesByFinding(outcomes), 4)).toEqual({ new: 1, tracked: 2, resolved: 4 });
		// a namespace filter hides b: only the visible findings count, the resolved number is run-wide
		expect(issueCounts(['a', 'c'], issuesByFinding(outcomes), 4)).toEqual({ new: 0, tracked: 2, resolved: 4 });
	});

	it('counts the findings of one individual as one issue', () => {
		const outcomes = [
			outcome({ findingId: 'a', issueId: 'i1', isNew: true }),
			outcome({ findingId: 'b', issueId: 'i1', isNew: true }),
			outcome({ findingId: 'c', issueId: 'i1', isNew: true }),
			outcome({ findingId: 'd', issueId: 'i2' })
		];
		expect(issueCounts(['a', 'b', 'c', 'd'], issuesByFinding(outcomes), 0)).toEqual({ new: 1, tracked: 1, resolved: 0 });
	});

	it('ignores a finding without an outcome', () => {
		expect(issueCounts(['x'], issuesByFinding([]), 0)).toEqual({ new: 0, tracked: 0, resolved: 0 });
	});
});
