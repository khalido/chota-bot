<script lang="ts">
	import PageHeader from '#lib/components/admin/PageHeader.svelte';
	import { ago } from '#lib/time.ts';
	import { errorMessage } from '#lib/utils.ts';
	import { refreshAll } from '$app/navigation';
	import * as Card from '#lib/components/ui/card/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import {
		Empty,
		EmptyHeader,
		EmptyTitle,
		EmptyDescription
	} from '#lib/components/ui/empty/index.ts';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	let refreshing = $state<string | null>(null);
	let result = $state<Record<string, string>>({});

	async function refresh(who: string) {
		refreshing = who;
		result[who] = 'refreshing…';
		try {
			const r = await fetch(`/api/admin/sentral/refresh/${encodeURIComponent(who)}`, {
				method: 'POST'
			});
			const body = await r.json();
			result[who] = body.ok ? `Refreshed: ${body.events} events` : `✗ ${body.error ?? 'failed'}`;
			if (body.ok) await refreshAll(); // refresh the file-state display
		} catch (e) {
			result[who] = `✗ ${errorMessage(e)}`;
		} finally {
			refreshing = null;
		}
	}
</script>

<PageHeader title="School">
	{#snippet meta()}
		{[
			'Timetables and notices from Sentral',
			data.lastRun
				? `last refreshed ${ago(data.lastRun.at, data.now)}${data.lastRun.status === 'ok' ? '' : `, ${data.lastRun.status}`}`
				: ''
		]
			.filter(Boolean)
			.join(' · ')}
	{/snippet}
</PageHeader>

{#if data.kids.length === 0}
	<Empty>
		<EmptyHeader>
			<EmptyTitle>No Sentral kids configured</EmptyTitle>
			<EmptyDescription>
				Set <code>SENTRAL_BASE_URL</code> and each kid's <code>SENTRAL_&lt;NAME&gt;_*</code> values
				in <code>.env</code>, then restart chota.
			</EmptyDescription>
		</EmptyHeader>
	</Empty>
{:else}
	<div class="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
		{#each data.kids as kid (kid.who)}
			<Card.Root>
				<Card.Header class="flex items-start gap-2">
					<div class="flex-1">
						<Card.Title class="capitalize">{kid.who}</Card.Title>
						<Card.Description>
							{#if kid.ics.exists}
								Timetable {ago(kid.ics.mtime, data.now)} · login {kid.cookie.exists
									? ago(kid.cookie.mtime, data.now)
									: 'none, logs in on next refresh'}
							{:else}
								<span class="text-red-600 dark:text-red-400">No timetable saved yet</span>
							{/if}
						</Card.Description>
					</div>
					<Button
						variant="outline"
						size="sm"
						disabled={refreshing !== null}
						onclick={() => refresh(kid.who)}
						title="Fetches the timetable now; logs in again if the saved login has expired (5–30 s)"
					>
						{refreshing === kid.who ? 'Refreshing…' : 'Refresh now'}
					</Button>
				</Card.Header>
				<Card.Content class="space-y-4 text-sm">
					{#if result[kid.who]}
						<p class="text-xs text-muted-foreground">{result[kid.who]}</p>
					{/if}
					<section>
						<h3 class="mb-1.5 text-xs font-semibold tracking-wider text-muted-foreground uppercase">
							Today
						</h3>
						{#if kid.periods.length}
							<dl class="grid grid-cols-[auto_1fr_auto] gap-x-3 gap-y-1">
								{#each kid.periods as p (p.time + p.subject)}
									<dt class="text-muted-foreground tabular-nums">{p.time}</dt>
									<dd>{p.subject}</dd>
									<dd class="text-muted-foreground">{p.room ?? ''}</dd>
								{/each}
							</dl>
						{:else}
							<p class="text-muted-foreground">No classes today.</p>
						{/if}
					</section>
					<section>
						<h3 class="mb-1.5 text-xs font-semibold tracking-wider text-muted-foreground uppercase">
							On today's sheet
						</h3>
						{#if data.newsError}
							<p class="text-red-600 dark:text-red-400">
								Couldn't read school news: {data.newsError}
							</p>
						{:else if kid.news.length}
							<ul class="space-y-1">
								{#each kid.news as n (n.title + n.when)}
									<li>
										{n.title}{#if n.when}<span class="text-muted-foreground"> · {n.when}</span>{/if}
									</li>
								{/each}
							</ul>
						{:else}
							<p class="text-muted-foreground">No school news.</p>
						{/if}
					</section>
				</Card.Content>
			</Card.Root>
		{/each}
	</div>
{/if}
