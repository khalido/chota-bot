<script lang="ts">
	import type { Snippet } from 'svelte';

	/**
	 * The first row of every admin page: title, one line on its state, and
	 * the page's actions on the right. Also sets the browser tab's title.
	 */
	let { title, meta, actions }: { title: string; meta?: Snippet | string; actions?: Snippet } =
		$props();
</script>

<svelte:head><title>chota · {title}</title></svelte:head>

<header class="flex flex-wrap items-center gap-x-3 gap-y-2">
	<h1 class="text-xl font-semibold tracking-tight">{title}</h1>
	{#if typeof meta === 'string'}
		<p class="text-sm text-muted-foreground">{meta}</p>
	{:else if meta}
		<p class="text-sm text-muted-foreground">{@render meta()}</p>
	{/if}
	{#if actions}
		<div class="ml-auto flex items-center gap-2">{@render actions()}</div>
	{/if}
</header>
