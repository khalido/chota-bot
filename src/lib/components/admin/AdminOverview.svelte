<script lang="ts">
	import * as Card from '#lib/components/ui/card/index.ts';
	import StatusDot from './StatusDot.svelte';
	import { ago } from '#lib/time.ts';
	import type { AdminStatus, Tone } from '#lib/server/admin-status.ts';

	let { status, now }: { status: AdminStatus; now: Date } = $props();

	const banner: Record<Tone, string> = {
		ok: 'border-emerald-200 bg-emerald-50 dark:border-emerald-900 dark:bg-emerald-950/40',
		warn: 'border-amber-200 bg-amber-50 dark:border-amber-900 dark:bg-amber-950/40',
		bad: 'border-red-200 bg-red-50 dark:border-red-900 dark:bg-red-950/40',
		off: 'border-border bg-card'
	};

	const pct = (x: number | undefined) => (x === undefined ? '—' : `${Math.round(x * 100)}%`);
	function uptime(s: number): string {
		const d = Math.floor(s / 86_400);
		const h = Math.floor((s % 86_400) / 3_600);
		return d ? `${d}d ${h}h` : `${h}h ${Math.floor((s % 3_600) / 60)}m`;
	}
	const deployText = $derived(
		status.deploy.state === 'up-to-date'
			? 'up to date'
			: status.deploy.state === 'behind'
				? `${status.deploy.behind} behind`
				: status.deploy.state === 'ahead'
					? 'ahead of main'
					: 'not checked'
	);
	const messages = $derived(status.chat.today.reduce((n, p) => n + p.count, 0));
</script>

{#snippet heading(text: string)}
	<Card.Title class="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
		{text}
	</Card.Title>
{/snippet}

<div class="space-y-4">
	<div
		class={[
			'flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border px-5 py-3.5',
			banner[status.headline.tone]
		]}
	>
		<StatusDot tone={status.headline.tone} />
		<span class="text-lg font-semibold">{status.headline.text}</span>
		<span class="text-sm text-muted-foreground">
			{status.deploy.commit} · {deployText}
		</span>
	</div>

	<div class="grid gap-4 lg:grid-cols-5">
		<Card.Root class="lg:col-span-3">
			<Card.Header>{@render heading('Needs you')}</Card.Header>
			<Card.Content>
				{#if status.needsYou.length}
					<ul class="divide-y">
						{#each status.needsYou as item (item.title + (item.detail ?? ''))}
							<li class="flex gap-3 py-2.5 first:pt-0 last:pb-0">
								<span class="mt-1.5"><StatusDot tone={item.tone} /></span>
								<div class="min-w-0">
									<p class="font-medium">{item.title}</p>
									{#if item.detail || item.since}
										<p class="text-sm text-muted-foreground">
											{[item.detail, item.since ? ago(item.since, now) : '']
												.filter(Boolean)
												.join(' · ')}
										</p>
									{/if}
								</div>
							</li>
						{/each}
					</ul>
				{:else}
					<p class="text-sm text-muted-foreground">Nothing waiting.</p>
				{/if}
			</Card.Content>
		</Card.Root>

		<Card.Root class="lg:col-span-2">
			<Card.Header>{@render heading('Next up')}</Card.Header>
			<Card.Content>
				<dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
					{#each status.next as n (n.when + n.what)}
						<dt class="text-muted-foreground tabular-nums">{n.when}</dt>
						<dd>{n.what}</dd>
					{:else}
						<dd class="col-span-2 text-muted-foreground">Nothing scheduled.</dd>
					{/each}
				</dl>
			</Card.Content>
		</Card.Root>
	</div>

	<div class="grid gap-4 lg:grid-cols-5">
		<Card.Root class="lg:col-span-3">
			<Card.Header>{@render heading('Sources')}</Card.Header>
			<Card.Content>
				<ul class="divide-y text-sm">
					{#each status.sources as s (s.label)}
						<li class="flex items-center gap-3 py-2 first:pt-0 last:pb-0">
							<StatusDot tone={s.tone} />
							<span class="flex-1">{s.label}</span>
							<span class="text-right text-muted-foreground tabular-nums">
								{[s.lastOk ? ago(s.lastOk, now) : '', s.note].filter(Boolean).join(' · ')}
							</span>
						</li>
					{/each}
				</ul>
			</Card.Content>
		</Card.Root>

		<div class="space-y-4 lg:col-span-2">
			<Card.Root>
				<Card.Header>{@render heading('Chat')}</Card.Header>
				<Card.Content class="space-y-3 text-sm">
					<ul class="space-y-1.5">
						{#each status.channels as c (c.name)}
							<li class="flex items-center gap-3">
								<StatusDot tone={c.status.tone} />
								<span class="flex-1 capitalize">{c.name}</span>
								<span class="text-muted-foreground">
									{c.status.text}{c.status.since ? ` · ${ago(c.status.since, now)}` : ''}
								</span>
							</li>
						{:else}
							<li class="flex items-center gap-3 text-muted-foreground">
								<StatusDot tone="off" /> No chat channels running here
							</li>
						{/each}
					</ul>
					<dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 border-t pt-3">
						<dt class="text-muted-foreground">Today</dt>
						<dd>
							{messages} message{messages === 1 ? '' : 's'}{#if messages}
								<span class="text-muted-foreground">
									&nbsp;· {status.chat.today.map((p) => `${p.sender} ${p.count}`).join(', ')}</span
								>{/if}
						</dd>
						<dt class="text-muted-foreground">AI spend</dt>
						<dd class="tabular-nums">
							${status.chat.spent.toFixed(2)}
							<span class="text-muted-foreground">of ${status.chat.cap.toFixed(2)} a day</span>
						</dd>
						<dt class="text-muted-foreground">Reminders</dt>
						<dd>{status.chat.reminders} set</dd>
					</dl>
				</Card.Content>
			</Card.Root>

			<Card.Root>
				<Card.Header>{@render heading('The box')}</Card.Header>
				<Card.Content>
					<dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm tabular-nums">
						<dt class="text-muted-foreground">Up</dt>
						<dd>{uptime(status.box.uptimeS)}</dd>
						<dt class="text-muted-foreground">Memory</dt>
						<dd>{pct(status.box.memUsed)} used</dd>
						<dt class="text-muted-foreground">Load</dt>
						<dd>
							{status.box.load.toFixed(2)}
							<span class="text-muted-foreground">on {status.box.cpus} cores</span>
						</dd>
						<dt class="text-muted-foreground">Disk</dt>
						<dd>{pct(status.box.diskUsed)} used</dd>
					</dl>
				</Card.Content>
			</Card.Root>
		</div>
	</div>
</div>
