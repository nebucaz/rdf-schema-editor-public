<script lang="ts">
	/** Must be rendered as a child of `<SvelteFlow>` (like `Background`/`Controls` below it) so
	 *  `useSvelteFlow()` can find its context without a `<SvelteFlowProvider>` ancestor.
	 *
	 *  Programmatic viewport changes (Workspace switch, canvas search jump) must go through this
	 *  component's `setViewport` rather than assigning `<SvelteFlow>`'s bound `viewport` prop directly:
	 *  that bound prop only updates the rendered CSS transform, not the pan-zoom engine's own cached
	 *  transform on the pane's DOM node. The two then disagree, and the next wheel-zoom computes its
	 *  delta against the stale cached transform, snapping the canvas away from the value just set. */
	import { untrack } from 'svelte';
	import { useSvelteFlow, type Viewport } from '@xyflow/svelte';

	interface Props {
		/** Set a new object (even with unchanged x/y/zoom) to request a jump; `null` requests nothing. */
		request: Viewport | null;
	}
	let { request }: Props = $props();
	const { setViewport } = useSvelteFlow();

	$effect(() => {
		if (!request) return;
		// `setViewport` reads `store.viewport`/`store.panZoom` synchronously before its first `await`,
		// and applying it writes `store.viewport` right back (via the pan-zoom engine's transform
		// callback) — without `untrack`, those reads become dependencies of this effect and that write
		// re-triggers it, looping forever. Only `request` itself should re-run this effect.
		untrack(() => void setViewport(request));
	});
</script>
