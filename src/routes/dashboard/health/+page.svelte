<script lang="ts">
	import { browser } from '$app/env';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { getCategories, getOverview } from '#lib/remote/health.remote.js';
	import { getSleepWindow } from '#lib/remote/imports.remote.js';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import Notice from '#lib/components/Notice.svelte';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { Button, buttonVariants } from '#lib/components/ui/button/index.js';
	import SleepSourcesChart from '#lib/components/dashboard/SleepSourcesChart.svelte';
	import HealthCompareSection from '#lib/components/google-health/HealthCompareSection.svelte';
	import HealthHeader from '#lib/components/google-health/HealthHeader.svelte';
	import HealthMetricCard from '#lib/components/google-health/HealthMetricCard.svelte';
	import HealthSyncBanner from '#lib/components/google-health/HealthSyncBanner.svelte';
	import HealthTrendChart from '#lib/components/google-health/HealthTrendChart.svelte';
	import { categoryLabel, metricLabel } from '#lib/google-health/labels.js';
	import { formatRecordedDate, summaryNumber } from '#lib/google-health/view.js';
	import * as m from '#lib/paraglide/messages.js';
	import { compareSleepSources } from '#lib/sleep-sources.js';
	import { cn } from '#lib/utils.js';
	import AlertCircleIcon from '@lucide/svelte/icons/alert-circle';

	const OVERVIEW_DAYS = 30;
	const SLEEP_PERIODS = [30, 90, 365] as const;

	type SleepWindow = Awaited<ReturnType<typeof getSleepWindow>>;

	const overviewQuery = getOverview(OVERVIEW_DAYS);
	const categoriesQuery = getCategories();
	// Without a time zone cookie the server would date nights in UTC and the browser would ask again.
	let sleepDays = $state<number>(OVERVIEW_DAYS);
	const sleepQuery = $derived(
		page.data.timeZoneKnown || browser ? getSleepWindow(sleepDays) : null
	);

	const overview = $derived(overviewQuery.current);
	// Keep the last period on screen while the next one loads, so the panel does not collapse.
	let lastSleep: { days: number; data: SleepWindow } | null = null;
	const sleep = $derived.by(() => {
		const data = sleepQuery?.current;
		if (data !== undefined) lastSleep = { days: sleepDays, data };
		return lastSleep;
	});

	const sleepComparison = $derived.by(() => {
		if (sleep === null) return null;
		const { data } = sleep;
		if (data.nights.length === 0 && data.googleSleepNights.length === 0) return null;
		return compareSleepSources(data.nights, data.googleSleepNights, data.timeZone);
	});
	const sleepFailed = $derived(sleepQuery?.error !== undefined);
	const retrySleep = () => void sleepQuery?.refresh().catch(() => {});

	function chooseSleepDays(days: number) {
		// Choosing the period that failed asks for it again.
		if (days === sleepDays) retrySleep();
		else sleepDays = days;
	}

	const recentActivity = $derived(overview?.recentActivity ?? []);
	const chartMetric = $derived(
		overview?.metrics.find((metric) =>
			metric.trend.some((summary) => summaryNumber(metric, summary) !== null)
		)
	);
	const hasError = $derived(
		overviewQuery.error !== undefined || categoriesQuery.error !== undefined
	);
	const isLoading = $derived(!hasError && (!overviewQuery.ready || !categoriesQuery.ready));

	// The day's measurements first; sleep hangs below them on the night field.
	const dayMetrics = $derived(overview?.metrics.filter((metric) => metric.category !== 'sleep'));
	const nightMetrics = $derived(overview?.metrics.filter((metric) => metric.category === 'sleep'));

	// The metric, its trend, the latest figure and the last change; on phones the trend and the
	// change drop to a second line under the metric and the figure.
	const LEDGER =
		'grid grid-cols-[minmax(0,1fr)_auto] gap-x-6 sm:grid-cols-[minmax(0,15rem)_minmax(0,1fr)_auto_minmax(6.5rem,auto)] sm:gap-x-10';
</script>

<svelte:head>
	<title>{m.health_overview_title()}: {m.app_name()}</title>
</svelte:head>

<HealthHeader
	current="overview"
	title={m.health_overview_title()}
	description={m.health_overview_description()}
/>

<HealthSyncBanner />

