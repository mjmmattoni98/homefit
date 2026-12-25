import { dayNumber } from '#lib/days.js';
import type { ExerciseMode, ExerciseSession } from '#lib/server/workouts.js';

export const REP_MAX_TARGETS = [1, 3, 5, 8, 10, 12] as const;

export interface RepMaxEntry {
	reps: (typeof REP_MAX_TARGETS)[number];
	weight: number;
	startTime: number;
	exact: boolean;
}

export interface ExerciseProgressionSummary {
	sessions: number;
	last?: ExerciseSession;
	heaviest?: ExerciseSession;
	bestE1rm?: ExerciseSession;
	biggestVolume?: ExerciseSession;
	mostReps?: ExerciseSession;
	longestDistance?: ExerciseSession;
	fastestPaceMinPerKm?: { value: number; session: ExerciseSession };
	longestDuration?: ExerciseSession;
	bestRelativeE1rm?: { ratio: number; session: ExerciseSession; bodyweightKg: number };
	prCount: number;
	repMaxes: RepMaxEntry[];
}

const DAY_MS = 86_400_000;
const WEIGHT_LOOKBACK_DAYS = 45;
const WEIGHT_LOOKAHEAD_DAYS = 7;

/**
 * The scale weight recorded closest to the day of `startTime`, from 45 days before to 7 days after
 * it, since the first weigh-in may come slightly later. The earlier of two equally close ones wins.
 */
function findScaleWeight(
	startTime: number,
	weighIns: readonly { dayNumber: number; weightKg: number }[]
): number | null {
	const sessionDay = Math.floor(startTime / DAY_MS);
	let found: number | null = null;
	let closest = Infinity;
	for (const weighIn of weighIns) {
		const daysAfter = weighIn.dayNumber - sessionDay;
		if (daysAfter < -WEIGHT_LOOKBACK_DAYS || daysAfter > WEIGHT_LOOKAHEAD_DAYS) continue;
		if (Math.abs(daysAfter) < closest) {
			closest = Math.abs(daysAfter);
			found = weighIn.weightKg;
		}
	}
	return found;
}

/**
 * Builds the Best-at-Reps table for `1, 3, 5, 8, 10, 12` reps. A set of `>= N` reps also proves
 * the lifter lifted that weight for `N` reps (`exact: false` when only a higher-rep set exists at a
 * heavier weight).
 */
export function buildRepMaxLedger(sessions: readonly ExerciseSession[]): RepMaxEntry[] {
	return REP_MAX_TARGETS.flatMap((target) => {
		let best: RepMaxEntry | null = null;
		for (const session of sessions) {
			for (const entry of session.repMaxes) {
				if (entry.reps < target || entry.weight <= 0) continue;
				const exact = entry.reps === target;
				if (
					best === null ||
					entry.weight > best.weight ||
					(entry.weight === best.weight && exact && !best.exact)
				) {
					best = { reps: target, weight: entry.weight, startTime: session.startTime, exact };
				}
			}
		}
		return best === null ? [] : [best];
	});
}

