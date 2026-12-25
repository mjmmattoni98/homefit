import { dayFromNumber, dayNumber, dayToDate } from '#lib/days.js';
import { formatDateLong, formatNumber } from '#lib/format.js';
import {
	HEALTH_CATEGORIES,
	type HealthCategory,
	type HealthMetric,
	type HealthSummary
} from './types';

export type { HealthCategory, HealthMetric, HealthSummary };

export function isHealthCategory(value: string): value is HealthCategory {
	return (HEALTH_CATEGORIES as readonly string[]).includes(value);
}

export function isHealthDataType(value: string): boolean {
	return value.length <= 96 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
}

/**
 * The date of a record, written out. Daily records hold a calendar date, stored as midnight UTC,
 * which is still the day before in time zones west of UTC. Reference records, such as foods, have
 * no date and give null.
 */
export function formatRecordedDate(
	metric: Pick<HealthMetric, 'recordKind'>,
	timestamp: number | null,
	localDate: string
): string | null {
	if (metric.recordKind === 'reference') return null;
	const isDate = timestamp === null || metric.recordKind === 'daily';
	return formatDateLong(isDate ? dayToDate(localDate).getTime() : timestamp);
}

export function summaryNumber(
	metric: Pick<HealthMetric, 'aggregation'>,
	summary: HealthSummary
): number | null {
	switch (metric.aggregation) {
		case 'sum':
			return summary.sum;
		case 'average':
			return summary.average;
		case 'latest':
			return summary.latestValue;
		case 'duration':
			return summary.durationSeconds;
		default:
			return (
				summary.latestValue ?? summary.average ?? summary.sum ?? summary.durationSeconds ?? null
			);
	}
}

export function formatDuration(seconds: number): string {
	if (seconds >= 3600) return `${formatNumber(seconds / 3600, 1)} h`;
	if (seconds >= 60) return `${formatNumber(seconds / 60, 0)} min`;
	return `${formatNumber(seconds, 0)} s`;
}

export function formatMetricNumber(value: number, unit: string | null): string {
	const absolute = Math.abs(value);
	const digits = absolute < 10 ? 2 : absolute < 100 ? 1 : 0;
	const formatted = formatNumber(value, digits);
	return unit === null || unit.length === 0 ? formatted : `${formatted} ${unit}`;
}

/**
 * Formats a stored primary value. Sleep is kept in minutes, and shown in hours — including naps
 * under an hour — so it matches the session duration.
 */
export function formatMetricValue(value: number, unit: string | null, dataType: string): string {
	if (dataType === 'sleep' && unit === 'min') {
		return `${formatNumber(value / 60, 1, 1)} h`;
	}
	return formatMetricNumber(value, unit);
}

export function formatSummaryValue(
	metric: Pick<HealthMetric, 'aggregation' | 'primaryUnit'>,
	summary: HealthSummary,
	recordedLabel: string,
	emptyLabel = '−'
): string {
	const value = summaryNumber(metric, summary);
	if (value === null) return summary.count > 0 ? recordedLabel : emptyLabel;
	return metric.aggregation === 'duration'
		? formatDuration(value)
		: formatMetricNumber(value, metric.primaryUnit);
}

export function trendDelta(
	metric: Pick<HealthMetric, 'aggregation'>,
	summaries: readonly HealthSummary[]
): number | null {
	const values = summaries
		.map((summary) => summaryNumber(metric, summary))
		.filter((value): value is number => value !== null);
	return values.length < 2 ? null : values.at(-1)! - values.at(-2)!;
}

/** The `days` days ending on `toDate`. */
export function dateRange(toDate: string, days: number): { fromDate: string; toDate: string } {
	return { fromDate: dayFromNumber(dayNumber(toDate) - days + 1), toDate };
}

/** Moonlight for sleep, sun for the day's activity and ink for every other measurement. */
export function metricColor(category: HealthCategory | undefined): string {
	if (category === 'sleep') return 'var(--color-sleep)';
	return category === 'activity' ? 'var(--color-sun)' : 'var(--color-ink-2)';
}

/** Whether a metric is a daily total, drawn as bars from zero, rather than a level. */
export function drawsBars(aggregation: HealthMetric['aggregation']): boolean {
	return aggregation === 'sum' || aggregation === 'duration';
}

/** How often to read the connection while nothing is being imported. */
export const STATUS_POLL_INTERVAL_MS = 30_000;

/** Whether the background worker is importing, retrying or deleting, so its progress moves on. */
export function isWorking(status: string | undefined): boolean {
	return status === 'backfilling' || status === 'delayed' || status === 'deleting';
}

export function payloadPath(path: readonly string[], valueLabel: string): string {
	return path.length === 0 ? valueLabel : path.join(' · ');
}

export function payloadValue(value: null | boolean | number | string): string {
	if (value === null) return 'null';
	if (typeof value === 'boolean') return value ? 'true' : 'false';
	if (typeof value === 'number') return formatMetricNumber(value, null);
	return value;
}
