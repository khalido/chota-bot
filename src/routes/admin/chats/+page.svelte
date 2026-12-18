<script lang="ts">
	import PageHeader from '#lib/components/admin/PageHeader.svelte';
	import * as Card from '#lib/components/ui/card/index.ts';
	import { Badge } from '#lib/components/ui/badge/index.ts';
	import { ago, SYDNEY_TZ } from '#lib/time.ts';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const current = $derived(data.chats.find((c) => c.id === data.selected));
	const channelName = { whatsapp: 'WhatsApp', telegram: 'Telegram' } as const;
	const time = (d: Date) =>
		d.toLocaleString('en-AU', {
			timeZone: SYDNEY_TZ,
			weekday: 'short',
			hour: 'numeric',
			minute: '2-digit'
		});
	const usd = (n: number) => `$${n < 0.01 && n > 0 ? n.toFixed(4) : n.toFixed(2)}`;
</script>

<PageHeader
	title="Chats"
	meta="{data.chats.length} conversations · {usd(data.spentToday)} spent today"
/>

{#if data.chats.length === 0}
	<p class="text-sm text-muted-foreground">No conversations yet.</p>
{:else}
	<div class="grid gap-4 lg:grid-cols-[20rem_1fr]">
		<Card.Root class="h-fit gap-0 py-2">
			<ul>
				{#each data.chats as c (c.id)}
					<li>
						<a
							href="?c={c.id}"
							data-sveltekit-noscroll
							aria-current={c.id === data.selected ? 'true' : undefined}
							class={[
								'flex items-center gap-2 px-4 py-2.5 text-sm hover:bg-muted/60',
								c.id === data.selected && 'bg-muted'
							]}
						>
							<span class="font-medium">{c.label}</span>
							{#if c.channel}<Badge variant="secondary">{channelName[c.channel]}</Badge>{/if}
							{#if c.closed}<span class="text-xs text-muted-foreground">earlier</span>{/if}
							<span class="ml-auto shrink-0 text-xs text-muted-foreground"
								>{ago(c.lastAt, data.now)}</span
							>
						</a>
					</li>
				{/each}
			</ul>
		</Card.Root>

		<Card.Root class="gap-3">
			{#if current}
				<Card.Header>
					<Card.Title>{current.label}</Card.Title>
					<Card.Description>
						{[
							`${current.messages} messages`,
							usd(current.costUsd),
							current.kind === 'group' ? current.people.join(', ') : ''
						]
							.filter(Boolean)
							.join(' · ')}
					</Card.Description>
				</Card.Header>
			{/if}
			<Card.Content class="space-y-3">
				{#each data.lines as l (l.id)}
					{#if l.role === 'user'}
						<div class="max-w-[80%]">
							<div class="mb-0.5 text-xs text-muted-foreground">
								{l.sender ?? 'Someone'} · {time(l.at)}
							</div>
							<p class="rounded-xl bg-muted px-3 py-2 text-sm whitespace-pre-wrap">{l.content}</p>
						</div>
					{:else}
						<div class="ml-auto max-w-[80%]">
							{#if l.tools.length}
								<div class="mb-1 flex flex-wrap justify-end gap-1">
									{#each l.tools as t, i (t.name + i)}
										<Badge variant={t.ok ? 'outline' : 'destructive'}>{t.name}</Badge>
									{/each}
								</div>
							{/if}
							{#if l.content}
								<p
									class="rounded-xl bg-emerald-50 px-3 py-2 text-sm whitespace-pre-wrap dark:bg-emerald-950/50"
								>
									{l.content}
								</p>
							{/if}
							{#if l.error}
								<p class="text-sm text-red-600 dark:text-red-400">{l.error}</p>
							{/if}
							<div class="mt-0.5 text-right text-xs text-muted-foreground">
								{[time(l.at), l.costUsd === null ? '' : usd(l.costUsd), l.model ?? '']
									.filter(Boolean)
									.join(' · ')}
							</div>
						</div>
					{/if}
				{/each}
			</Card.Content>
		</Card.Root>
	</div>
{/if}