{#if isLoading}
	<div class="mt-10" aria-busy="true">
		<div class="border-t border-ink pt-10">
			{#each [0, 1, 2, 3] as index (index)}
				<div class="flex items-center gap-10 border-b border-rule py-4">
					<Skeleton class="h-10 w-48" />
					<Skeleton class="hidden h-8 flex-1 sm:block" />
					<Skeleton class="ml-auto h-10 w-32 sm:ml-0" />
				</div>
			{/each}
		</div>
		<Skeleton class="mt-16 h-72 w-full lg:w-7/12" />
	</div>
{:else if hasError}
	<Notice title={m.health_query_error_title()} description={m.health_query_error_description()} />
{:else if overview === undefined || overview.metrics.length === 0}
	<Notice title={m.health_no_data_title()} description={m.health_no_data_description()}>
		<a href={resolve('/dashboard/import')} class={buttonVariants()}>{m.health_no_data_cta()}</a>
	</Notice>
{:else}
	<!-- The latest of each measurement as a ledger: one row per metric, its last 30 days drawn
	     across the middle. -->
	<div class={cn('mt-10 border-t border-ink', LEDGER)}>
		<div
			class="col-span-full grid grid-cols-subgrid py-2.5 text-sm text-ink-3 max-sm:hidden"
			aria-hidden="true"
		>
			<span></span>
			<span class="hidden sm:block">{m.period_last_days({ days: OVERVIEW_DAYS })}</span>
			<span class="text-right">{m.health_latest()}</span>
			<span class="hidden sm:block"></span>
		</div>
		{#if dayMetrics && dayMetrics.length > 0}
			<ul class="col-span-full grid grid-cols-subgrid">
				{#each dayMetrics as metric (metric.dataType)}
					<li class="col-span-full grid grid-cols-subgrid border-t border-rule">
						<HealthMetricCard {metric} trend={metric.trend} />
					</li>
				{/each}
			</ul>
		{/if}
		{#if nightMetrics && nightMetrics.length > 0}
			<!-- Below the day's rows, the nights: the panel reaches past the column so its rows keep
			     the ledger's columns. -->
			<ul
				class="col-span-full -mx-4 grid grid-cols-subgrid bg-night px-4 text-moon md:-mx-5 md:px-5"
				aria-label={categoryLabel('sleep')}
			>
				{#each nightMetrics as metric (metric.dataType)}
					<li
						class="col-span-full grid grid-cols-subgrid border-t border-night-rule first:border-t-0"
					>
						<HealthMetricCard {metric} trend={metric.trend} />
					</li>
				{/each}
			</ul>
		{/if}
	</div>

	<div class="mt-16 grid items-start gap-x-14 gap-y-14 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
		{#if chartMetric !== undefined}
			{@const night = chartMetric.category === 'sleep'}
			<section
				class={cn('min-w-0', night && 'bg-night px-5 pt-6 pb-5 text-moon sm:px-7')}
				aria-labelledby="health-trend-title"
			>
				<h2 id="health-trend-title" class="text-2xl">
					{m.health_trend_title()}: {metricLabel(chartMetric.dataType)}
				</h2>
				<p class={cn('mt-2 text-sm', night ? 'text-moon-2' : 'text-ink-3')}>
					{m.health_trend_description({ metric: metricLabel(chartMetric.dataType) })}
				</p>
				<div class="mt-6">
					<HealthTrendChart metric={chartMetric} summaries={chartMetric.trend} />
				</div>
			</section>
		{/if}

		<section class="min-w-0" aria-labelledby="health-recent-title">
			<h2 id="health-recent-title" class="text-2xl">{m.health_recent_title()}</h2>
			<p class="mt-2 text-sm text-ink-3">{m.health_recent_description()}</p>
			{#if recentActivity.length === 0}
				<p class="mt-6 border-t border-ink pt-4 text-sm text-ink-3">{m.health_no_records()}</p>
			{:else}
				<div class="mt-6 grid grid-cols-[minmax(0,1fr)_auto_auto] gap-x-6 border-t border-ink">
					<div
						class="col-span-full grid grid-cols-subgrid py-2.5 text-sm text-ink-3 max-sm:hidden"
						aria-hidden="true"
					>
						<span></span>
						<span>{m.health_date()}</span>
						<span class="text-right">{m.health_count()}</span>
					</div>
					<ul class="col-span-full grid grid-cols-subgrid">
						{#each recentActivity as metric (metric.dataType)}
							<li class="col-span-full grid grid-cols-subgrid border-t border-rule">
								<a
									href={resolve('/dashboard/health/metrics/[dataType]', {
										dataType: metric.dataType
									})}
									class="group col-span-full grid grid-cols-subgrid items-baseline py-3 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
								>
									<span
										class="min-w-0 truncate font-medium underline-offset-4 group-hover:underline group-hover:decoration-sun"
									>
										{metricLabel(metric.dataType)}
									</span>
									<span class="text-sm whitespace-nowrap text-ink-3">
										{formatRecordedDate(
											metric,
											metric.latestSummary.latestTimestamp,
											metric.latestSummary.localDate
										) ?? '−'}
									</span>
									<span class="text-right">{metric.latestSummary.count}</span>
								</a>
							</li>
						{/each}
					</ul>
				</div>
			{/if}
		</section>
	</div>

	{#if sleepFailed}
		<Alert.Root variant="destructive" class="mt-16">
			<AlertCircleIcon data-slot="icon" />
			<Alert.Title>{m.health_sleep_error()}</Alert.Title>
			<Alert.Action>
				<Button variant="outline" size="sm" onclick={retrySleep}>{m.ai_insight_try_again()}</Button>
			</Alert.Action>
		</Alert.Root>
	{/if}
	{#if sleep !== null && sleepComparison !== null}
		<div class={sleepFailed ? 'mt-6' : 'mt-16'}>
			<!-- After a failure the figures are still those of the last period, so it stays selected. -->
			<SleepSourcesChart
				comparison={sleepComparison}
				days={sleepFailed ? sleep.days : sleepDays}
				dayOptions={SLEEP_PERIODS}
				ondayschange={chooseSleepDays}
			/>
		</div>
	{/if}

	<HealthCompareSection metrics={overview.metrics} days={OVERVIEW_DAYS} />
{/if}
