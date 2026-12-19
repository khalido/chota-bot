<script lang="ts">
	import type { QuoteCard } from '#lib/server/tools/clock-quotes.ts';

	/** The book and author behind a clock quote (curios companions); either may be missing. */
	let { book, author }: { book: QuoteCard | null; author: QuoteCard | null } = $props();
	const cards = $derived([book, author].filter((c): c is QuoteCard => c !== null));
</script>

<div class="space-y-4">
	{#each cards as c, i (i)}
		<section class="flex gap-3">
			{#if c.image}
				<img
					src={c.image}
					alt=""
					class="h-20 w-14 shrink-0 rounded-sm object-cover"
					loading="lazy"
					referrerpolicy="no-referrer"
				/>
			{/if}
			<div class="min-w-0 space-y-1">
				<div class="font-medium">
					{c.name}{#if c.years}<span class="ml-1.5 text-xs font-normal text-muted-foreground"
							>{c.years}</span
						>{/if}
				</div>
				{#if c.blurb}<p class="text-sm leading-snug">{c.blurb}</p>{/if}
				{#if c.tidbit}<p class="text-sm leading-snug text-muted-foreground italic">
						{c.tidbit}
					</p>{/if}
				{#if c.url}<a
						href={c.url}
						target="_blank"
						rel="noopener noreferrer"
						class="text-xs text-muted-foreground underline underline-offset-2">Read more</a
					>{/if}
			</div>
		</section>
	{/each}
</div>
