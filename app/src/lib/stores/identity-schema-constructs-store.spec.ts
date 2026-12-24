import { describe, expect, it } from 'vitest';
import { LocalStorageIdentitySchemaConstructsStore } from './identity-schema-constructs-store';
import type { MinimalStorage } from './layout-store';

function fakeStorage(): MinimalStorage & { data: Record<string, string> } {
	const data: Record<string, string> = {};
	return { data, getItem: (k) => data[k] ?? null, setItem: (k, v) => void (data[k] = v) };
}

describe('LocalStorageIdentitySchemaConstructsStore (STORY-687)', () => {
	it('is off by default when the key is absent', () => {
		expect(
			new LocalStorageIdentitySchemaConstructsStore(fakeStorage()).getShowSchemaConstructs()
		).toBe(false);
	});

	it('remembers the choice across instances', () => {
		const storage = fakeStorage();
		new LocalStorageIdentitySchemaConstructsStore(storage).setShowSchemaConstructs(true);
		expect(storage.data['rdf-schema-editor:identities-show-schema-constructs']).toBe('true');
		expect(new LocalStorageIdentitySchemaConstructsStore(storage).getShowSchemaConstructs()).toBe(true);
	});

	it('treats a malformed/non-boolean stored value as false', () => {
		const storage = fakeStorage();
		storage.data['rdf-schema-editor:identities-show-schema-constructs'] = 'not-a-boolean';
		expect(new LocalStorageIdentitySchemaConstructsStore(storage).getShowSchemaConstructs()).toBe(false);
	});

	it('keeps working without storage', () => {
		const store = new LocalStorageIdentitySchemaConstructsStore(undefined);
		expect(store.getShowSchemaConstructs()).toBe(false);
		store.setShowSchemaConstructs(true);
		expect(store.getShowSchemaConstructs()).toBe(true);
	});
});
