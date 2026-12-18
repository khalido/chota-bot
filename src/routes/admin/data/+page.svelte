<script lang="ts">
	import PageHeader from '#lib/components/admin/PageHeader.svelte';
	import { errorMessage } from '#lib/utils.ts';
	import * as Card from '#lib/components/ui/card/index.ts';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	let pinging = $state(false);
	let pingSummary = $state<string | null>(null);
	let pingJson = $state<string | null>(null);
	async function pingTickTick() {
		pinging = true;
		pingSummary = null;
		pingJson = null;
		try {
			const r = await (await fetch('/api/ticktick/ping')).json();
			pingSummary = r.ok
				? `✓ ${r.ms}ms · ${r.projects} projects`
				: `✗ ${r.ms}ms · ${r.error ?? 'failed'}`;
			pingJson = JSON.stringify(r, null, 2);
		} catch (e) {
			pingSummary = `✗ ${errorMessage(e)}`;
		} finally {
			pinging = false;
		}
	}

	// One-line summaries per section. Falls back to "(error)" or "(empty)"
	// when data isn't shaped right.
	function summarizeWeather(w: unknown): string {
		if (!w || typeof w !== 'object') return '(no data)';
		if ('error' in w) return `error: ${String(w.error)}`;
		const x = w as { tempC: number; condition: string; hourly: unknown[] };
		return `${Math.round(x.tempC)}C ${x.condition} · ${x.hourly?.length ?? 0} hourly`;
	}

	function summarizeTrips(t: unknown): string {
		if (Array.isArray(t)) {
			if (t.length === 0) return '(no trips configured)';
			return t
				.map(
					(r: { kids: string[]; trip: { label: string }; departures: unknown[] }) =>
						`${r.kids.join('+')} ${r.trip.label}: ${r.departures.length}`
				)
				.join(' · ');
		}
		if (t && typeof t === 'object' && 'error' in t) return `error: ${String(t.error)}`;
		return '(no data)';
	}

	function summarizeCalendar(c: unknown): string {
		if (Array.isArray(c)) {
			if (c.length === 0) return '(no events this week)';
			const next = c[0] as { summary: string; start: string };
			return `${c.length} events · next: ${next.summary}`;
		}
		if (c && typeof c === 'object' && 'error' in c) return `error: ${String(c.error)}`;
		return '(no data)';
	}

	function summarizeCalendarList(l: unknown): string {
		if (Array.isArray(l)) return `${l.length} calendars accessible`;
		if (l && typeof l === 'object' && 'error' in l) return `error: ${String(l.error)}`;
		return '(no data)';
	}

	function summarizeChores(c: unknown): string {
		if (Array.isArray(c)) {
			if (c.length === 0) return '(no chores today)';
			return c
				.map((x: { person: string; chores: string[] }) => `${x.person}=${x.chores.join('+')}`)
				.join(' · ');
		}
		return '(no data)';
	}

	function summarizeQuote(q: unknown): string {
		if (!q || typeof q !== 'object') return '(no quote)';
		const x = q as { author?: string; title?: string };
		return `${x.author ?? '?'} — ${x.title ?? '?'}`;
	}

	function summarizeConfig(c: unknown): string {
		if (!c || typeof c !== 'object') return '(no config)';
		const x = c as { kids?: unknown[]; calendar?: { id?: string } };
		return `${x.kids?.length ?? 0} kids · cal id ${x.calendar?.id ? 'set' : 'NOT SET'}`;
	}

	function summarizeTickTickAll(p: unknown): string {
		if (Array.isArray(p)) {
			return `${p.length} total · ${p.map((x: { name: string }) => x.name).join(', ')}`;
		}
		if (p && typeof p === 'object' && 'error' in p) return `error: ${String(p.error)}`;
		return '(no data)';
	}

	function summarizeTickTickFamily(l: unknown): string {
		if (Array.isArray(l)) {
			if (l.length === 0) return '(no lists configured — set ticktick.lists in chota.config.ts)';
			return l
				.map((x: { internal: string; external: string; project: unknown; tasks: unknown[] }) =>
					x.project ? `${x.internal}(${x.tasks.length})` : `${x.internal}=NOT FOUND`
				)
				.join(' · ');
		}
		if (l && typeof l === 'object' && 'error' in l) return `error: ${String(l.error)}`;
		return '(no data)';
	}

	const sections: { title: string; summary: string; data: unknown }[] = $derived([
		{
			title: 'Weather',
			summary: summarizeWeather(data.weather),
			data: data.weather
		},

		{
			title: 'Bus trips',
			summary: summarizeTrips(data.trips),
			data: data.trips
		},

		{
			title: "Today's chores",
			summary: summarizeChores(data.chores),
			data: data.chores
		},

		{
			title: 'Calendar (week)',
			summary: summarizeCalendar(data.calendar),
			data: data.calendar
		},

		{
			title: 'Calendar list (paste id into chota.config.ts)',
			summary: summarizeCalendarList(data.calendarList),
			data: data.calendarList
		},
		{
			title: 'TickTick — family lists',
			summary: summarizeTickTickFamily(data.ticktickLists),
			data: data.ticktickLists
		},
		{
			title: 'TickTick — all projects (raw, for picking groupId)',
			summary: summarizeTickTickAll(data.ticktickAll),
			data: data.ticktickAll
		},
		{ title: 'Current quote', summary: summarizeQuote(data.quote), data: data.quote },
		{ title: 'Config (chota.config.ts)', summary: summarizeConfig(data.config), data: data.config }
	]);
