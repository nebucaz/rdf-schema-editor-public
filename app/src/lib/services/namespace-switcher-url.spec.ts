import { describe, expect, it } from 'vitest';
import { resolveActiveNamespace, scopeToRequestedNamespace, withNamespaceParam } from './namespace-switcher-url';

describe('resolveActiveNamespace (STORY-634)', () => {
	it('uses the requested namespace when it is one of the available ones', () => {
		expect(resolveActiveNamespace('http://e/gov', ['http://e/core', 'http://e/gov'])).toBe('http://e/gov');
	});

	it('falls back to the first available namespace when nothing was requested', () => {
		expect(resolveActiveNamespace(null, ['http://e/core', 'http://e/gov'])).toBe('http://e/core');
	});

	it('falls back to the first available namespace when the requested one no longer exists', () => {
		expect(resolveActiveNamespace('http://e/gone', ['http://e/core', 'http://e/gov'])).toBe('http://e/core');
	});

	it('is null when there are no available namespaces', () => {
		expect(resolveActiveNamespace('http://e/core', [])).toBeNull();
	});
});

describe('withNamespaceParam (STORY-634)', () => {
	it('sets ?ns= to the chosen namespace when it is not the default one', () => {
		const params = withNamespaceParam(new URLSearchParams('tab=schemes'), 'http://e/gov', 'http://e/core');
		expect(params.get('ns')).toBe('http://e/gov');
		expect(params.get('tab')).toBe('schemes');
	});

	it('removes ?ns= when the chosen namespace is the default one, keeping the URL clean', () => {
		const params = withNamespaceParam(new URLSearchParams('ns=http://e/gov&tab=schemes'), 'http://e/core', 'http://e/core');
		expect(params.has('ns')).toBe(false);
		expect(params.get('tab')).toBe('schemes');
	});

	it('keeps every other parameter untouched', () => {
		const params = withNamespaceParam(new URLSearchParams('q=bank&page=2'), 'http://e/gov', 'http://e/core');
		expect(params.get('q')).toBe('bank');
		expect(params.get('page')).toBe('2');
	});
});

describe('scopeToRequestedNamespace (STORY-636)', () => {
	it('scopes to just the requested namespace when it is one of the available ones', () => {
		expect(scopeToRequestedNamespace('http://e/gov', ['http://e/core', 'http://e/gov'])).toEqual(['http://e/gov']);
	});

	it('searches every available namespace when nothing was requested', () => {
		expect(scopeToRequestedNamespace(null, ['http://e/core', 'http://e/gov'])).toEqual(['http://e/core', 'http://e/gov']);
	});

	it('searches every available namespace when the requested one does not exist, unlike resolveActiveNamespace', () => {
		expect(scopeToRequestedNamespace('http://e/gone', ['http://e/core', 'http://e/gov'])).toEqual(['http://e/core', 'http://e/gov']);
	});

	it('is an empty list when there are no available namespaces', () => {
		expect(scopeToRequestedNamespace(null, [])).toEqual([]);
	});
});
