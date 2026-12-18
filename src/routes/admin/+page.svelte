<script lang="ts">
	import AdminOverview from '#lib/components/admin/AdminOverview.svelte';
	import PageHeader from '#lib/components/admin/PageHeader.svelte';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
</script>

<PageHeader title="Overview" />

<AdminOverview status={data.status} now={data.status.now} />
