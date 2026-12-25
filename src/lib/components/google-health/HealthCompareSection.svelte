<script lang="ts">
	import { ChartCursor } from '#lib/chart-cursor.svelte.js';
	import Measure from '#lib/components/Measure.svelte';
	import * as ToggleGroup from '#lib/components/ui/toggle-group/index.js';
	import { dayFromNumber, dayNumber, dayToDate } from '#lib/days.js';
	import { formatDate, formatNumber, formatSigned, formatWeekday } from '#lib/format.js';
	import { metricLabel } from '#lib/google-health/labels.js';
	import {
		formatMetricNumber,
		summaryNumber,
		type HealthMetric,
		type HealthSummary
	} from '#lib/google-health/view.js';
	import { compareHealthMetrics } from '#lib/health-correlation.js';
	import * as m from '#lib/paraglide/messages.js';
	import SliderChart from '#lib/components/dashboard/SliderChart.svelte';
	import StatCard from '#lib/components/dashboard/StatCard.svelte';

	type MetricWithTrend = HealthMetric & { trend: HealthSummary[] };

	let {
		metrics,
		days
	}: {
		metrics: MetricWithTrend[];
		/** Days of history in each trend. */
		days: number;
	} = $props();

	const numericMetrics = $derived(
		metrics.filter((metric) => metric.trend.some((s) => summaryNumber(metric, s) !== null))
	);

	let leftKey = $state<string | null>(null);
	let rightKey = $state<string | null>(null);
	let lagDays = $state<0 | 1>(0);

	const leftMetric = $derived(
		numericMetrics.find((metric) => metric.dataType === leftKey) ?? numericMetrics[0]
	);
	const rightMetric = $derived.by(() => {
		const others = numericMetrics.filter((metric) => metric !== leftMetric);
		return others.find((metric) => metric.dataType === rightKey) ?? others[0];
	});

	const comparison = $derived(
		leftMetric && rightMetric
			? compareHealthMetrics(leftMetric, leftMetric.trend, rightMetric, rightMetric.trend, lagDays)
			: null
	);

	const points = $derived(comparison?.points ?? []);
	const CHART_HEIGHT = 196;
	const LABELS = 28;
	const HEIGHT = CHART_HEIGHT + LABELS;
	const LEFT = 12;
	const RIGHT = 12;
	const TOP = 12;
	const BOTTOM_INSET = 10;
	const READOUT_WIDTH = 228;

	const cursor = new ChartCursor(() => points, {
		left: LEFT,
		right: RIGHT,
		readoutWidth: READOUT_WIDTH
	});
	const { x } = cursor;
	const width = $derived(cursor.width);
	const step = $derived(cursor.step);
	const active = $derived(cursor.active);
	const plotHeight = CHART_HEIGHT - TOP - BOTTOM_INSET;
	const y = (norm: number) => TOP + plotHeight * (1 - Math.min(1, Math.max(0, norm)));

	const SIDES = [
		{ side: 'left', norm: 'leftNorm', swatch: 'bg-sun', line: 'stroke-sun', dot: 'fill-sun' },
		{
			side: 'right',
			norm: 'rightNorm',
			swatch: 'bg-ink-2',
			line: 'stroke-ink-2',
			dot: 'fill-ink-2'
		}
	] as const;

	const path = (key: 'leftNorm' | 'rightNorm') =>
		points
			.flatMap((point, index) => {
				const norm = point[key];
				return norm === null ? [] : [`${x(index).toFixed(1)},${y(norm).toFixed(1)}`];
			})
			.map((coord, i) => `${i === 0 ? 'M' : 'L'}${coord}`)
			.join(' ');

	function formatDisplay(metric: HealthMetric, val: number | null): string {
		if (val === null) return m.chart_not_tracked();
		if (metric.aggregation === 'duration') return `${formatNumber(val, 1)} h`;
		return formatMetricNumber(val, metric.primaryUnit);
	}

	function formatDiff(metric: HealthMetric, diff: number | null): string {
		if (diff === null) return '—';
		const unit = metric.aggregation === 'duration' ? 'h' : (metric.primaryUnit ?? '');
		const digits = Math.abs(diff) < 10 ? 1 : 0;
		return unit ? `${formatSigned(diff, digits)} ${unit}` : formatSigned(diff, digits);
	}

	/** The second metric's own date when it is read a day later than the first. */
	function laterDate(date: string): string | null {
		if (lagDays === 0) return null;
		return formatDate(dayToDate(dayFromNumber(dayNumber(date) + lagDays)).getTime());
	}

	// What a screen reader announces for the inspected day.
	const valueText = $derived.by(() => {
		const point = cursor.announcedPoint;
		if (point === undefined || !leftMetric || !rightMetric) return '';
		const date = formatWeekday(dayToDate(point.date).getTime());
		const later = laterDate(point.date);
		const second = `${metricLabel(rightMetric.dataType)}${later === null ? '' : ` (${later})`}`;
		return `${date}: ${metricLabel(leftMetric.dataType)} ${formatDisplay(leftMetric, point.left)}, ${second} ${formatDisplay(rightMetric, point.right)}`;
	});
