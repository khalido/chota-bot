<script lang="ts">
	import PageHeader from '#lib/components/admin/PageHeader.svelte';
	import StatusDot from '#lib/components/admin/StatusDot.svelte';
	import * as Card from '#lib/components/ui/card/index.ts';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { errorMessage } from '#lib/utils.ts';
	import { ago } from '#lib/time.ts';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	let busy = $state<string | null>(null);
	let result = $state<{ ok: boolean; text: string } | null>(null);
	let tomorrow = $state(false);

	const day = $derived(tomorrow ? '?day=tomorrow' : '');

	/** POST /api/print/<who>; `{ mode: 'image' }` prints the image, as the morning job does. */
	async function print(who: string, label: string, options: Record<string, string>) {
		busy = who;
		result = null;
		const q = new URLSearchParams({ ...options, ...(tomorrow ? { day: 'tomorrow' } : {}) });
		try {
			const res = await fetch(`/api/print/${who}?${q}`, { method: 'POST' });
			const b = await res.json();
			result = b.ok
				? { ok: true, text: `Printed ${label} (${b.mode}, ${b.bytes} bytes)` }
				: { ok: false, text: `${label}: ${b.error ?? 'failed'}` };
		} catch (e) {
			result = { ok: false, text: `${label}: ${errorMessage(e)}` };
		} finally {
			busy = null;
		}
	}
</script>

<PageHeader title="Print">
	{#snippet meta()}
		<span class="inline-flex items-center gap-1.5">
			<StatusDot tone={data.printerOk ? 'ok' : 'bad'} />
			{data.printer}
		</span>
		{#if data.lastPrint}· last printed {ago(data.lastPrint.at, data.now)}{/if}
		{#if data.next}· next {data.next}{/if}
	{/snippet}
	{#snippet actions()}
		<Button
			variant={tomorrow ? 'default' : 'outline'}
			size="sm"
			onclick={() => (tomorrow = !tomorrow)}
		>
			{tomorrow ? "Showing tomorrow's" : 'Show tomorrow'}
		</Button>
		<Button
			variant="outline"
			size="sm"
			disabled={busy !== null}
			onclick={() => print('test', 'test sheet', {})}
		>
			Print test sheet
		</Button>
	{/snippet}
</PageHeader>

{#if result}
	<p class={['text-sm', result.ok ? 'text-muted-foreground' : 'text-red-600 dark:text-red-400']}>
		{result.text}
	</p>
{/if}

<div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
	{#each data.sheets as s (s.who)}
		<Card.Root class="gap-3 py-4">
			<Card.Header class="flex items-start gap-2 px-4">
				<div class="flex-1">
					<Card.Title>{s.label}</Card.Title>
					<Card.Description>{s.kind}</Card.Description>
				</div>
				<DropdownMenu.Root>
					<DropdownMenu.Trigger>
						{#snippet child({ props })}
							<Button {...props} variant="outline" size="sm" aria-label="More print options"
								>⋯</Button
							>
						{/snippet}
					</DropdownMenu.Trigger>
					<DropdownMenu.Content align="end">
						<DropdownMenu.Item onclick={() => print(s.who, s.label, { font: 'b' })}
							>Print as text, font B</DropdownMenu.Item
						>
						<DropdownMenu.Item onclick={() => print(s.who, s.label, {})}
							>Print as text, font A</DropdownMenu.Item
						>
						<DropdownMenu.Item onclick={() => print(s.who, s.label, { mix: '1' })}
							>Print as text, mixed</DropdownMenu.Item
						>
						<DropdownMenu.Separator />
						<DropdownMenu.Item>
							{#snippet child({ props })}
								<a {...props} href="/api/print/{s.who}{day}" target="_blank" rel="noopener"
									>Open as text</a
								>
							{/snippet}
						</DropdownMenu.Item>
						<DropdownMenu.Item>
							{#snippet child({ props })}
								<a {...props} href="/print/{s.who}{day}" target="_blank" rel="noopener"
									>Open the sheet</a
								>
							{/snippet}
						</DropdownMenu.Item>
					</DropdownMenu.Content>
				</DropdownMenu.Root>
				<Button
					size="sm"
					disabled={busy !== null}
					onclick={() => print(s.who, s.label, { mode: 'image' })}
				>
					{busy === s.who ? 'Printing…' : 'Print'}
				</Button>
			</Card.Header>
			<Card.Content class="px-4">
				<!-- The sheet page itself (what the printer's image is taken from), at half size. -->
				<div class="h-[34rem] overflow-hidden rounded-md border bg-white">
					<iframe
						title="{s.label} sheet"
						src="/print/{s.who}{day}"
						loading="lazy"
						class="h-[68rem] w-[576px] origin-top-left scale-50 border-0"
					></iframe>
				</div>
			</Card.Content>
		</Card.Root>
	{/each}
</div>
