import { describe, expect, it } from 'vitest';
import type { ExerciseSession } from '#lib/server/workouts.js';
import {
	buildRepMaxLedger,
	formatPaceMinPerKm,
	primarySeriesForMode,
	summarizeExerciseProgression
} from './progression';

function session(
	day: string,
	maxWeight: number,
	reps: number,
	overrides: Partial<ExerciseSession> = {}
): ExerciseSession {
	const startTime = Date.parse(`${day}T18:00:00Z`);
	const e1rm = maxWeight > 0 ? maxWeight * (1 + reps / 30) : 0;
	return {
		workoutId: day,
		startTime,
		sets: 3,
		workingSets: 3,
		hardSets: 1,
		maxWeight,
		e1rm,
		volume: maxWeight * reps * 3,
		maxReps: reps,
		totalReps: reps * 3,
		distanceKm: 0,
		durationSeconds: 0,
		repMaxes: maxWeight > 0 ? [{ reps, weight: maxWeight }] : [],
		...overrides
	};
}

describe('progression analytics', () => {
	it('leaves cardio sessions without a time out of the pace', () => {
		const run = (day: string, distanceKm: number, minutes: number) =>
			session(day, 0, 0, { distanceKm, durationSeconds: minutes * 60 });
		expect(
			primarySeriesForMode(
				[run('2026-10-01', 5, 25), run('2026-10-03', 10, 0), run('2026-10-05', 0, 30)],
				'cardio',
				'e1rm'
			).map((point) => point.value)
		).toEqual([5]);
	});

	it('builds best-at-reps ledger and flags PR sessions after the baseline session', () => {
		const sessions = [
			session('2026-10-01', 80, 8),
			session('2026-10-08', 90, 5),
			session('2026-10-15', 100, 3)
		];
		const weights = [{ day: '2026-10-14', weightKg: 80 }];
		const summary = summarizeExerciseProgression(sessions, weights);

		expect(summary.heaviest?.maxWeight).toBe(100);
		expect(summary.prCount).toBe(2);
		expect(summary.bestRelativeE1rm?.ratio).toBeCloseTo((100 * (1 + 3 / 30)) / 80);

		const ledger = buildRepMaxLedger(sessions);
		expect(ledger.find((r) => r.reps === 1)?.weight).toBe(100);
		expect(ledger.find((r) => r.reps === 3)).toMatchObject({ weight: 100, exact: true });
		expect(ledger.find((r) => r.reps === 5)).toMatchObject({ weight: 90, exact: true });
		expect(ledger.find((r) => r.reps === 8)).toMatchObject({ weight: 80, exact: true });
	});

	it('formats pace', () => {
		expect(formatPaceMinPerKm(5.25)).toBe('5:15 /km');
	});

	it.each([
		['up to 45 days before', '2026-08-31', 80],
		['more than 45 days before', '2026-08-30', undefined],
		['up to 7 days after', '2026-10-22', 80],
		['more than 7 days after', '2026-10-23', undefined]
	])('rates strength by a weigh-in %s the session', (_, day, bodyweightKg) => {
		const summary = summarizeExerciseProgression(
			[session('2026-10-15', 100, 5)],
			[{ day, weightKg: 80 }]
		);
		expect(summary.bestRelativeE1rm?.bodyweightKg).toBe(bodyweightKg);
	});

	it('uses the closest weigh-in, and the earlier of two equally close ones', () => {
		const bodyweight = (weights: { day: string; weightKg: number }[]) =>
			summarizeExerciseProgression([session('2026-10-15', 100, 5)], weights).bestRelativeE1rm
				?.bodyweightKg;
		const weights = [
			{ day: '2026-10-05', weightKg: 78 },
			{ day: '2026-10-13', weightKg: 79 },
			{ day: '2026-10-17', weightKg: 81 }
		];
		expect(bodyweight(weights)).toBe(79);
		expect(bodyweight([...weights.slice(0, 2), { day: '2026-10-16', weightKg: 82 }])).toBe(82);
	});
});