export function summarizeExerciseProgression(
	sessions: readonly ExerciseSession[],
	/** One per day, oldest first. */
	scaleWeights: readonly { day: string; weightKg: number }[] = []
): ExerciseProgressionSummary {
	let heaviest: ExerciseSession | undefined;
	let bestE1rm: ExerciseSession | undefined;
	let biggestVolume: ExerciseSession | undefined;
	let mostReps: ExerciseSession | undefined;
	let longestDistance: ExerciseSession | undefined;
	let fastestPaceMinPerKm: { value: number; session: ExerciseSession } | undefined;
	let longestDuration: ExerciseSession | undefined;
	let bestRelativeE1rm:
		{ ratio: number; session: ExerciseSession; bodyweightKg: number } | undefined;

	let runningWeight = 0;
	let runningE1rm = 0;
	let runningVolume = 0;
	let runningReps = 0;
	let prCount = 0;

	// Parsed once: years of weigh-ins are searched for every session.
	const weighIns = scaleWeights.map(({ day, weightKg }) => ({
		dayNumber: dayNumber(day),
		weightKg
	}));

	for (const [index, session] of sessions.entries()) {
		const isFirst = index === 0;
		const isWeightPr = session.maxWeight > runningWeight && session.maxWeight > 0 && !isFirst;
		const isE1rmPr = session.e1rm > runningE1rm && session.e1rm > 0 && !isFirst;
		const isVolumePr = session.volume > runningVolume && session.volume > 0 && !isFirst;
		const isRepsPr = session.maxReps > runningReps && session.maxReps > 0 && !isFirst;

		if (session.maxWeight > runningWeight) {
			runningWeight = session.maxWeight;
			heaviest = session;
		}
		if (session.e1rm > runningE1rm) {
			runningE1rm = session.e1rm;
			bestE1rm = session;
		}
		if (session.volume > runningVolume) {
			runningVolume = session.volume;
			biggestVolume = session;
		}
		if (session.maxReps > runningReps) {
			runningReps = session.maxReps;
			mostReps = session;
		}
		if (session.distanceKm > (longestDistance?.distanceKm ?? 0)) {
			longestDistance = session;
		}
		if (session.distanceKm >= 0.2 && session.durationSeconds > 0) {
			const pace = session.durationSeconds / 60 / session.distanceKm;
			if (fastestPaceMinPerKm === undefined || pace < fastestPaceMinPerKm.value) {
				fastestPaceMinPerKm = { value: pace, session };
			}
		}
		if (session.durationSeconds > (longestDuration?.durationSeconds ?? 0)) {
			longestDuration = session;
		}

		const bodyweightKg = findScaleWeight(session.startTime, weighIns);
		const relativeE1rm =
			bodyweightKg !== null && bodyweightKg > 0 && session.e1rm > 0
				? session.e1rm / bodyweightKg
				: null;
		if (
			relativeE1rm !== null &&
			bodyweightKg !== null &&
			(bestRelativeE1rm === undefined || relativeE1rm > bestRelativeE1rm.ratio)
		) {
			bestRelativeE1rm = { ratio: relativeE1rm, session, bodyweightKg };
		}

		if (isWeightPr || isE1rmPr || isVolumePr || isRepsPr) prCount += 1;
	}

	return {
		sessions: sessions.length,
		last: sessions.at(-1),
		heaviest,
		bestE1rm,
		biggestVolume,
		mostReps,
		longestDistance,
		fastestPaceMinPerKm,
		longestDuration,
		bestRelativeE1rm,
		prCount,
		repMaxes: buildRepMaxLedger(sessions)
	};
}

export function formatPaceMinPerKm(paceMin: number): string {
	const totalSec = Math.round(paceMin * 60);
	const mins = Math.floor(totalSec / 60);
	const secs = totalSec % 60;
	return `${mins}:${String(secs).padStart(2, '0')} /km`;
}

function primaryValue(
	session: ExerciseSession,
	mode: ExerciseMode,
	weightedMetric: 'e1rm' | 'weight'
): number {
	switch (mode) {
		case 'weighted':
			return Number((weightedMetric === 'e1rm' ? session.e1rm : session.maxWeight).toFixed(1));
		case 'bodyweight':
			return session.maxReps;
		case 'cardio':
			// A session without a time has no pace; its distance still shows in the bars.
			return session.distanceKm > 0
				? Number((session.durationSeconds / 60 / session.distanceKm).toFixed(2))
				: 0;
		case 'duration':
			return Number((session.durationSeconds / 60).toFixed(1));
	}
}

/** The figure that shows progress for the exercise's mode, for every session that has one. */
export function primarySeriesForMode(
	sessions: readonly ExerciseSession[],
	mode: ExerciseMode,
	weightedMetric: 'e1rm' | 'weight'
): { date: Date; value: number }[] {
	return sessions.flatMap((session) => {
		const value = primaryValue(session, mode, weightedMetric);
		return value > 0 ? [{ date: new Date(session.startTime), value }] : [];
	});
}
