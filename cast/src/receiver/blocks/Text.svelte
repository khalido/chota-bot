<!--
  Markdown-ish text. With `reveal` it is a question on one line, sized for a short row across the screen (its cell is
  zoomed small), and at `reveal.at` the answer fades in where the question was. With `ticker` it is a scrolling
  line of plain-text items instead (Ticker.svelte).
-->
<script lang="ts">
	import { cubicOut } from 'svelte/easing';
	import { fade } from 'svelte/transition';
	import type { Block } from '../../protocol/schema.ts';
	import { markdown, type Span } from '../markdown.ts';
	import { at, time, view } from '../view.svelte.ts';
	import Ticker from './Ticker.svelte';

	let { block }: { block: Extract<Block, { type: 'text' }> } = $props();
	const paras = $derived(markdown(block.text));
	const revealAt = $derived(block.reveal ? at(block.reveal.at) : 0);
	const answered = $derived(!!block.reveal && view.now >= revealAt);
</script>

{#snippet line(spans: Span[])}
	{#each spans as s, i (i)}
		{#if s.kind === 'bold'}<strong class="font-semibold text-neutral-100">{s.text}</strong>
		{:else if s.kind === 'italic'}<em>{s.text}</em>
		{:else if s.kind === 'code'}<code class="rounded bg-white/[0.07] px-2 font-mono text-[0.9em]"
				>{s.text}</code
			>
		{:else}{s.text}{/if}
	{/each}
{/snippet}

{#if block.ticker}
	<Ticker items={block.ticker} title={block.title} />
{:else if block.reveal}
	<div class="flex h-full items-center gap-[3.5rem]">
		{#if block.title}<h2 class="label shrink-0" style:font-size="2.4rem">{block.title}</h2>{/if}
		{#if answered}
			<p
				class="line-clamp-2 min-w-0 flex-1 text-[3.4rem] leading-tight text-accent"
				in:fade={{ duration: 2400, easing: cubicOut }}
			>
				{block.reveal.text}
			</p>
		{:else}
			<p class="line-clamp-2 min-w-0 flex-1 text-[3.4rem] leading-tight text-neutral-200">
				{block.text}
			</p>
			<span class="shrink-0 text-[2.8rem] text-neutral-500">Answer at {time(revealAt)}</span>
		{/if}
	</div>
{:else}
	{#if block.title}<h2 class="label mb-6">{block.title}</h2>{/if}
	<div class="max-w-[60rem] space-y-6 text-[2rem] leading-normal text-neutral-300">
		{#each paras as p, i (i)}
			{#if p.kind === 'heading'}<h3 class="text-[3rem] leading-tight font-light text-neutral-200">
					{@render line(p.spans)}
				</h3>
			{:else if p.kind === 'para'}<p>{@render line(p.spans)}</p>
			{:else if p.kind === 'bullets'}
				<ul class="space-y-2">
					{#each p.items as item, j (j)}<li class="flex gap-4">
							<span class="text-accent">•</span><span>{@render line(item)}</span>
						</li>{/each}
				</ul>
			{/if}
		{/each}
	</div>
{/if}