</script>

{#snippet picker(label: string, metric: HealthMetric, onpick: (dataType: string) => void)}
	<label class="flex flex-col gap-1 text-xs text-ink-3">
		<span>{label}</span>
		<select
			class="h-9 border border-rule bg-day px-2.5 text-sm text-ink focus-visible:outline-2 focus-visible:outline-focus"
			value={metric.dataType}
			onchange={(event) => onpick(event.currentTarget.value)}
		>
			{#each numericMetrics as option (option.dataType)}
				<option value={option.dataType}>{metricLabel(option.dataType)}</option>
			{/each}
		</select>
	</label>
{/snippet}

{#if leftMetric && rightMetric && comparison}
	{@const selected = { left: leftMetric, right: rightMetric }}
	<section class="mt-16 border-t border-ink pt-10" aria-labelledby="health-compare-title">
		<div class="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
			<div class="min-w-0">
				<h2 id="health-compare-title" class="text-2xl">{m.health_compare_title()}</h2>
				<p class="mt-2 max-w-[62ch] text-sm text-ink-3">{m.health_compare_desc({ days })}</p>
			</div>

			<div class="flex flex-wrap items-end gap-3">
				{@render picker(m.health_compare_first(), leftMetric, (next) => {
					if (next === rightMetric.dataType) rightKey = leftMetric.dataType;
					leftKey = next;
				})}
				{@render picker(m.health_compare_second(), rightMetric, (next) => {
					if (next === leftMetric.dataType) leftKey = rightMetric.dataType;
					rightKey = next;
				})}

				<ToggleGroup.Root
					type="single"
					bind:value={
						() => String(lagDays),
						(next) => {
							if (next === '0' || next === '1') lagDays = Number(next) as 0 | 1;
						}
					}
					variant="outline"
					aria-label={m.health_compare_title()}
					class="data-[variant=outline]:shadow-none"
				>
					<ToggleGroup.Item value="0" class="h-9 px-2.5 text-xs">
						{m.health_compare_same_day()}
					</ToggleGroup.Item>
					<ToggleGroup.Item value="1" class="h-9 px-2.5 text-xs">
						{m.health_compare_next_day()}
					</ToggleGroup.Item>
				</ToggleGroup.Root>
			</div>
		</div>

		<dl class="mt-7 grid grid-cols-2 gap-x-8 gap-y-6 sm:grid-cols-3 sm:gap-x-12">
			<StatCard
				size="sm"
				title={m.health_compare_paired()}
				value={formatNumber(comparison.pairedDays)}
			/>
			<StatCard
				size="sm"
				title={m.health_compare_correlation()}
				value={comparison.correlation === null ? '—' : formatSigned(comparison.correlation, 2)}
				subtitle={comparison.correlation === null ? m.health_compare_insufficient() : null}
			/>
			<div class="col-span-2 flex min-w-0 flex-col gap-1 sm:col-span-1">
				<dt class="truncate text-sm text-ink-3">
					{m.health_compare_split({ metric: metricLabel(leftMetric.dataType) })}
				</dt>
				<dd>
					<Measure
						value={formatDiff(rightMetric, comparison.highVsLowDiff)}
						class="text-3xl font-figure sm:text-4xl"
					/>
				</dd>
				<dd class="truncate text-sm text-ink-3">{metricLabel(rightMetric.dataType)}</dd>
			</div>
		</dl>

		<div class="mt-7">
			<ul class="mb-3 flex flex-wrap gap-x-6 gap-y-2 text-sm text-ink-2">
				{#each SIDES as { side, swatch } (side)}
					<li class="flex items-center gap-2">
						<span class="h-0.5 w-4 {swatch}" aria-hidden="true"></span>
						{metricLabel(selected[side].dataType)}
					</li>
				{/each}
			</ul>
			<SliderChart
				{cursor}
				label={m.health_compare_chart_label({
					first: metricLabel(leftMetric.dataType),
					second: metricLabel(rightMetric.dataType)
				})}
				{valueText}
				height={HEIGHT}
			>
				{#each [0, 0.5, 1] as level (level)}
					<line x1={LEFT} x2={width - RIGHT} y1={y(level)} y2={y(level)} class="stroke-rule" />
				{/each}

				{#if active !== null}
					<rect
						x={x(active) - step / 2}
						y={TOP}
						width={step}
						height={plotHeight}
						class="fill-ink/5"
					/>
				{/if}

				{#each SIDES as { side, norm, line } (side)}
					{@const d = path(norm)}
					{#if d}
						<path
							{d}
							fill="none"
							class={line}
							stroke-width="2"
							stroke-linejoin="round"
							stroke-linecap="round"
						/>
					{/if}
				{/each}

				{#each points as point, index (point.date)}
					{#each SIDES as { side, norm, dot } (side)}
						{@const level = point[norm]}
						{#if level !== null}
							<circle
								cx={x(index)}
								cy={y(level)}
								r={active === index ? 4 : 2.5}
								class="{dot} stroke-day"
								stroke-width="1"
							/>
						{/if}
					{/each}
				{/each}

				{#each cursor.xTicks as tick (tick.point.date)}
					<text x={x(tick.index)} y={HEIGHT - 8} text-anchor="middle" class="fill-ink-3 text-xs">
						{formatDate(dayToDate(tick.point.date).getTime())}
					</text>
				{/each}
				{#snippet readout(activePoint)}
					{@const later = laterDate(activePoint.date)}
					<div
						class="pointer-events-none absolute top-3 z-10 w-[228px] border border-rule bg-day px-3 py-2.5 text-xs text-ink shadow-lift"
						style:left="{cursor.readoutLeft}px"
					>
						<p class="font-medium">
							{formatWeekday(dayToDate(activePoint.date).getTime())}
						</p>
						<dl class="mt-1.5 space-y-1">
							{#each SIDES as { side, swatch } (side)}
								<div class="flex justify-between gap-2">
									<dt class="flex items-center gap-1.5 truncate text-ink-2">
										<span class="size-2 shrink-0 {swatch}"></span>
										<span class="truncate">{metricLabel(selected[side].dataType)}</span>
										{#if side === 'right' && later !== null}
											<span class="shrink-0 text-ink-3">{later}</span>
										{/if}
									</dt>
									<dd class="shrink-0 font-medium">
										{formatDisplay(selected[side], activePoint[side])}
									</dd>
								</div>
							{/each}
						</dl>
					</div>
				{/snippet}
			</SliderChart>
		</div>
	</section>
{/if}
