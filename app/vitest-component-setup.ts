import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/svelte';
import { afterEach } from 'vitest';

// With the `browser` resolve condition SvelteKit serves `$env/dynamic/public` from this global, which
// the real client populates at boot; an empty object makes config fall back to its defaults.
(globalThis as Record<string, unknown>).__sveltekit_dev = { env: {} };

afterEach(() => cleanup());

// jsdom has no ResizeObserver, which Svelte's `bind:clientWidth` uses; it never reports a size here.
if (typeof ResizeObserver === 'undefined') {
	(globalThis as Record<string, unknown>).ResizeObserver = class {
		observe() {}
		unobserve() {}
		disconnect() {}
	};
}

// jsdom's Blob/File has no `arrayBuffer()` (schemes-lang STORY-628: `read-excel-file`'s universal build needs
// it to read an uploaded `.xlsx` File); FileReader is implemented, so bridge through it.
if (typeof Blob !== 'undefined' && typeof Blob.prototype.arrayBuffer !== 'function') {
	Blob.prototype.arrayBuffer = function (this: Blob): Promise<ArrayBuffer> {
		return new Promise((resolve, reject) => {
			const reader = new FileReader();
			reader.onload = () => resolve(reader.result as ArrayBuffer);
			reader.onerror = () => reject(reader.error);
			reader.readAsArrayBuffer(this);
		});
	};
}
