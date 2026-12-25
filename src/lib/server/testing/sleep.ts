import type { ParsedSleepRecord } from '#lib/csv/sleep-schema.js';
import type { sleepRecord } from '../db/schema';

/** A valid Sleep Cycle night of 8 hours in bed that ends at `wokeUp`. */
export function night(
	wokeUp: number,
	overrides: Partial<ParsedSleepRecord> = {}
): ParsedSleepRecord {
	return {
		wentToBed: wokeUp - 8 * 3600_000,
		wokeUp,
		sleepQuality: 80,
		timeInBedSeconds: 8 * 3600,
		timeAsleepSeconds: 7 * 3600,
		asleepAfterSeconds: 600,
		didSnore: false,
		snoreTimeSeconds: 0,
		notes: ['Coffee'],
		...overrides
	};
}

/** The same night as a table row, for specs that insert it without the importer. */
export function nightRow(
	userId: string,
	wokeUp: string,
	overrides: Partial<typeof sleepRecord.$inferInsert> = {}
): typeof sleepRecord.$inferInsert {
	const { wentToBed, ...values } = night(Date.parse(wokeUp));
	return {
		...values,
		userId,
		wentToBed: new Date(wentToBed),
		wokeUp: new Date(wokeUp),
		...overrides
	};
}
