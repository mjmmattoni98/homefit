import { isDeepStrictEqual } from 'node:util';
import { and, desc, eq, getTableColumns, gte, inArray, isNotNull, lt, lte, sql } from 'drizzle-orm';
import type { ParsedSleepRecord } from '#lib/csv/sleep-schema.js';
import type { Database } from './db/types';
import { healthDataPoint, sleepRecord } from './db/schema';

/** A night as the dashboard uses it: only the fields its statistics and charts read. */
export interface SleepNight extends Pick<
	ParsedSleepRecord,
	'wokeUp' | 'sleepQuality' | 'timeInBedSeconds' | 'timeAsleepSeconds' | 'notes'
> {
	/**
	 * Local date (`YYYY-MM-DD`) of the evening the night began. Bedtimes before 5 AM belong to the
	 * previous evening, so a late night still pairs with that day's workout.
	 */
	night: string;
	wentToBed?: number;
	asleepAfterSeconds?: number;
	regularity?: number;
	snoreTimeSeconds?: number;
	movementsPerHour?: number;
	city?: string;
}

/** Inclusive local dates (`YYYY-MM-DD`) of the evening a night began. */
export interface NightRange {
	from: string;
	to: string;
}

/** A sleep session imported from Google Health, dated by the same 5 AM evening rule. */
export interface GoogleSleepNight {
	night: string;
	startTime: number;
	endTime: number;
	timeInBedSeconds: number;
	timeAsleepSeconds: number;
	awakeSeconds?: number;
	deepSeconds?: number;
	lightSeconds?: number;
	remSeconds?: number;
}

const MAX_LISTED_RECORDS = 10_000;
/** Timestamp bounds wide enough to cover the evening-date window in any offset, for the index. */
function indexedNightBounds(timeZone: string, range: NightRange) {
	return {
		start: sql`(${range.from}::timestamp at time zone ${timeZone}::text) - interval '2 days'`,
		end: sql`(${range.to}::timestamp at time zone ${timeZone}::text) + interval '3 days'`
	};
}

const SLEEP_UPSERT_SET = Object.fromEntries(
	Object.entries(getTableColumns(sleepRecord))
		.filter(([key]) => key !== 'id' && key !== 'userId' && key !== 'wokeUp' && key !== 'createdAt')
		.map(([key, column]) => [key, sql.raw(`excluded."${column.name}"`)])
);

type SleepValues = Omit<typeof sleepRecord.$inferInsert, 'id' | 'createdAt'>;

/**
 * Imports Sleep Cycle records. A night is identified by its wake-up time per user, so the same
 * export can be imported repeatedly: unchanged nights are skipped and edited ones are updated.
 * `withImportTimeZone` holds the lock that keeps two imports of one user apart.
 */
export async function importSleepRecords(
	db: Database,
	userId: string,
	records: readonly ParsedSleepRecord[]
): Promise<{ imported: number; updated: number; skipped: number }> {
	return db.transaction(async (tx) => {
		const result = { imported: 0, updated: 0, skipped: 0 };
		if (records.length === 0) return result;
		const stored = await tx
			.select()
			.from(sleepRecord)
			.where(
				and(
					eq(sleepRecord.userId, userId),
					inArray(
						sleepRecord.wokeUp,
						records.map((r) => new Date(r.wokeUp))
					)
				)
			);
		const byWake = new Map<number, SleepValues>(
			stored.map(({ id: _id, createdAt: _createdAt, ...row }) => [row.wokeUp.getTime(), row])
		);
		const writes = new Map<number, SleepValues>();
		for (const record of records) {
			const values: SleepValues = {
				...record,
				userId,
				wentToBed: new Date(record.wentToBed),
				wokeUp: new Date(record.wokeUp),
				regularity: record.regularity ?? null,
				steps: record.steps ?? null,
				weatherTempC: record.weatherTempC ?? null,
				weatherType: record.weatherType ?? null,
				city: record.city ?? null,
				movementsPerHour: record.movementsPerHour ?? null,
				mood: record.mood ?? null
			};
			const existing = byWake.get(record.wokeUp);
			if (existing === undefined) {
				writes.set(record.wokeUp, values);
				result.imported++;
			} else if (isDeepStrictEqual(values, existing)) {
				result.skipped++;
				continue;
			} else {
				writes.set(record.wokeUp, values);
				result.updated++;
			}
			byWake.set(record.wokeUp, values);
		}
		if (writes.size > 0) {
			await tx
				.insert(sleepRecord)
				.values([...writes.values()])
				.onConflictDoUpdate({
					target: [sleepRecord.userId, sleepRecord.wokeUp],
					set: SLEEP_UPSERT_SET
				});
		}
		return result;
	});
}

/**
 * Lists the user's most recent nights, oldest first, dated in `timeZone`. Only the columns the
 * dashboard reads are selected, since every night is sent to the browser.
 */
