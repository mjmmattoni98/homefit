<script lang="ts">
	import { browser } from '$app/env';
	import { page } from '$app/state';
	import { getMetrics } from '#lib/remote/health.remote.js';
	import { getSleepWindow } from '#lib/remote/imports.remote.js';
	import Notice from '#lib/components/Notice.svelte';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import SleepSourcesChart from '#lib/components/dashboard/SleepSourcesChart.svelte';
	import HealthHeader from '#lib/components/google-health/HealthHeader.svelte';
	import HealthMetricCard from '#lib/components/google-health/HealthMetricCard.svelte';
	import HealthSyncBanner from '#lib/components/google-health/HealthSyncBanner.svelte';
	import { categoryLabel, metricLabel } from '#lib/google-health/labels.js';
	import { isHealthCategory } from '#lib/google-health/view.js';
	import * as m from '#lib/paraglide/messages.js';
	import { compareSleepSources } from '#lib/sleep-sources.js';
	import { cn } from '#lib/utils.js';

	const category = $derived.by(() => {
		const value = page.params.category;
		return value !== undefined && isHealthCategory(value) ? value : null;
	});
	const title = $derived(category === null ? m.health_not_found_title() : categoryLabel(category));
	const metricsQuery = $derived(category === null ? null : getMetrics(category));
	const sleepQuery = $derived(
		category === 'sleep' && (page.data.timeZoneKnown || browser) ? getSleepWindow(60) : null
	);
	const metrics = $derived(
		(metricsQuery?.current ?? []).toSorted((left, right) =>
			metricLabel(left.dataType).localeCompare(metricLabel(right.dataType))
		)
	);
	const isLoading = $derived(
		metricsQuery !== null && !metricsQuery.ready && metricsQuery.error === undefined
	);

	// Sleep is measured on the nights, so its category is a night panel.
	const night = $derived(category === 'sleep');
	const sleepComparison = $derived.by(() => {
		const sleep = sleepQuery?.current;
		if (!night || !sleep || (sleep.nights.length === 0 && sleep.googleSleepNights.length === 0)) {
			return null;
		}
		return compareSleepSources(sleep.nights, sleep.googleSleepNights, sleep.timeZone);
	});
</script>

<svelte:head>
	<title>{title}: {m.app_name()}</title>
</svelte:head>

<HealthHeader
	current={category}
	{title}
	description={category === null
		? undefined
		: m.health_category_description({ category: categoryLabel(category) })}
/>

<HealthSyncBanner />

{#if category === null}
	<Notice title={m.health_not_found_title()} description={m.health_not_found_description()} />
{:else if isLoading}
	<div class="mt-10 border-t border-ink pt-10" aria-busy="true">
		{#each [0, 1, 2, 3, 4] as index (index)}
			<div class="flex items-center justify-between gap-10 border-b border-rule py-4">
				<Skeleton class="h-10 w-48" />
				<Skeleton class="h-10 w-32" />
			</div>
		{/each}
	</div>
{:else if metricsQuery?.error !== undefined}
	<Notice title={m.health_query_error_title()} description={m.health_query_error_description()} />
{:else if metrics.length === 0}
	<Notice
		title={m.health_empty_category_title()}
		description={m.health_empty_category_description()}
	/>
{:else}
	<!-- A ledger of the category's metrics, each row a link to its records. -->
	<div class={cn('mt-10', night && 'bg-night px-5 pt-3 pb-2 text-moon sm:px-7')}>
		<div
			class={cn(
				'grid grid-cols-[minmax(0,1fr)_auto] gap-x-6',
				night ? 'border-t border-moon-2' : 'border-t border-ink'
			)}
		>
			<div
				class={cn(
					'col-span-full grid grid-cols-subgrid py-2.5 text-sm max-sm:hidden',
					night ? 'text-moon-2' : 'text-ink-3'
				)}
				aria-hidden="true"
			>
				<span></span>
				<span class="text-right">{m.health_latest()}</span>
			</div>
			<ul class="col-span-full grid grid-cols-subgrid">
				{#each metrics as metric (metric.dataType)}
					<li
						class={cn(
							'col-span-full grid grid-cols-subgrid border-t',
							night ? 'border-night-rule' : 'border-rule'
						)}
					>
						<HealthMetricCard {metric} />
					</li>
				{/each}
			</ul>
		</div>
	</div>

	{#if sleepComparison !== null}
		<div class="mt-12">
			<SleepSourcesChart comparison={sleepComparison} />
		</div>
	{/if}
{/if}
