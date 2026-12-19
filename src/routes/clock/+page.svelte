<script lang="ts">
	import Clock from '#lib/components/Clock.svelte';
	import { refreshAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	// Refresh quote + weather once a minute (the clock itself ticks client-side).
	$effect(() => {
		const id = setInterval(() => refreshAll(), 60_000);
		return () => clearInterval(id);
	});
</script>

<svelte:head><title>Chota — Clock</title></svelte:head>

<!-- Tap anywhere to return: the link is a full-screen layer behind the clock,
     which lets taps through except on the attribution, which opens the book
     and author card. A button can't sit inside a link. -->
<div class="relative">
	<a href={resolve('/')} class="absolute inset-0 z-0" aria-label="Back to dashboard"></a>
	<div class="pointer-events-none relative z-10">
		<Clock quote={data.quote} weather={data.weather} cards={data.cards} size="full" />
	</div>
</div>
