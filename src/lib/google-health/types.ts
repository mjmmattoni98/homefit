// Shared by the server and the browser. Kept apart from view.ts, which loads the translations.
export const HEALTH_CATEGORIES = [
	'activity',
	'vitals',
	'sleep',
	'body',
	'nutrition',
	'other'
] as const;

export type HealthCategory = (typeof HEALTH_CATEGORIES)[number];
export type MetricRecordKind = 'sample' | 'interval' | 'daily' | 'session' | 'reference';
export type MetricAggregation = 'sum' | 'average' | 'latest' | 'duration';

export interface MetricMetadata {
	sourceLabel: 'Google Health';
	dataType: string;
	category: HealthCategory;
	recordKind: MetricRecordKind | null;
	aggregation: MetricAggregation | null;
	primaryUnit: string | null;
}

export interface HealthSummary {
	localDate: string;
	count: number;
	latestValue: number | null;
	latestTimestamp: number | null;
	sum: number | null;
	average: number | null;
	min: number | null;
	max: number | null;
	durationSeconds: number | null;
}

export interface HealthMetric extends MetricMetadata {
	latestSummary: HealthSummary;
	trend?: HealthSummary[];
}
