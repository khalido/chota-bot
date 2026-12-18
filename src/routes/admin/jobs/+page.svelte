<script lang="ts">
	import PageHeader from '#lib/components/admin/PageHeader.svelte';
	import StatusDot from '#lib/components/admin/StatusDot.svelte';
	import * as Card from '#lib/components/ui/card/index.ts';
	import * as Table from '#lib/components/ui/table/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { enhance } from '$app/forms';
	import { ago, SYDNEY_TZ } from '#lib/time.ts';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let open = $state<string | null>(null);
	let running = $state<string | null>(null);

	const failing = $derived(data.jobs.filter((j) => j.tone === 'bad' || j.tone === 'warn').length);

	const fmt = (d: Date) =>
		d.toLocaleString('en-AU', {
			timeZone: SYDNEY_TZ,
			weekday: 'short',
			hour: '2-digit',
			minute: '2-digit',
			hour12: false
		});
	const dur = (ms: number) => (ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`);
	const runTone = { ok: 'ok', error: 'bad', skipped: 'off' } as const;
</script>

<PageHeader
	title="Jobs"
	meta="{data.jobs.length} jobs · {failing ? `${failing} failing` : 'none failing'}"
>
	{#snippet actions()}
		<form method="POST" action="?/testAlert" use:enhance>
			<Button variant="outline" size="sm" type="submit">
				{form && 'sent' in form
					? form.sent
						? 'Test alert sent'
						: 'Not sent, see Logs'
					: 'Send test alert'}
			</Button>
		</form>
	{/snippet}
</PageHeader>

{#if data.openAlerts.length}
	<Card.Root class="border-red-200 dark:border-red-900">
		<Card.Content class="space-y-1.5 text-sm">
			{#each data.openAlerts as a (a.key)}
				<p class="flex gap-2">
					<span class="mt-1.5"><StatusDot tone="bad" /></span>
					<span class="flex-1">{a.text}</span>
					<span class="shrink-0 text-muted-foreground">{ago(a.openedAt, data.now)}</span>
				</p>
			{/each}
		</Card.Content>
	</Card.Root>
{/if}

<Card.Root class="py-0">
	<Table.Root>
		<Table.Header>
			<Table.Row>
				<Table.Head class="w-8"></Table.Head>
				<Table.Head>Job</Table.Head>
				<Table.Head>When</Table.Head>
				<Table.Head>Last run</Table.Head>
				<Table.Head>Last 12</Table.Head>
				<Table.Head>Next</Table.Head>
				<Table.Head class="w-24"></Table.Head>
			</Table.Row>
		</Table.Header>
		<Table.Body>
			{#each data.jobs as j (j.name)}
				<Table.Row
					class="cursor-pointer"
					aria-expanded={open === j.name}
					onclick={() => (open = open === j.name ? null : j.name)}
				>
					<Table.Cell><StatusDot tone={j.tone} /></Table.Cell>
					<Table.Cell class="whitespace-normal">
						<span class="font-medium">{j.name}</span>
						{#if j.running}<span class="ml-1 text-xs text-amber-600">running</span>{/if}
						{#if j.note && j.tone !== 'ok'}
							<div class="max-w-md truncate text-xs text-muted-foreground" title={j.note}>
								{j.note}
							</div>
						{/if}
					</Table.Cell>
					<Table.Cell class="text-muted-foreground" title={j.pattern}>{j.schedule}</Table.Cell>
					<Table.Cell class="text-muted-foreground">
						{#if j.last}{ago(j.last.at, data.now)}{j.last.status === 'ok'
								? ''
								: ` · ${j.last.status}`}{:else}—{/if}
					</Table.Cell>
					<Table.Cell>
						<span class="flex gap-0.5" aria-label="Last 12 runs, oldest first">
							{#each j.runs.slice(0, 12).toReversed() as r (r.at.getTime())}
								<StatusDot tone={runTone[r.status]} bar />
							{/each}
						</span>
					</Table.Cell>
					<Table.Cell class="text-muted-foreground tabular-nums">{j.next ?? '—'}</Table.Cell>
					<Table.Cell class="text-right">
						{#if j.runnable}
							<form
								method="POST"
								action="?/run"
								use:enhance={() => {
									running = j.name;
									return async ({ update }) => {
										await update();
										running = null;
									};
								}}
							>
								<input type="hidden" name="name" value={j.name} />
								<Button
									variant="outline"
									size="sm"
									type="submit"
									disabled={running !== null || j.running}
									onclick={(e: MouseEvent) => e.stopPropagation()}
								>
									{running === j.name ? 'Running…' : 'Run now'}
								</Button>
							</form>
						{/if}
					</Table.Cell>
				</Table.Row>
				{#if open === j.name}
					<Table.Row class="hover:bg-transparent">
						<Table.Cell></Table.Cell>
						<Table.Cell colspan={6} class="pb-4">
							{#if j.runs.length}
								<table class="w-full text-xs">
									<tbody class="font-mono">
										{#each j.runs as r (r.at.getTime())}
											<tr>
												<td class="w-28 py-0.5 text-muted-foreground">{fmt(r.at)}</td>
												<td class="w-16 py-0.5"
													><StatusDot tone={runTone[r.status]} /> {r.status}</td
												>
												<td class="w-16 py-0.5 text-muted-foreground">{dur(r.durationMs)}</td>
												<td class="py-0.5 whitespace-normal">{r.error ?? r.summary ?? ''}</td>
											</tr>
										{/each}
									</tbody>
								</table>
							{:else}
								<p class="text-xs text-muted-foreground">No runs stored yet.</p>
							{/if}
						</Table.Cell>
					</Table.Row>
				{/if}
			{/each}
		</Table.Body>
	</Table.Root>
</Card.Root>

{#if form && 'ran' in form}
	<p class="text-sm text-muted-foreground">
		{form.ran}: {form.error ? form.error : (form.status ?? 'done')}
	</p>
{/if}

{#if data.recentAlerts.length}
	<details class="text-sm">
		<summary class="cursor-pointer text-muted-foreground">Earlier alerts</summary>
		<ul class="mt-2 space-y-1">
			{#each data.recentAlerts as a (a.key)}
				<li class="flex gap-3 text-muted-foreground">
					<span class="flex-1 text-foreground">{a.text}</span>
					<span class="shrink-0">{ago(a.openedAt, data.now)}</span>
				</li>
			{/each}
		</ul>
	</details>
{/if}
