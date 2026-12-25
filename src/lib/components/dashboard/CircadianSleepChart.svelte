<script lang="ts">
	import { ChartCursor } from '#lib/chart-cursor.svelte.js';
	import Measure from '#lib/components/Measure.svelte';
	import { dayToDate } from '#lib/days.js';
	import { formatDate, formatNumber } from '#lib/format.js';
	import type { CircadianSummary } from '#lib/overview.js';
	import * as m from '#lib/paraglide/messages.js';
	import { eveningAxis, formatEveningMinute } from '#lib/sleep-sources.js';
	import SliderChart from './SliderChart.svelte';

	let {
		circadian,
		regularity,
		latencyMin
	}: {
		circadian: CircadianSummary;
		/** Mean Sleep Cycle regularity (0–100) and minutes to fall asleep over the same nights. */
		regularity: number | null;
		latencyMin: number | null;
	} = $props();

	const points = $derived(circadian.points);
	const CHART_HEIGHT = 204;
	const LABELS = 28;
	const HEIGHT = CHART_HEIGHT + LABELS;
	const LEFT = 48;
	const RIGHT = 12;
	const TOP = 12;
	const READOUT_WIDTH = 212;

	const cursor = new ChartCursor(() => points, {
		left: LEFT,
		right: RIGHT,
		readoutWidth: READOUT_WIDTH
	});
	const { x } = cursor;
	const width = $derived(cursor.width);
	const step = $derived(cursor.step);
	const active = $derived(cursor.active);
	const innerHeight = CHART_HEIGHT - TOP;
	const barWidth = $derived(Math.max(2, Math.min(14, step * 0.62)));

	const axis = $derived(
		eveningAxis(
			points.map((point) => point.bedMinute),
			points.map((point) => point.wakeMinute)
		)
	);

	const y = (offsetMin: number) =>
		TOP + innerHeight * Math.min(1, Math.max(0, (offsetMin - axis.min) / (axis.max - axis.min)));

	const midpointPath = $derived(
		points
			.map(
				(p, index) =>
					`${index === 0 ? 'M' : 'L'}${x(index).toFixed(1)},${y(p.midpointMinute).toFixed(1)}`
			)
			.join(' ')
	);

	const jetlagHint = $derived.by(() => {
		if (circadian.socialJetlagMin === null) return '';
		const rounded = Math.round(circadian.socialJetlagMin);
		if (Math.abs(rounded) < 5) return m.circadian_jetlag_steady();
		return rounded > 0
			? m.circadian_jetlag_later({ minutes: formatNumber(rounded) })
			: m.circadian_jetlag_earlier({ minutes: formatNumber(Math.abs(rounded)) });
	});

	const valueText = $derived.by(() => {
		const p = cursor.announcedPoint;
		if (!p) return '';
		const date = formatDate(dayToDate(p.night).getTime(), {
			weekday: 'short',
			day: 'numeric',
			month: 'short'
		});
		return `${date}: ${m.chart_time_range({
			from: formatEveningMinute(p.bedMinute),
			to: formatEveningMinute(p.wakeMinute)
		})}`;
	});
</script>

<section
	class="min-w-0 border-t border-night-rule pt-10 pb-10 text-moon"
	aria-labelledby="circadian-title"