export async function listNights(
	db: Database,
	userId: string,
	timeZone: string,
	range?: NightRange
): Promise<SleepNight[]> {
	const night = sql<string>`to_char((${sleepRecord.wentToBed} at time zone ${timeZone}::text) - interval '5 hours', 'YYYY-MM-DD')`;
	const bounds = range === undefined ? undefined : indexedNightBounds(timeZone, range);
	const rows = await db
		.select({
			night,
			wentToBed: sleepRecord.wentToBed,
			wokeUp: sleepRecord.wokeUp,
			sleepQuality: sleepRecord.sleepQuality,
			timeInBedSeconds: sleepRecord.timeInBedSeconds,
			timeAsleepSeconds: sleepRecord.timeAsleepSeconds,
			asleepAfterSeconds: sleepRecord.asleepAfterSeconds,
			regularity: sleepRecord.regularity,
			snoreTimeSeconds: sleepRecord.snoreTimeSeconds,
			movementsPerHour: sleepRecord.movementsPerHour,
			city: sleepRecord.city,
			notes: sleepRecord.notes
		})
		.from(sleepRecord)
		.where(
			and(
				eq(sleepRecord.userId, userId),
				bounds === undefined ? undefined : gte(sleepRecord.wokeUp, bounds.start),
				bounds === undefined ? undefined : lt(sleepRecord.wokeUp, bounds.end),
				range === undefined ? undefined : gte(night, range.from),
				range === undefined ? undefined : lte(night, range.to)
			)
		)
		.orderBy(desc(sleepRecord.wokeUp))
		.limit(MAX_LISTED_RECORDS);
	return rows.reverse().map((row) => ({
		night: row.night,
		wentToBed: row.wentToBed.getTime(),
		wokeUp: row.wokeUp.getTime(),
		sleepQuality: row.sleepQuality,
		timeInBedSeconds: row.timeInBedSeconds,
		timeAsleepSeconds: row.timeAsleepSeconds,
		asleepAfterSeconds: row.asleepAfterSeconds,
		regularity: row.regularity ?? undefined,
		snoreTimeSeconds: row.snoreTimeSeconds,
		movementsPerHour: row.movementsPerHour ?? undefined,
		city: row.city ?? undefined,
		notes: row.notes
	}));
}

/**
 * Lists sleep sessions imported from Google Health, oldest first, dated by the same 5 AM evening
 * rule as Sleep Cycle so overlapping nights align even when one source starts just before midnight
 * and the other just after. Stage totals come from columns filled at import, not the JSON payload.
 */
export async function listGoogleSleepNights(
	db: Database,
	userId: string,
	timeZone: string,
	range?: NightRange
): Promise<GoogleSleepNight[]> {
	const night = sql<string>`to_char((${healthDataPoint.recordTimestamp} at time zone ${timeZone}::text) - interval '5 hours', 'YYYY-MM-DD')`;
	const bounds = range === undefined ? undefined : indexedNightBounds(timeZone, range);
	const rows = await db
		.select({
			night,
			startTime: healthDataPoint.recordTimestamp,
			endTime: healthDataPoint.endTime,
			primaryValue: healthDataPoint.primaryValue,
			sleepInBedSeconds: healthDataPoint.sleepInBedSeconds,
			sleepAwakeSeconds: healthDataPoint.sleepAwakeSeconds,
			sleepDeepSeconds: healthDataPoint.sleepDeepSeconds,
			sleepLightSeconds: healthDataPoint.sleepLightSeconds,
			sleepRemSeconds: healthDataPoint.sleepRemSeconds
		})
		.from(healthDataPoint)
		.where(
			and(
				eq(healthDataPoint.userId, userId),
				eq(healthDataPoint.dataType, 'sleep'),
				isNotNull(healthDataPoint.endTime),
				bounds === undefined ? undefined : gte(healthDataPoint.recordTimestamp, bounds.start),
				bounds === undefined ? undefined : lt(healthDataPoint.recordTimestamp, bounds.end),
				range === undefined ? undefined : gte(night, range.from),
				range === undefined ? undefined : lte(night, range.to)
			)
		)
		.orderBy(desc(healthDataPoint.recordTimestamp))
		.limit(MAX_LISTED_RECORDS);

	return rows.reverse().flatMap((row) => {
		const startTime = row.startTime.getTime();
		const endTime = row.endTime!.getTime();
		const spanSeconds = Math.max(0, (endTime - startTime) / 1000);
		const timeInBedSeconds =
			row.sleepInBedSeconds !== null && row.sleepInBedSeconds > 0
				? row.sleepInBedSeconds
				: spanSeconds;
		const asleepFromMinutes =
			row.primaryValue !== null && row.primaryValue > 0 ? row.primaryValue * 60 : null;
		const timeAsleepSeconds =
			asleepFromMinutes ??
			(row.sleepAwakeSeconds !== null && timeInBedSeconds > row.sleepAwakeSeconds
				? timeInBedSeconds - row.sleepAwakeSeconds
				: spanSeconds);
		if (timeAsleepSeconds <= 0 && timeInBedSeconds <= 0) return [];
		return [
			{
				night: row.night,
				startTime,
				endTime,
				timeInBedSeconds: Math.max(timeInBedSeconds, timeAsleepSeconds),
				timeAsleepSeconds,
				awakeSeconds: row.sleepAwakeSeconds ?? undefined,
				deepSeconds: row.sleepDeepSeconds ?? undefined,
				lightSeconds: row.sleepLightSeconds ?? undefined,
				remSeconds: row.sleepRemSeconds ?? undefined
			}
		];
	});
}

export async function removeAllSleepRecords(db: Database, userId: string): Promise<void> {
	await db.delete(sleepRecord).where(eq(sleepRecord.userId, userId));
}
