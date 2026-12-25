/**
 * Pairs Sleep Cycle nights with Google Health sleep sessions to compare how each source measures
 * the same nights — without summing overlapping records.
 */
import type { GoogleSleepNight, SleepNight } from '#lib/server/sleep.js';
import { dayFromNumber, dayNumber } from '#lib/days.js';
import { mean } from '#lib/stats.js';

/** Shorter sleeps are naps or incomplete nights and stay out of nightly source comparisons. */
const MIN_MAIN_SLEEP_SECONDS = 3 * 3600;
const DAY_MINUTES = 24 * 60;
const ROLLOVER_HOUR = 18;

// Creating an Intl formatter is far slower than using one, and sleep calculations inspect every
// bedtime and wake-up on the dashboard, so one formatter is reused per time zone.
const eveningTimeFormatters = new Map<string, Intl.DateTimeFormat>();

function eveningTimeFormatter(timeZone: string): Intl.DateTimeFormat {
	let formatter = eveningTimeFormatters.get(timeZone);
	if (formatter === undefined) {
		formatter = new Intl.DateTimeFormat('en-GB', {
			timeZone,
			hour: '2-digit',
			minute: '2-digit',
			hourCycle: 'h23'
		});
		if (eveningTimeFormatters.size < 1_000) eveningTimeFormatters.set(timeZone, formatter);
	}
	return formatter;
}

export type SleepSourceMetric = 'asleep' | 'inBed' | 'efficiency' | 'timing';

/** What one source measured on a night. */
export interface SourceNight {
	asleepMin: number;
	inBedMin: number;
	/** Share of the time in bed spent asleep (0–100), or null without time in bed. */
	efficiency: number | null;
	/** Bedtime and wake-up in continuous evening minutes (18:00 = 0, 00:00 = 360, 08:00 = 840). */
	bedMinute: number;
	wakeMinute: number;
}

export interface PairedSleepNight {
	night: string;
	sleepCycle: SourceNight | null;
	googleHealth: SourceNight | null;
}

export interface SleepSourcesSummary {
	availability: {
		sleepCycle: { nights: number; latestNight: string | null };
		googleHealth: { nights: number; latestNight: string | null };
	};
	/** Every night inside the range that has at least one main sleep source, oldest first. */
	points: PairedSleepNight[];
	/** Nights recorded by both Sleep Cycle and Google Health inside the range. */
	sharedNights: number;
	sleepCycleOnlyNights: number;
	googleOnlyNights: number;
	/** Mean minutes asleep across shared nights. */
	meanSleepCycleAsleepMin: number | null;
	meanGoogleAsleepMin: number | null;
	/** Mean Sleep Cycle minus Google Health minutes asleep across shared nights. */
	asleepDeltaMin: number | null;
	/** Mean absolute difference in minutes asleep across shared nights. */
	asleepMeanAbsDiffMin: number | null;
	/** Mean Sleep Cycle minus Google Health bedtime offset in minutes (+ = Sleep Cycle later). */
	bedtimeOffsetMin: number | null;
	/** Mean Sleep Cycle minus Google Health wake-up offset in minutes (+ = Sleep Cycle later). */
	wakeOffsetMin: number | null;
	/** Mean Google Health stage breakdown across Google nights with stage data (in minutes). */
	googleStages: {
		deepMin: number;
		lightMin: number;
		remMin: number;
		awakeMin: number;
	} | null;
}

/**
 * Clock minute relative to 18:00 local time (18:00 -> 0, 23:30 -> 330, 00:30 -> 390, 07:30 -> 810)
 * so bedtimes before and after midnight sit on one continuous scale without wrapping at 00:00.
 */
