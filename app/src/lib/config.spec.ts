import { describe, it, expect } from 'vitest';
import {
	namespaceGraphs,
	namespaceOfConceptIri,
	namespaceOfConstructGraph,
	namespaceOfVocabGraph,
	DEFAULT_NAMESPACE_BASE_IRI,
	SCHEMA_NAMESPACE,
	SHAPES_NAMESPACE
} from './config';

describe('namespaceGraphs (STORY-025)', () => {
	it('derives instances/schema/shapes/catalog graphs from a base IRI with no trailing slash', () => {
		expect(namespaceGraphs('http://example.org/ns')).toEqual({
			instances: 'http://example.org/ns',
			schema: 'http://example.org/ns/schema',
			shapes: 'http://example.org/ns/shapes',
			catalog: 'http://example.org/ns/catalog'
		});
	});

	it('normalizes a trailing slash so no double-slash appears in the derived graphs', () => {
		expect(namespaceGraphs('http://example.org/ns/')).toEqual({
			instances: 'http://example.org/ns',
			schema: 'http://example.org/ns/schema',
			shapes: 'http://example.org/ns/shapes',
			catalog: 'http://example.org/ns/catalog'
		});
	});

	it('works for an https base IRI too', () => {
		expect(namespaceGraphs('https://example.org/gov')).toEqual({
			instances: 'https://example.org/gov',
			schema: 'https://example.org/gov/schema',
			shapes: 'https://example.org/gov/shapes',
			catalog: 'https://example.org/gov/catalog'
		});
	});

	it('adds the vocab graph only when the namespace is the marked core one (STORY-321)', () => {
		expect(namespaceGraphs('http://example.org/core/', { vocab: true })).toEqual({
			instances: 'http://example.org/core',
			schema: 'http://example.org/core/schema',
			shapes: 'http://example.org/core/shapes',
			catalog: 'http://example.org/core/catalog',
			vocab: 'http://example.org/core/vocab'
		});
		expect(namespaceGraphs('http://example.org/gov', { vocab: false })).not.toHaveProperty('vocab');
		expect(namespaceGraphs('http://example.org/gov')).not.toHaveProperty('vocab');
	});

	it('reproduces the default namespace\'s existing schema/shapes namespace IRIs unchanged', () => {
		const graphs = namespaceGraphs(DEFAULT_NAMESPACE_BASE_IRI);
		expect(`${graphs.schema}#`).toBe(SCHEMA_NAMESPACE);
		expect(`${graphs.shapes}#`).toBe(SHAPES_NAMESPACE);
	});
});

describe('namespaceOfVocabGraph (move-concept STORY-650)', () => {
	it('strips the /vocab suffix back to the owning namespace base IRI', () => {
		expect(namespaceOfVocabGraph('http://example.org/core/vocab')).toBe('http://example.org/core');
	});

	it('is the exact inverse of namespaceGraphs(base, { vocab: true }).vocab', () => {
		const base = 'https://example.org/gov';
		expect(namespaceOfVocabGraph(namespaceGraphs(base, { vocab: true }).vocab!)).toBe(base);
	});

	it('returns null for a graph IRI that is not a /vocab graph', () => {
		expect(namespaceOfVocabGraph('http://example.org/core/schema')).toBeNull();
		expect(namespaceOfVocabGraph('http://example.org/core')).toBeNull();
	});
});

describe('namespaceOfConstructGraph (class-instances STORY-689/690)', () => {
	it('strips a /schema suffix back to the owning namespace base IRI', () => {
		expect(namespaceOfConstructGraph('http://example.org/core/schema')).toBe('http://example.org/core');
	});

	it('strips a /shapes suffix back to the owning namespace base IRI', () => {
		expect(namespaceOfConstructGraph('http://example.org/core/shapes')).toBe('http://example.org/core');
	});

	it('is the exact inverse of namespaceGraphs(base).schema/.shapes', () => {
		const base = 'https://example.org/gov';
		const graphs = namespaceGraphs(base);
		expect(namespaceOfConstructGraph(graphs.schema)).toBe(base);
		expect(namespaceOfConstructGraph(graphs.shapes)).toBe(base);
	});

	it('returns null for a graph IRI that is neither a /schema nor a /shapes graph', () => {
		expect(namespaceOfConstructGraph('http://example.org/core/vocab')).toBeNull();
		expect(namespaceOfConstructGraph('http://example.org/core')).toBeNull();
	});
});

describe('namespaceOfConceptIri (ontology-pipeline STORY-664)', () => {
	it('recovers the owning vocabulary namespace from a concept IRI minted under it', () => {
		expect(namespaceOfConceptIri('http://example.org/core/vocab#Bank')).toBe('http://example.org/core');
	});

	it('returns null for an IRI with no fragment', () => {
		expect(namespaceOfConceptIri('http://example.org/core/vocab')).toBeNull();
	});

	it('returns null for a fragment IRI whose prefix is not a /vocab graph', () => {
		expect(namespaceOfConceptIri('http://example.org/core/schema#Bank')).toBeNull();
	});
});

