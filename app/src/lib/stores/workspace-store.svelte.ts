/**
 * Shared Workspace list (STORY-077), mirroring `namespace-store.svelte.ts` exactly: the navbar's
 * active-Workspace `<select>` and `+page.svelte`'s active-Workspace resolution both need the same
 * up-to-date list, so it's centralized here instead of each holding its own local array populated
 * via its own `sparqlConnector.fetchWorkspaces()` call.
 *
 * Not `localStorage`-backed (unlike `active-workspace-store.ts`) — Workspace *data* lives in
 * GraphDB, so this is a `.svelte.ts` reactive singleton, same shape as `namespace-store.svelte.ts`.
 */
import { sparqlConnector, type FetchedWorkspace } from '#lib/services/sparql-connector.js';
import { extractLocalName } from '#lib/utils/iri.js';

/** Mirrors every consumer's own `labelOf`/display fallback (`WorkspaceManagementView.svelte`,
 *  the navbar `<select>`): a Workspace's `rdfs:label` is normally always set by `insertWorkspace`,
 *  but sorting must use the same effective label that is actually shown, not a blank one. */
function sortKey(ws: FetchedWorkspace): string {
	return ws.label || extractLocalName(ws.iri);
}

function createWorkspaceStore() {
	let workspaces = $state<FetchedWorkspace[]>([]);
	let loading = $state(false);
	let initialized = false;
	let pending: Promise<void> | null = null;

	async function refresh(): Promise<void> {
		loading = true;
		try {
			// Sorted here, once, so every consumer (navbar `<select>`, `WorkspaceManagementView`'s list)
			// gets an alphabetical order for free.
			workspaces = (await sparqlConnector.fetchWorkspaces()).sort((a, b) =>
				sortKey(a).localeCompare(sortKey(b))
			);
		} finally {
			loading = false;
		}
	}

	/** Fetches once, the first time any consumer calls it; later calls are no-ops. Consumers that
	 *  mutate workspaces (create/rename/delete) or trigger a full reload should call `refresh()`
	 *  directly instead, to force a re-fetch. A failed load must not be remembered (STORY-005: a
	 *  401 while the session was expired must not permanently block every later caller, including
	 *  the retry right after the user signs back in), so a rejection resets `initialized`. */
	function ensureLoaded(): Promise<void> {
		if (!initialized) {
			initialized = true;
			pending = refresh();
			pending.catch(() => {
				initialized = false;
			});
		}
		return pending!;
	}

	return {
		get workspaces() {
			return workspaces;
		},
		get loading() {
			return loading;
		},
		ensureLoaded,
		refresh
	};
}

export const workspaceStore = createWorkspaceStore();
