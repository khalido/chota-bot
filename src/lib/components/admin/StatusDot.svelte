<script lang="ts">
	import type { Tone } from '#lib/server/channels/types.ts';

	/** The admin pages' one status mark: a dot, or a thin bar in a run strip. */
	let { tone, bar = false }: { tone: Tone; bar?: boolean } = $props();

	const fill: Record<Tone, string> = {
		ok: 'bg-emerald-500',
		warn: 'bg-amber-500',
		bad: 'bg-red-500',
		off: 'bg-neutral-300 dark:bg-neutral-600'
	};
</script>

<span
	class={[
		'inline-block shrink-0',
		bar ? 'h-4 w-1.5 rounded-sm' : 'size-2.5 rounded-full',
		fill[tone]
	]}
	aria-hidden="true"
></span>