describe('loadRuntimeConfig (static-frontend STORY-011)', () => {
	const respond = (body: unknown, ok = true) =>
		(async () => ({ ok, status: ok ? 200 : 503, json: async () => body })) as unknown as typeof fetch;

	it('takes the default namespace base IRI and devLoginEnabled from /api/config', async () => {
		const { loadRuntimeConfig } = await import('./config');
		const result = await loadRuntimeConfig(
			respond({ defaultNamespaceBaseIri: 'http://example.org/ns/schema#', devLoginEnabled: true })
		);
		expect(result).toEqual({ ok: true, defaultNamespaceBaseIri: 'http://example.org/ns', devLoginEnabled: true, issueTracker: { name: '', enabled: false }, sessionHeartbeatIntervalSeconds: 600, serviceNow: { enabled: false, name: '', bulkCap: 0, syncEnabled: false }, translationEnabled: false, assistantEnabled: false, conceptWriterEnabled: false, questionWriterEnabled: false });
	});

	it('reports a failed request as an error', async () => {
		const { loadRuntimeConfig } = await import('./config');
		const result = await loadRuntimeConfig(respond({}, false));
		expect(result.ok).toBe(false);
	});

	it('reports a network failure or a malformed body as an error', async () => {
		const { loadRuntimeConfig } = await import('./config');
		const down = (async () => {
			throw new TypeError('offline');
		}) as unknown as typeof fetch;
		expect((await loadRuntimeConfig(down)).ok).toBe(false);
		expect((await loadRuntimeConfig(respond({ nope: 1 }))).ok).toBe(false);
	});
});

describe('issue tracker config (STORY-386)', () => {
	it('falls back to a disabled tracker in tests and builds', async () => {
		const { ISSUE_TRACKER } = await import('./config');
		expect(ISSUE_TRACKER).toEqual({ name: '', enabled: false });
	});

	it('reads issueTracker from /api/config and tolerates its absence', async () => {
		const { loadRuntimeConfig } = await import('./config');
		const reply = (body: unknown) => (async () => new Response(JSON.stringify(body), { status: 200 })) as unknown as typeof fetch;
		const base = { defaultNamespaceBaseIri: 'http://x/ns', devLoginEnabled: false };
		expect(await loadRuntimeConfig(reply({ ...base, issueTracker: { name: 'ServiceNow', enabled: true } }))).toMatchObject({ ok: true, issueTracker: { name: 'ServiceNow', enabled: true } });
		expect(await loadRuntimeConfig(reply(base))).toMatchObject({ ok: true, issueTracker: { name: '', enabled: false } });
	});

	it('reads serviceNow from /api/config and treats its absence as off', async () => {
		const { loadRuntimeConfig } = await import('./config');
		const reply = (body: unknown) => (async () => new Response(JSON.stringify(body), { status: 200 })) as unknown as typeof fetch;
		const base = { defaultNamespaceBaseIri: 'http://x/ns', devLoginEnabled: false };
		expect(await loadRuntimeConfig(reply({ ...base, serviceNow: { enabled: true, name: 'ServiceNow', bulkCap: 25, syncEnabled: false } }))).toMatchObject({
			ok: true,
			serviceNow: { enabled: true, name: 'ServiceNow', bulkCap: 25, syncEnabled: false }
		});
		expect(await loadRuntimeConfig(reply({ ...base, serviceNow: { enabled: 'yes', bulkCap: '5' } }))).toMatchObject({
			serviceNow: { enabled: false, name: '', bulkCap: 0, syncEnabled: false }
		});
	});

	it('exposes SERVICE_NOW as off in tests', async () => {
		const { SERVICE_NOW } = await import('./config');
		expect(SERVICE_NOW.enabled).toBe(false);
	});
});

describe('session heartbeat interval config (session-heartbeat STORY-002)', () => {
	const reply = (body: unknown) => (async () => new Response(JSON.stringify(body), { status: 200 })) as unknown as typeof fetch;
	const base = { defaultNamespaceBaseIri: 'http://x/ns', devLoginEnabled: false };

	it('reads sessionHeartbeatIntervalSeconds from /api/config when present', async () => {
		const { loadRuntimeConfig } = await import('./config');
		expect(await loadRuntimeConfig(reply({ ...base, sessionHeartbeatIntervalSeconds: 120 }))).toMatchObject({
			ok: true,
			sessionHeartbeatIntervalSeconds: 120
		});
	});

	it.each([
		['absent', {}],
		['zero', { sessionHeartbeatIntervalSeconds: 0 }],
		['negative', { sessionHeartbeatIntervalSeconds: -5 }],
		['not a number', { sessionHeartbeatIntervalSeconds: '120' }]
	])('falls back to 600 when %s', async (_label, extra) => {
		const { loadRuntimeConfig } = await import('./config');
		expect(await loadRuntimeConfig(reply({ ...base, ...extra }))).toMatchObject({
			ok: true,
			sessionHeartbeatIntervalSeconds: 600
		});
	});

	it('exposes SESSION_HEARTBEAT_INTERVAL_SECONDS as the default in tests', async () => {
		const { SESSION_HEARTBEAT_INTERVAL_SECONDS } = await import('./config');
		expect(SESSION_HEARTBEAT_INTERVAL_SECONDS).toBe(600);
	});
});

