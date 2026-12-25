<script lang="ts">
	import { resolve } from '$app/paths';
	import { getMetrics } from '#lib/remote/health.remote.js';
	import Notice from '#lib/components/Notice.svelte';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { buttonVariants } from '#lib/components/ui/button/index.js';
	import HealthHeader from '#lib/components/google-health/HealthHeader.svelte';
	import HealthMetricCard from '#lib/components/google-health/HealthMetricCard.svelte';
	import HealthSyncBanner from '#lib/components/google-health/HealthSyncBanner.svelte';
	import { categoryLabel, metricLabel } from '#lib/google-health/labels.js';
	import * as m from '#lib/paraglide/messages.js';

	const metricsQuery = getMetrics(null);
	const metrics = $derived(
		(metricsQuery.current ?? []).toSorted((left, right) =>
			metricLabel(left.dataType).localeCompare(metricLabel(right.dataType))
		)
	);
	const isLoading = $derived(!metricsQuery.ready && metricsQuery.error === undefined);

	// The day's measurements first; sleep hangs below them on the night field.
	const dayMetrics = $derived(metrics.filter((metric) => metric.category !== 'sleep'));
	const nightMetrics = $derived(metrics.filter((metric) => metric.category === 'sleep'));
</script>

<svelte:head>
	<title>{m.health_all_metrics_title()}: {m.app_name()}</title>
</svelte:head>

<HealthHeader
	current="metrics"
	title={m.health_all_metrics_title()}
	description={m.health_all_metrics_description()}
/>

<HealthSyncBanner />

{#if isLoading}
	<div class="mt-10 border-t border-ink pt-10" aria-busy="true">
		{#each [0, 1, 2, 3, 4, 5, 6, 7] as index (index)}
			<div class="flex items-center justify-between gap-10 border-b border-rule py-4">
				<Skeleton class="h-10 w-48" />
				<Skeleton class="h-10 w-32" />
			</div>
		{/each}
	</div>
{:else if metricsQuery.error !== undefined}
	<Notice title={m.health_query_error_title()} description={m.health_query_error_description()} />
{:else if metrics.length === 0}
	<Notice title={m.health_no_data_title()} description={m.health_no_data_description()}>
		<a href={resolve('/dashboard/import')} class={buttonVariants()}>{m.health_no_data_cta()}</a>
	</Notice>
{:else}
	<!-- Every metric as one ledger, A to Z; the sleep metrics follow on the night field and keep
	     the ledger's columns. -->
	<div class="mt-10 grid grid-cols-[minmax(0,1fr)_auto] gap-x-6 border-t border-ink">
		<div
			class="col-span-full grid grid-cols-subgrid py-2.5 text-sm text-ink-3 max-sm:hidden"
			aria-hidden="true"
		>
			<span></span>
			<span class="text-right">{m.health_latest()}</span>
		</div>
		{#if dayMetrics.length > 0}
			<ul class="col-span-full grid grid-cols-subgrid">
				{#each dayMetrics as metric (metric.dataType)}
					<li class="col-span-full grid grid-cols-subgrid border-t border-rule">
						<HealthMetricCard {metric} />
					</li>
				{/each}
			</ul>
		{/if}
		{#if nightMetrics.length > 0}
			<ul
				class="col-span-full -mx-4 grid grid-cols-subgrid bg-night px-4 text-moon md:-mx-5 md:px-5"
				aria-label={categoryLabel('sleep')}
			>
				{#each nightMetrics as metric (metric.dataType)}
					<li
						class="col-span-full grid grid-cols-subgrid border-t border-night-rule first:border-t-0"
					>
						<HealthMetricCard {metric} />
					</li>
				{/each}
			</ul>
		{/if}
	</div>
{/if}
