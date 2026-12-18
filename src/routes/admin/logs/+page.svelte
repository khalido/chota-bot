<script lang="ts">
	import PageHeader from '#lib/components/admin/PageHeader.svelte';
	import {
		Empty,
		EmptyHeader,
		EmptyTitle,
		EmptyDescription
	} from '#lib/components/ui/empty/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import * as ButtonGroup from '#lib/components/ui/button-group/index.ts';
	import * as Card from '#lib/components/ui/card/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';
	import { SYDNEY_TZ } from '#lib/time.ts';
	import type { PageData } from './$types';
	import type { LogEntry } from '../../api/admin/logs/+server';

	let { data }: { data: PageData } = $props();

	// Reactive entries — initial set from the server load, replaced by the
	// poll. `data.entries` only seeds on first paint;
	// subsequent updates land via fetch + assignment in poll().
	// svelte-ignore state_referenced_locally
	let entries = $state<LogEntry[]>(data.entries);
	let lastPoll = $state(new Date());
	let polling = $state(false);
	let level = $state<'ALL' | 'INFO' | 'WARN' | 'ERROR'>('ALL');

	let scope = $state('');
	let search = $state('');
	/** The row opened by a click, by its time and source (positions move on each refresh). */
	let opened = $state<string | null>(null);
	const rowKey = (e: LogEntry) => `${e.timestamp}|${e.logger}|${e.message.slice(0, 40)}`;

	/** Each part of the app that logged in this tail, for the filter. */
	const scopes = $derived([...new Set(entries.map((e) => e.logger))].sort());
	/** Newest first; level, part of the app and text filters. */
	const filtered = $derived(
		entries
			.filter(
				(e) =>
					(level === 'ALL' || e.level === level) &&
					(!scope || e.logger === scope) &&
					(!search ||
						`${e.message} ${JSON.stringify(e.properties ?? {})}`
							.toLowerCase()
							.includes(search.toLowerCase()))
			)
			.toReversed()
	);
	const showDetails = (e: LogEntry) =>
		opened === rowKey(e) || ((e.level === 'ERROR' || e.level === 'WARN') && !!e.properties);

	async function poll() {
		if (polling) return;
		polling = true;
		try {
			const r = await fetch('/api/admin/logs?lines=200');
			if (r.ok) {
				const body = await r.json();
				entries = body.entries;
				lastPoll = new Date();
			}
		} finally {
			polling = false;
		}
	}

	// Auto-refresh every 30s, only while this browser tab is in front.
	let visible = $state(true);
	$effect(() => {
		if (!visible) return;
		const id = setInterval(poll, 30_000);
		return () => clearInterval(id);
	});

	function levelClass(l: string): string {
		switch (l) {
			case 'ERROR':
				return 'text-red-600 dark:text-red-400';
			case 'WARN':
				return 'text-amber-600 dark:text-amber-400';
			case 'DEBUG':
				return 'text-slate-400 dark:text-neutral-600';
			default:
				return 'text-slate-500 dark:text-neutral-500';
		}
	}

	function justTime(iso: string): string {
		if (!iso) return '';
		const d = new Date(iso);
		if (isNaN(d.getTime())) return '';
		return d.toLocaleTimeString('en-AU', {
			timeZone: SYDNEY_TZ,
			hour: '2-digit',
			minute: '2-digit',
			second: '2-digit',
			hour12: false
		});
	}
</script>

<svelte:document onvisibilitychange={() => (visible = !document.hidden)} />

<PageHeader title="Logs">
	{#snippet meta()}{filtered.length} of the last {entries.length} lines · refreshes every 30 s{/snippet}
	{#snippet actions()}<span class="text-xs text-muted-foreground"
			>checked {justTime(lastPoll.toISOString())}{polling ? ' · checking…' : ''}</span
		>{/snippet}
</PageHeader>

<div class="flex flex-wrap items-center gap-2">
	<ButtonGroup.Root>
		{#each ['ALL', 'INFO', 'WARN', 'ERROR'] as const as l (l)}
			<Button variant={level === l ? 'default' : 'outline'} size="sm" onclick={() => (level = l)}>
				{l === 'ALL' ? 'All' : l === 'INFO' ? 'Info' : l === 'WARN' ? 'Warnings' : 'Errors'}
			</Button>
		{/each}
	</ButtonGroup.Root>
	<select
		bind:value={scope}
		aria-label="Part of the app"
		class="h-8 rounded-md border bg-background px-2 text-sm"
	>
		<option value="">All parts</option>
		{#each scopes as s (s)}<option value={s}>{s.replace(/^chota\./, '')}</option>{/each}
	</select>
	<Input bind:value={search} placeholder="Search" class="h-8 w-56" />
	<Button variant="ghost" size="sm" onclick={poll} disabled={polling}>Refresh now</Button>
</div>

{#if filtered.length === 0}
	<Empty>
		<EmptyHeader>
			<EmptyTitle>No matching log lines</EmptyTitle>
			<EmptyDescription>
				{#if entries.length === 0}
					The log file is empty or unreadable. Check <code>data/logs/chota.log</code> exists and has content.
				{:else}
					Nothing in the last {entries.length} lines matches these filters.
				{/if}
			</EmptyDescription>
		</EmptyHeader>
	</Empty>
{:else}
	<Card.Root class="overflow-x-auto py-0 text-xs">
		<table class="w-full font-mono">
			<tbody>
				{#each filtered as e, i (rowKey(e) + i)}
					<tr
						class="cursor-pointer border-b last:border-b-0 hover:bg-muted/50"
						onclick={() => (opened = opened === rowKey(e) ? null : rowKey(e))}
					>
						<td class="w-20 px-3 py-1 align-top text-muted-foreground">{justTime(e.timestamp)}</td>
						<td class={['w-14 px-1 py-1 align-top', levelClass(e.level)]}>{e.level}</td>
						<td class="w-32 truncate px-2 py-1 align-top text-muted-foreground"
							>{e.logger.replace(/^chota\./, '')}</td
						>
						<td class="px-2 py-1">
							{e.message}
							{#if showDetails(e) && e.properties}
								<pre class="mt-1 whitespace-pre-wrap text-muted-foreground">{JSON.stringify(
										e.properties,
										null,
										2
									)}</pre>
							{/if}
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</Card.Root>
{/if}