>
	<h2 id="circadian-title" class="text-2xl">{m.circadian_title()}</h2>
	<p class="mt-2 max-w-[62ch] text-sm text-moon-2">{m.circadian_desc()}</p>

	<dl class="mt-7 grid grid-cols-2 gap-x-8 gap-y-6 sm:grid-cols-4 sm:gap-x-10">
		<div class="flex min-w-0 flex-col gap-1">
			<dt class="text-sm text-moon-2">{m.circadian_bedtime()}</dt>
			<dd>
				<Measure
					value={circadian.meanBedtime ?? '—'}
					class="text-3xl font-figure sm:text-4xl"
					unitClass="ml-[0.2em] text-[0.45em] font-medium text-moon-2"
				/>
			</dd>
			{#if latencyMin !== null}
				<dd class="text-sm text-moon-2">
					{m.kpi_latency_only({ latency: formatNumber(Math.round(latencyMin)) })}
				</dd>
			{/if}
		</div>

		<div class="flex min-w-0 flex-col gap-1">
			<dt class="text-sm text-moon-2">{m.circadian_wake()}</dt>
			<dd>
				<Measure
					value={circadian.meanWakeTime ?? '—'}
					class="text-3xl font-figure sm:text-4xl"
					unitClass="ml-[0.2em] text-[0.45em] font-medium text-moon-2"
				/>
			</dd>
		</div>

		<div class="flex min-w-0 flex-col gap-1">
			<dt class="text-sm text-moon-2">{m.circadian_regularity()}</dt>
			<dd>
				<Measure
					value={regularity === null ? '—' : `${Math.round(regularity)}%`}
					class="text-3xl font-figure sm:text-4xl"
					unitClass="ml-[0.2em] text-[0.45em] font-medium text-moon-2"
				/>
			</dd>
		</div>

		<div class="flex min-w-0 flex-col gap-1">
			<dt class="text-sm text-moon-2">{m.circadian_jetlag()}</dt>
			<dd>
				<Measure
					value={circadian.socialJetlagMin === null
						? '—'
						: `${Math.abs(Math.round(circadian.socialJetlagMin))} min`}
					class="text-3xl font-figure sm:text-4xl"
					unitClass="ml-[0.2em] text-[0.45em] font-medium text-moon-2"
				/>
			</dd>
			{#if jetlagHint}
				<dd class="text-sm text-moon-2">{jetlagHint}</dd>
			{/if}
		</div>
	</dl>

	{#if points.length > 0}
		<div class="mt-7">
			<ul class="mb-3 flex flex-wrap gap-x-6 gap-y-2 text-sm text-moon-2">
				<li class="flex items-center gap-2">
					<span class="size-2.5 bg-sleep-dim/70" aria-hidden="true"></span>
					{m.circadian_latency_legend()}
				</li>
				<li class="flex items-center gap-2">
					<span class="size-2.5 bg-sleep" aria-hidden="true"></span>
					{m.circadian_asleep_legend()}
				</li>
				{#if points.some((point) => point.weekend)}
					<li class="flex items-center gap-2">
						<span class="size-2.5 bg-moon/85" aria-hidden="true"></span>
						{m.circadian_weekend_legend()}
					</li>
				{/if}
				<li class="flex items-center gap-2">
					<span class="h-[2px] w-4 bg-moon" aria-hidden="true"></span>
					{m.circadian_midpoint_legend()}
				</li>
			</ul>

			<SliderChart {cursor} label={m.circadian_chart_label()} {valueText} height={HEIGHT}>
				{#each axis.ticks as tick (tick)}
					<line x1={LEFT} x2={width - RIGHT} y1={y(tick)} y2={y(tick)} class="stroke-night-rule" />
					<text x={LEFT - 8} y={y(tick)} dy="0.32em" text-anchor="end" class="fill-moon-2 text-xs">
						{formatEveningMinute(tick)}
					</text>
				{/each}

				{#if active !== null}
					<rect
						x={x(active) - step / 2}
						y={TOP}
						width={step}
						height={innerHeight}
						class="fill-moon/10"
					/>
				{/if}

				{#each points as point, index (point.night)}
					{@const cx = x(index)}
					{@const yBed = y(point.bedMinute)}
					{@const yAsleep = y(point.asleepMinute)}
					{@const yWake = y(point.wakeMinute)}
					{@const dim = active !== null && active !== index}

					{#if yAsleep > yBed}
						<rect
							x={cx - barWidth / 2}
							y={yBed}
							width={barWidth}
							height={Math.max(1, yAsleep - yBed)}
							class="fill-sleep-dim"
							opacity={dim ? 0.25 : 0.65}
						/>
					{/if}
					<rect
						x={cx - barWidth / 2}
						y={yAsleep}
						width={barWidth}
						height={Math.max(2, yWake - yAsleep)}
						class={point.weekend ? 'fill-moon' : 'fill-sleep'}
						opacity={dim ? 0.35 : point.weekend ? 0.85 : 0.9}
					/>
				{/each}

				{#if midpointPath}
					<path
						d={midpointPath}
						fill="none"
						class="stroke-moon"
						stroke-width="1.5"
						opacity="0.85"
					/>
				{/if}

				{#each cursor.xTicks as tick (tick.point.night)}
					<text x={x(tick.index)} y={HEIGHT - 8} text-anchor="middle" class="fill-moon-2 text-xs">
						{formatDate(dayToDate(tick.point.night).getTime())}
					</text>
				{/each}
				{#snippet readout(activePoint)}
					{@const latency = Math.round(activePoint.asleepMinute - activePoint.bedMinute)}
					<div
						class="pointer-events-none absolute top-3 z-10 w-[212px] border border-night-rule bg-night-2 px-3 py-2.5 text-xs text-moon shadow-lift"
						style:left="{cursor.readoutLeft}px"
					>
						<p class="font-medium">
							{formatDate(dayToDate(activePoint.night).getTime(), {
								weekday: 'short',
								day: 'numeric',
								month: 'short'
							})}
						</p>
						<dl class="mt-1.5 space-y-1">
							<div class="flex justify-between gap-2">
								<dt class="text-moon-2">{m.circadian_bedtime()}</dt>
								<dd class="font-medium">{formatEveningMinute(activePoint.bedMinute)}</dd>
							</div>
							<div class="flex justify-between gap-2">
								<dt class="text-moon-2">{m.circadian_latency_legend()}</dt>
								<dd class="font-medium">{latency} min</dd>
							</div>
							<div class="flex justify-between gap-2">
								<dt class="text-moon-2">{m.circadian_wake()}</dt>
								<dd class="font-medium">{formatEveningMinute(activePoint.wakeMinute)}</dd>
							</div>
						</dl>
					</div>
				{/snippet}
			</SliderChart>
		</div>
	{/if}
</section>
