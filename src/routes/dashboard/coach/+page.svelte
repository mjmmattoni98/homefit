<script lang="ts">
	import { resolve } from '$app/paths';
	import { dayFromNumber, dayNumber, weekStart } from '#lib/days.js';
	import { formatDate, formatNumber } from '#lib/format.js';
	import { buttonVariants } from '#lib/components/ui/button/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import AiInsightCard from '#lib/components/ai/AiInsightCard.svelte';
	import { getGoalDay } from '#lib/remote/goals.remote.js';
	import { getAiStatus, listWeeklySummaries } from '#lib/remote/ai.remote.js';
	import * as m from '#lib/paraglide/messages.js';

	const goalDayQuery = getGoalDay(null);
	const statusQuery = getAiStatus();
	const summariesQuery = $derived(
		statusQuery.current?.configured && statusQuery.current.enabled ? listWeeklySummaries() : null
	);

	const today = $derived(goalDayQuery.current?.today ?? '');
	const currentMonday = $derived(today ? weekStart(today) : '');
	const previousMonday = $derived(currentMonday ? dayFromNumber(dayNumber(currentMonday) - 7) : '');
	const summaries = $derived(summariesQuery?.current ?? []);
	// Last week's summary stays on top once it is written; the week in progress is offered below it.
	const lastWeekWritten = $derived(summaries.some((summary) => summary.subject === previousMonday));
	const showCurrentWeek = $derived(
		lastWeekWritten || summaries.some((summary) => summary.subject === currentMonday)
	);
	const earlier = $derived(summaries.filter((summary) => summary.subject < previousMonday));
</script>

<svelte:head>
	<title>{m.ai_coach_title()}: {m.app_name()}</title>
</svelte:head>

<div
	class="flex flex-col gap-3 border-b border-rule pt-7 pb-3 sm:flex-row sm:items-end sm:justify-between"
>
	<div>
		<h1 class="text-4xl">{m.ai_coach_title()}</h1>
		<p class="mt-1.5 max-w-[65ch] text-sm text-ink-3">{m.ai_coach_description()}</p>
	</div>
	{#if statusQuery.current?.configured && statusQuery.current.enabled}
		<span class="text-sm text-ink-3">
			{m.ai_account_requests({ count: formatNumber(statusQuery.current.remaining) })}
		</span>
	{/if}
</div>

{#if previousMonday}
	<!-- The page header above already ends in a rule. -->
	<div class="mt-3 [&>section]:border-t-0">
		<AiInsightCard
			kind="weekly"
			subject={previousMonday}
			title={m.ai_weekly_title()}
			description={m.ai_weekly_description()}
			action={m.ai_weekly_write()}
		/>
	</div>
	{#if showCurrentWeek}
		<div class="mt-14">
			<AiInsightCard
				kind="weekly"
				subject={currentMonday}
				title={m.ai_week_so_far_title()}
				description={m.ai_week_so_far_description()}
				action={m.ai_weekly_write()}
			/>
		</div>
	{/if}
{:else}
	<Skeleton class="mt-10 h-56 w-full" />
{/if}

<div
	class="mt-14 grid items-start gap-x-14 gap-y-14 lg:grid-cols-[minmax(0,7fr)_minmax(18rem,5fr)]"
>
	<section aria-labelledby="weekly-history-title" class="min-w-0">
		<h2 id="weekly-history-title" class="text-2xl">{m.ai_weekly_history()}</h2>
		<div class="mt-4 border-t border-ink">
			{#each earlier as summary (summary.subject)}
				<details class="border-b border-rule">
					<summary class="cursor-pointer py-3">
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
						<div class="flex flex-col gap-3 pt-1 pb-5">
							<p class="text-lg font-medium text-pretty">{summary.content.headline}</p>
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
				<p class="pt-3 text-sm text-ink-3">{m.ai_weekly_history_empty()}</p>
			{/each}
		</div>
	</section>

	<section class="min-w-0" aria-labelledby="coach-chat-title">
		<h2 id="coach-chat-title" class="text-2xl">{m.ai_coach_chat()}</h2>
		<p class="mt-2 text-sm text-ink-3">{m.ai_coach_chat_description()}</p>
		<a href={resolve('/dashboard/coach/chat')} class={buttonVariants({ class: 'mt-5' })}>
			{m.ai_coach_open_chat()}
		</a>
	</section>
</div>
