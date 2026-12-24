import { describe, expect, it } from 'vitest';
import { resolveClassDeepLink } from './canvas-class-deep-link';

const CLASSES = [{ iri: 'urn:core#Application' }, { iri: 'urn:core#Person' }];

describe('resolveClassDeepLink (class-instances STORY-693)', () => {
	it('returns null for a missing/empty param', () => {
		expect(resolveClassDeepLink(null, CLASSES, new Set())).toBeNull();
		expect(resolveClassDeepLink('', CLASSES, new Set())).toBeNull();
	});

	it('returns null for an IRI that is not a declared class, without throwing', () => {
		expect(resolveClassDeepLink('urn:core#NotAClass', CLASSES, new Set())).toBeNull();
	});

	it('resolves a declared class already on the workspace as not needing to be added', () => {
		expect(
			resolveClassDeepLink('urn:core#Application', CLASSES, new Set(['urn:core#Application']))
		).toEqual({ iri: 'urn:core#Application', alreadyMember: true });
	});

	it('resolves a declared class not yet on the workspace as needing to be added first', () => {
		expect(resolveClassDeepLink('urn:core#Application', CLASSES, new Set())).toEqual({
			iri: 'urn:core#Application',
			alreadyMember: false
		});
	});
});
