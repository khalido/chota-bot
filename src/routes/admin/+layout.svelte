<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { authClient } from '#lib/auth-client.ts';

	let { data, children } = $props();

	// URL-routed tabs: each is a page, so plain links rather than shadcn Tabs
	// (those hold in-page state). `dot` counts what needs a parent there.
	const tabs = $derived([
		{ href: resolve('admin'), label: 'Overview', dot: data.attention.overview },
		{ href: resolve('admin/jobs'), label: 'Jobs', dot: data.attention.jobs },
		{ href: resolve('admin/chats'), label: 'Chats', dot: 0 },
		{ href: resolve('admin/print'), label: 'Print', dot: 0 },
		{ href: resolve('admin/sentral'), label: 'School', dot: 0 },
		{ href: resolve('admin/agent'), label: 'Agent', dot: 0 },
		{ href: resolve('admin/logs'), label: 'Logs', dot: 0 },
		{ href: resolve('admin/data'), label: 'Data', dot: 0 }
	]);

	function isActive(href: string, current: string): boolean {
		if (href === resolve('admin')) return current === resolve('admin');
		return current.startsWith(href);
	}

	async function signOut() {
		await authClient.signOut();
		location.href = resolve('/login');
	}
</script>

<div class="flex min-h-screen flex-col bg-muted/40">
	<nav class="sticky top-0 z-10 border-b bg-background">
		<div class="flex items-center gap-1 overflow-x-auto px-4 sm:px-6">
			<a href={resolve('/')} class="mr-3 shrink-0 py-3 font-semibold" title="The family dashboard"
				>chota</a
			>
			{#each tabs as tab (tab.href)}
				{@const on = isActive(tab.href, page.url.pathname)}
				<a
					href={tab.href}
					aria-current={on ? 'page' : undefined}
					class={[
						'-mb-px flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-3 text-sm font-medium transition-colors',
						on
							? 'border-foreground text-foreground'
							: 'border-transparent text-muted-foreground hover:text-foreground'
					]}
				>
					{tab.label}
					{#if tab.dot}
						<span class="size-2 rounded-full bg-red-500" title="{tab.dot} need you"></span>
					{/if}
				</a>
			{/each}
			{#if data.user}
				<div class="ml-auto flex shrink-0 items-center gap-3 pl-4 text-xs text-muted-foreground">
					<span title={data.user.email}>{data.user.name}</span>
					<button type="button" class="hover:text-foreground" onclick={signOut}>Sign out</button>
				</div>
			{/if}
		</div>
	</nav>
	<main class="flex-1 space-y-4 px-4 py-5 sm:px-6">
		{@render children()}
	</main>
</div>
