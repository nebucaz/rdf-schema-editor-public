/**
 * "Show schema/vocabulary constructs" preference for the `/identities` browser (`spec/class-instances`
 * STORY-687) — a per-browser opt-in to search/facet classes, properties, shapes, concept schemes and
 * collections alongside ordinary individuals (Confirmed Decision #2: one switch, off by default). Not
 * semantic RDF, so it stays in `localStorage`, following `node-color-store`/`layout-store`'s
 * injectable-storage pattern.
 */

import type { MinimalStorage } from './layout-store';

export interface IdentitySchemaConstructsStore {
	getShowSchemaConstructs(): boolean;
	setShowSchemaConstructs(show: boolean): void;
}

const STORAGE_KEY = 'rdf-schema-editor:identities-show-schema-constructs';

export class LocalStorageIdentitySchemaConstructsStore implements IdentitySchemaConstructsStore {
	private cache: boolean | null = null;

	constructor(
		private storage: MinimalStorage | undefined = typeof window !== 'undefined' ? window.localStorage : undefined
	) {}

	getShowSchemaConstructs(): boolean {
		if (this.cache !== null) return this.cache;
		// Anything other than the exact string "true" (absent key, or a malformed/foreign value) is off.
		this.cache = this.storage?.getItem(STORAGE_KEY) === 'true';
		return this.cache;
	}

	setShowSchemaConstructs(show: boolean): void {
		this.cache = show;
		if (!this.storage) return;
		try {
			this.storage.setItem(STORAGE_KEY, String(show));
		} catch {
			// Storage unavailable/full (e.g. private browsing): the choice just won't survive a reload.
		}
	}
}

export const identitySchemaConstructsStore: IdentitySchemaConstructsStore =
	new LocalStorageIdentitySchemaConstructsStore();