describe('translation config (STORY-669)', () => {
	it('reads translation.enabled from /api/config and treats its absence as off', async () => {
		const { loadRuntimeConfig } = await import('./config');
		const reply = (body: unknown) => (async () => new Response(JSON.stringify(body), { status: 200 })) as unknown as typeof fetch;
		const base = { defaultNamespaceBaseIri: 'http://x/ns', devLoginEnabled: false };
		expect(await loadRuntimeConfig(reply({ ...base, translation: { enabled: true } }))).toMatchObject({
			ok: true,
			translationEnabled: true
		});
		expect(await loadRuntimeConfig(reply(base))).toMatchObject({ ok: true, translationEnabled: false });
		expect(await loadRuntimeConfig(reply({ ...base, translation: { enabled: 'yes' } }))).toMatchObject({
			translationEnabled: false
		});
	});

	it('exposes TRANSLATION_ENABLED as off in tests', async () => {
		const { TRANSLATION_ENABLED } = await import('./config');
		expect(TRANSLATION_ENABLED).toBe(false);
	});
});

describe('assistant config (graph-assistant STORY-005)', () => {
	it('reads assistant.enabled from /api/config and treats its absence as off', async () => {
		const { loadRuntimeConfig } = await import('./config');
		const reply = (body: unknown) => (async () => new Response(JSON.stringify(body), { status: 200 })) as unknown as typeof fetch;
		const base = { defaultNamespaceBaseIri: 'http://x/ns', devLoginEnabled: false };
		expect(await loadRuntimeConfig(reply({ ...base, assistant: { enabled: true } }))).toMatchObject({
			ok: true,
			assistantEnabled: true
		});
		expect(await loadRuntimeConfig(reply(base))).toMatchObject({ ok: true, assistantEnabled: false });
		expect(await loadRuntimeConfig(reply({ ...base, assistant: { enabled: 'yes' } }))).toMatchObject({
			assistantEnabled: false
		});
	});

	it('exposes ASSISTANT_ENABLED as off in tests', async () => {
		const { ASSISTANT_ENABLED } = await import('./config');
		expect(ASSISTANT_ENABLED).toBe(false);
	});
});

describe('concept writer config (ai-writer STORY-007)', () => {
	it('reads conceptWriter.enabled from /api/config and treats its absence as off', async () => {
		const { loadRuntimeConfig } = await import('./config');
		const reply = (body: unknown) => (async () => new Response(JSON.stringify(body), { status: 200 })) as unknown as typeof fetch;
		const base = { defaultNamespaceBaseIri: 'http://x/ns', devLoginEnabled: false };
		expect(await loadRuntimeConfig(reply({ ...base, conceptWriter: { enabled: true } }))).toMatchObject({
			ok: true,
			conceptWriterEnabled: true
		});
		expect(await loadRuntimeConfig(reply(base))).toMatchObject({ ok: true, conceptWriterEnabled: false });
		expect(await loadRuntimeConfig(reply({ ...base, conceptWriter: { enabled: 'yes' } }))).toMatchObject({
			conceptWriterEnabled: false
		});
	});

	it('exposes CONCEPT_WRITER_ENABLED as off in tests', async () => {
		const { CONCEPT_WRITER_ENABLED } = await import('./config');
		expect(CONCEPT_WRITER_ENABLED).toBe(false);
	});
});

describe('question writer config (competency-question-assistant STORY-009)', () => {
	it('reads questionWriter.enabled from /api/config and treats its absence as off', async () => {
		const { loadRuntimeConfig } = await import('./config');
		const reply = (body: unknown) => (async () => new Response(JSON.stringify(body), { status: 200 })) as unknown as typeof fetch;
		const base = { defaultNamespaceBaseIri: 'http://x/ns', devLoginEnabled: false };
		expect(await loadRuntimeConfig(reply({ ...base, questionWriter: { enabled: true } }))).toMatchObject({
			ok: true,
			questionWriterEnabled: true
		});
		expect(await loadRuntimeConfig(reply(base))).toMatchObject({ ok: true, questionWriterEnabled: false });
		expect(await loadRuntimeConfig(reply({ ...base, questionWriter: { enabled: 'yes' } }))).toMatchObject({
			questionWriterEnabled: false
		});
	});

	it('exposes QUESTION_WRITER_ENABLED as off in tests', async () => {
		const { QUESTION_WRITER_ENABLED } = await import('./config');
		expect(QUESTION_WRITER_ENABLED).toBe(false);
	});
});
