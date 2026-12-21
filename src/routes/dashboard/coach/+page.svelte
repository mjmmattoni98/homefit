<script lang="ts">
	import { resolve } from '$app/paths';
	import { dayFromNumber, dayNumber, weekStart } from '#lib/days.js';
	import { formatDate, formatNumber } from '#lib/format.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import { buttonVariants } from '#lib/components/ui/button/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import AiInsightCard from '#lib/components/ai/AiInsightCard.svelte';
	import { getGoalDay } from '#lib/remote/goals.remote.js';
	import { getAiStatus, listWeeklySummaries } from '#lib/remote/ai.remote.js';
	import * as m from '#lib/paraglide/messages.js';
	import SparklesIcon from '@lucide/svelte/icons/sparkles';
	import MessageCircleIcon from '@lucide/svelte/icons/message-circle';

	const goalDayQuery = getGoalDay(null);
	const statusQuery = getAiStatus();
	const summariesQuery = $derived(
		statusQuery.current?.configured && statusQuery.current.enabled ? listWeeklySummaries() : null
	);

	const today = $derived(goalDayQuery.current?.today ?? '');
	const currentMonday = $derived(today ? weekStart(today) : '');
	const previousMonday = $derived(currentMonday ? dayFromNumber(dayNumber(currentMonday) - 7) : '');
	const summaries = $derived(summariesQuery?.current ?? []);
	const targetMonday = $derived(
		previousMonday && !summaries.some((summary) => summary.subject === previousMonday)
			? previousMonday
			: currentMonday
	);
</script>

<svelte:head>
	<title>{m.ai_coach_title()}: {m.app_name()}</title>
</svelte:head>

<div class="flex flex-col gap-3 pt-7 sm:flex-row sm:items-end sm:justify-between">
	<div>
		<h1 class="flex items-center gap-3 text-4xl">
			<SparklesIcon data-icon="inline-start" />
			{m.ai_coach_title()}
		</h1>
		<p class="mt-2 max-w-[65ch] text-sm text-ink-3">{m.ai_coach_description()}</p>
	</div>
	{#if statusQuery.current?.configured && statusQuery.current.enabled}
		<span class="text-sm text-ink-3">
			{m.ai_account_requests({ count: formatNumber(statusQuery.current.remaining) })}
		</span>
	{/if}
</div>

{#if targetMonday}
	<div class="mt-10">
		<AiInsightCard
			kind="weekly"
			subject={targetMonday}
			title={m.ai_weekly_title()}
			description={m.ai_weekly_description()}
			action={m.ai_weekly_write()}
		/>
	</div>
{:else}
	<Skeleton class="mt-10 h-56 w-full" />
{/if}

<div class="mt-10 grid items-start gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(18rem,5fr)]">
	<section aria-labelledby="weekly-history-title" class="flex flex-col gap-4">
		<h2 id="weekly-history-title" class="text-2xl">{m.ai_weekly_history()}</h2>
		{#each summaries.filter((summary) => summary.subject !== targetMonday) as summary (summary.subject)}
			<details class="rounded-lg border border-rule bg-card">
				<summary class="cursor-pointer px-5 py-4">
					<span class="font-medium">
						{formatDate(Date.parse(`${summary.subject}T12:00:00Z`), {
							day: 'numeric',
							month: 'long',
							year: 'numeric'
						})}
					</span>
					{#if 'headline' in summary.content}
						<span class="mt-1 block truncate text-sm text-ink-3">
							{summary.content.headline}
						</span>
					{/if}
				</summary>
				{#if 'headline' in summary.content}
					<div class="flex flex-col gap-3 border-t border-rule px-5 py-4">
						<h3 class="text-xl">{summary.content.headline}</h3>
						<ul class="flex list-disc flex-col gap-2 pl-5 text-sm text-ink-2">
							{#each summary.content.points as point, index (index)}
								<li>{point.text}</li>
							{/each}
						</ul>
						<ul
							class="flex list-disc flex-col gap-2 border-t border-rule pt-3 pl-5 text-sm text-ink-3"
						>
							{#each summary.content.suggestions as suggestion, index (index)}
								<li>{suggestion}</li>
							{/each}
						</ul>
					</div>
				{/if}
			</details>
		{:else}
			<p class="text-sm text-ink-3">{m.ai_weekly_empty()}</p>
		{/each}
	</section>

	<Card.Root>
		<Card.Header>
			<Card.Title class="flex items-center gap-2">
				<MessageCircleIcon data-icon="inline-start" />
				{m.ai_coach_chat()}
			</Card.Title>
			<Card.Description>{m.ai_coach_chat_description()}</Card.Description>
		</Card.Header>
		<Card.Content>
			<a href={resolve('/dashboard/coach/chat')} class={buttonVariants()}>
				{m.ai_coach_open_chat()}
			</a>
		</Card.Content>
	</Card.Root>
</div>
