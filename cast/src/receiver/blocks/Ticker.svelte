<!--
  A one-line ticker for a short row across the screen: items slide slowly left and loop with no jump (two copies of
  the row, moved by exactly one copy's width). It stands still when everything fits. Items are plain text, each
  tagged with who it's for in their colour, or "All". Edges fade, so text doesn't cut off hard on the black.
-->
<script lang="ts">
	import { colourOf } from '../view.svelte.ts';

	type Item = { text: string; who?: string[] };
	let { items, title }: { items: Item[]; title?: string } = $props();

	/** Slide speed in the cell's own pixels a second; the short row's zoom (about 0.4) makes it calm on screen. */
	const SPEED = 110;
	let box = $state(0);
	let copy = $state(0);
	const moving = $derived(box > 0 && copy > box);
</script>

{#snippet row()}
	{#each items as item, i (i)}
		<span class="flex items-baseline gap-[1.4rem]">
			{#if item.who?.length}
				{#each item.who as name (name)}
					<span
						class="text-[2.4rem] font-semibold tracking-[0.12em] uppercase"
						style:color={colourOf(name) ?? 'var(--accent)'}>{name}</span
					>
				{/each}
			{:else}
				<span class="text-[2.4rem] font-semibold tracking-[0.12em] text-neutral-500 uppercase"
					>All</span
				>
			{/if}
			<span class="text-[4rem] text-neutral-200">{item.text}</span>
			<span class="px-[3.5rem] text-[3rem] text-neutral-600" aria-hidden="true">•</span>
		</span>
	{/each}
{/snippet}

<div class="flex h-full items-center gap-[2.5rem]">
	{#if title}
		<h2
			class="shrink-0 rounded-[0.6rem] bg-accent px-[1.6rem] py-[0.6rem] text-[2.4rem] font-semibold tracking-[0.14em] text-black uppercase"
		>
			{title}
		</h2>
	{/if}
	<div
		class="edges flex h-full min-w-0 flex-1 items-center overflow-hidden rounded-[0.8rem] bg-white/[0.04]"
		bind:clientWidth={box}
	>
		<div
			class={['flex w-max whitespace-nowrap', { moving }]}
			style:--ticker-s="{Math.max(1, copy / SPEED)}s"
		>
			<div class="flex shrink-0" bind:offsetWidth={copy}>{@render row()}</div>
			{#if moving}<div class="flex shrink-0" aria-hidden="true">{@render row()}</div>{/if}
		</div>
	</div>
</div>

<style>
	.edges {
		mask-image: linear-gradient(to right, transparent, black 3%, black 97%, transparent);
	}
	.moving {
		animation: ticker var(--ticker-s) linear infinite;
	}
	@keyframes ticker {
		to {
			transform: translateX(-50%);
		}
	}
</style>
