import type { HealthCategory } from '../../google-health/types';

export const CONNECTION_STATUSES = [
	'backfilling',
	'active',
	'delayed',
	'action_required',
	'disconnected',
	'deleting'
] as const;

export type ConnectionStatus = (typeof CONNECTION_STATUSES)[number];
export type SyncMode = 'backfill' | 'incremental';
export type SyncTrigger = 'oauth' | 'webhook' | 'manual' | 'reconciliation';
export type CursorStatus = 'queued' | 'running' | 'retry' | 'complete' | 'failed';
export type SyncRunStatus = 'running' | 'succeeded' | 'failed';
export type DeliveryStatus = 'queued' | 'complete' | 'rejected';

/** Statuses in which a connection may fetch data from Google. */
export const SYNCABLE_STATUSES: ReadonlySet<ConnectionStatus> = new Set([
	'backfilling',
	'active',
	'delayed'
]);

export type PlainObject = Record<string, unknown>;

export function isPlainObject(value: unknown): value is PlainObject {
	return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** A Google data point after validation and normalization, ready to be stored. */
export interface NormalizedHealthPoint {
	recordKey: string;
	googleDataPointName?: string;
	dataType: string;
	category: HealthCategory;
	recordTimestamp: number;
	startTime?: number;
	endTime?: number;
	localDate: string;
	physicalCoverageKey?: string;
	civilCoverageTime?: string;
	primaryValue?: number;
	primaryUnit?: string;
	sourcePlatform?: string;
	sourceApplication?: string;
	sourceDevice?: string;
	recordingMethod?: string;
	sourceFamily?: string;
	googleCreateTime?: number;
	googleUpdateTime?: number;
	payloadDigest: string;
	payloadJson: string;
}