</script>

<PageHeader title="Data" meta="What each tool returns right now" />

<Card.Root>
	<Card.Header>
		<Card.Title
			class="text-xs font-semibold tracking-wider text-slate-500 uppercase dark:text-neutral-500"
		>
			TickTick health
		</Card.Title>
	</Card.Header>
	<Card.Content>
		<div class="flex items-center gap-3">
			<button
				type="button"
				onclick={pingTickTick}
				disabled={pinging}
				class="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-700 disabled:opacity-50 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-300"
			>
				{pinging ? 'Pinging…' : 'Ping MCP (list_projects)'}
			</button>
			{#if pingSummary}
				<span class="font-mono text-xs text-slate-600 dark:text-neutral-400">{pingSummary}</span>
			{/if}
		</div>
		{#if pingJson}
			<details class="mt-3">
				<summary
					class="cursor-pointer text-xs text-slate-500 hover:text-slate-700 dark:text-neutral-500 dark:hover:text-neutral-300"
				>
					raw JSON ▸
				</summary>
				<pre
					class="mt-2 overflow-auto rounded bg-slate-50 p-3 font-mono text-xs text-slate-800 dark:bg-neutral-950 dark:text-neutral-200">{pingJson}</pre>
			</details>
		{/if}
	</Card.Content>
</Card.Root>

<!-- Each tool section: header label + one-line summary + raw JSON.
     shadcn Card replaces the hand-rolled ring-1/bg-white pattern, so
     these match /admin/sentral and /admin/logs visually. Raw-JSON
     details stays as native <details>/<summary> — Accordion is over-
     kill for a single per-card collapsible. -->
{#each sections as s (s.title)}
	<Card.Root>
		<Card.Header>
			<Card.Title
				class="text-xs font-semibold tracking-wider text-slate-500 uppercase dark:text-neutral-500"
			>
				{s.title}
			</Card.Title>
			<Card.Description class="font-mono text-sm text-slate-700 dark:text-neutral-300">
				{s.summary}
			</Card.Description>
		</Card.Header>
		<Card.Content>
			<details class="group">
				<summary
					class="cursor-pointer text-xs text-slate-500 hover:text-slate-700 dark:text-neutral-500 dark:hover:text-neutral-300"
				>
					raw JSON ▸
				</summary>
				<pre
					class="mt-2 overflow-auto rounded bg-slate-50 p-3 font-mono text-xs text-slate-800 dark:bg-neutral-950 dark:text-neutral-200">{JSON.stringify(
						s.data,
						null,
						2
					)}</pre>
			</details>
		</Card.Content>
	</Card.Root>
{/each}