export function eveningOffsetMinutes(epochMs: number, timeZone: string): number {
	const formatted = eveningTimeFormatter(timeZone).format(epochMs);
	const colon = formatted.indexOf(':');
	const hour = Number(formatted.slice(0, colon)) % 24;
	const minute = Number(formatted.slice(colon + 1));
	const total = hour * 60 + minute;
	return total >= ROLLOVER_HOUR * 60
		? total - ROLLOVER_HOUR * 60
		: total + (24 - ROLLOVER_HOUR) * 60;
}

/** Formats an `eveningOffsetMinutes` value back as `HH:MM` (24-hour clock). */
export function formatEveningMinute(offsetMinutes: number): string {
	const wrapped =
		(((Math.round(offsetMinutes) + ROLLOVER_HOUR * 60) % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;
	const hours = Math.floor(wrapped / 60);
	const minutes = wrapped % 60;
	return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

/**
 * Axis for bedtimes and wake times as `eveningOffsetMinutes`: whole hours covering at least 22:00
 * to 09:00, with a tick every three hours, or every four when it covers more than twelve.
 */
export function eveningAxis(bedMinutes: readonly number[], wakeMinutes: readonly number[]) {
	const hour = (time: number) => (time - ROLLOVER_HOUR) * 60;
	const min = Math.floor(Math.min(hour(22), ...bedMinutes) / 60) * 60;
	const max = Math.max(min + 360, Math.ceil(Math.max(hour(24 + 9), ...wakeMinutes) / 60) * 60);
	const interval = max - min > 12 * 60 ? 240 : 180;
	const ticks: number[] = [];
	for (let minute = min; minute <= max; minute += interval) ticks.push(minute);
	return { min, max, ticks };
}

function overlapSeconds(startA: number, endA: number, startB: number, endB: number): number {
	return Math.max(0, Math.min(endA, endB) - Math.max(startA, startB)) / 1000;
}

function measure(
	night: Pick<SleepNight, 'timeAsleepSeconds' | 'timeInBedSeconds'>,
	start: number,
	end: number,
	timeZone: string
): SourceNight {
	const bedMinute = eveningOffsetMinutes(start, timeZone);
	const wakeMinute = eveningOffsetMinutes(end, timeZone);
	return {
		asleepMin: night.timeAsleepSeconds / 60,
		inBedMin: night.timeInBedSeconds / 60,
		efficiency:
			night.timeInBedSeconds > 0 ? (night.timeAsleepSeconds / night.timeInBedSeconds) * 100 : null,
		bedMinute,
		wakeMinute: wakeMinute < bedMinute ? wakeMinute + DAY_MINUTES : wakeMinute
	};
}

/**
 * Pairs main Sleep Cycle nights and main Google Health sleep sessions within `[from, to]`.
 * Sessions first match by physical time overlap (>= 60 min) so midnight boundary differences never
 * split the same night into two rows, and fall back to the shared 5 AM `night` key.
 */
export function compareSleepSources(
	sleepCycleNights: readonly SleepNight[],
	googleNights: readonly GoogleSleepNight[],
	timeZone: string,
	from?: string,
	to?: string
): SleepSourcesSummary {
	const inRange = (night: string) =>
		(from === undefined || night >= from) && (to === undefined || night <= to);

	// Keep the longest main sleep per night for each source independently.
	const scByNight = new Map<string, SleepNight>();
	for (const night of sleepCycleNights) {
		if (night.timeAsleepSeconds < MIN_MAIN_SLEEP_SECONDS || !inRange(night.night)) continue;
		const existing = scByNight.get(night.night);
		if (!existing || night.timeAsleepSeconds > existing.timeAsleepSeconds) {
			scByNight.set(night.night, night);
		}
	}

	const ghMain = googleNights.filter(
		(g) =>
			Math.max(g.timeAsleepSeconds, g.timeInBedSeconds) >= MIN_MAIN_SLEEP_SECONDS &&
			inRange(g.night)
	);
	const ghByNight = new Map<string, GoogleSleepNight>();
	for (const g of ghMain) {
		const existing = ghByNight.get(g.night);
		if (!existing || g.timeAsleepSeconds > existing.timeAsleepSeconds) {
			ghByNight.set(g.night, g);
		}
	}

	const unmatched = new Map(ghByNight);
	const pairs: { night: string; sc: SleepNight | null; gh: GoogleSleepNight | null }[] = [];

	for (const [night, sc] of scByNight) {
		let match: GoogleSleepNight | undefined;
		let longest = 0;
		// Sleeps that overlap begin less than a day apart, so their dates are at most one apart.
		for (const offset of [-1, 0, 1]) {
			const gh = unmatched.get(dayFromNumber(dayNumber(night) + offset));
			if (gh === undefined) continue;
			const overlap = overlapSeconds(sc.wentToBed, sc.wokeUp, gh.startTime, gh.endTime);
			if (overlap >= 3600 && overlap > longest) {
				longest = overlap;
				match = gh;
			}
		}
		match ??= unmatched.get(night);
		if (match !== undefined) unmatched.delete(match.night);
		pairs.push({ night, sc, gh: match ?? null });
	}
	for (const [night, gh] of unmatched) pairs.push({ night, sc: null, gh });

	pairs.sort((a, b) => (a.night < b.night ? -1 : a.night > b.night ? 1 : 0));

	const points: PairedSleepNight[] = pairs.map(({ night, sc, gh }) => ({
		night,
		sleepCycle: sc && measure(sc, sc.wentToBed, sc.wokeUp, timeZone),
		googleHealth: gh && measure(gh, gh.startTime, gh.endTime, timeZone)
	}));

	const shared = pairs.flatMap(({ sc, gh }) => (sc && gh ? [{ sc, gh }] : []));
	const asleepDeltas = shared.map(
		({ sc, gh }) => sc.timeAsleepSeconds / 60 - gh.timeAsleepSeconds / 60
	);

	const withStages = pairs.flatMap(({ gh }) =>
		gh?.deepSeconds !== undefined || gh?.lightSeconds !== undefined || gh?.remSeconds !== undefined
			? [gh]
			: []
	);

	const googleStages =
		withStages.length === 0
			? null
			: {
					deepMin: (mean(withStages.map((g) => g.deepSeconds ?? 0)) ?? 0) / 60,
					lightMin: (mean(withStages.map((g) => g.lightSeconds ?? 0)) ?? 0) / 60,
					remMin: (mean(withStages.map((g) => g.remSeconds ?? 0)) ?? 0) / 60,
					awakeMin: (mean(withStages.map((g) => g.awakeSeconds ?? 0)) ?? 0) / 60
				};

	const latestNight = (nights: readonly { night: string }[]) =>
		nights.reduce<string | null>(
			(latest, entry) => (latest === null || entry.night > latest ? entry.night : latest),
			null
		);
	return {
		availability: {
			sleepCycle: { nights: scByNight.size, latestNight: latestNight(sleepCycleNights) },
			googleHealth: { nights: ghByNight.size, latestNight: latestNight(googleNights) }
		},
		points,
		sharedNights: shared.length,
		sleepCycleOnlyNights: scByNight.size - shared.length,
		googleOnlyNights: ghByNight.size - shared.length,
		meanSleepCycleAsleepMin: mean(shared.map(({ sc }) => sc.timeAsleepSeconds / 60)),
		meanGoogleAsleepMin: mean(shared.map(({ gh }) => gh.timeAsleepSeconds / 60)),
		asleepDeltaMin: mean(asleepDeltas),
		asleepMeanAbsDiffMin: mean(asleepDeltas.map((d) => Math.abs(d))),
		bedtimeOffsetMin: mean(shared.map(({ sc, gh }) => (sc.wentToBed - gh.startTime) / 60_000)),
		wakeOffsetMin: mean(shared.map(({ sc, gh }) => (sc.wokeUp - gh.endTime) / 60_000)),
		googleStages
	};
}
