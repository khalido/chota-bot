<!--
  "Leave in 6 min", big, with a bar that fills as the time nears. The minutes ease down (Tween) rather than jump, and
  the colour warms from the accent to amber in the last three minutes. Nothing blinks. A late bus shows in amber, and
  the bus after it sits underneath, for when this one is missed.
-->
<script lang="ts">
	import { Tween } from 'svelte/motion';
	import { cubicOut } from 'svelte/easing';
	import type { Block } from '../../protocol/schema.ts';
	import { at, time, view } from '../view.svelte.ts';

	let { block }: { block: Extract<Block, { type: 'leave' }> } = $props();
	const leaveAt = $derived(at(block.at));
	const from = $derived(block.from ? at(block.from) : leaveAt - 30 * 60_000);
	const left = $derived(Math.ceil((leaveAt - view.now) / 60_000));
	const mins = Tween.of(() => Math.max(0, left), { duration: 900, easing: cubicOut });
	const done = Tween.of(() => Math.min(1, Math.max(0, (view.now - from) / (leaveAt - from))), {
		duration: 1000,
		easing: cubicOut
	});
	const urgent = $derived(left <= 3);
	/** "M30 at 7:52 · 3 min late · by 7:46": the late part in amber. */
	const parts = $derived([
		...(block.note ? [{ text: block.note }] : []),
		...(block.late ? [{ text: `${block.late} min late`, late: true }] : []),
		{ text: `by ${time(leaveAt)}` }
	]);
</script>

<div class="flex h-full flex-col">
	<h2 class="label">{block.label ?? 'Leave'}</h2>
	<div class="mt-3 flex items-baseline gap-4 {urgent ? 'text-amber-300' : 'text-neutral-100'}">
		{#if left > 0}
			<span class="text-[2.4rem] font-light">in</span>
			<span class="font-num text-[9.5rem] leading-none font-medium tabular-nums"
				>{Math.round(mins.current)}</span
			>
			<span class="text-[2.4rem] font-light">min</span>
		{:else if left > -5}
			<span class="font-num text-[7rem] leading-none">Leave now</span>
		{:else}
			<span class="text-[3rem] leading-none font-light text-neutral-500">Gone</span>
		{/if}
	</div>
	<div class="mt-5 h-[0.5rem] overflow-hidden rounded-full bg-white/[0.08]">
		<div
			class="h-full origin-left rounded-full {urgent ? 'bg-amber-300/80' : 'bg-accent'}"
			style:transform="scaleX({done.current})"
		></div>
	</div>
	<div class="mt-3 truncate text-[1.6rem] text-neutral-400">
		{#each parts as p, i (i)}<span class={p.late ? 'text-amber-300' : ''}
				>{i ? ' · ' : ''}{p.text}</span
			>{/each}
	</div>
	{#if block.next}
		<div class="mt-1 truncate text-[1.4rem] text-neutral-500">
			Miss it: next {block.next.note ? `${block.next.note} ` : ''}at {time(at(block.next.at))}
		</div>
	{/if}
</div>
