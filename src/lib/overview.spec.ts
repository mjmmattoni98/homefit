import { describe, expect, it } from 'vitest';
import { dayFromNumber, dayNumber } from '#lib/days.js';
import type { SleepNight } from '#lib/server/sleep.js';
import type { TrainingDay, WorkoutSummary } from '#lib/server/workouts.js';
import {
	chartGranularity,
	chartPoints,
	mainNights,
	periodDays,
	qualityBand,
	recordsByDay,
	rollingQuality,
	sleepFactors,
	sleepReadiness,
	summarizeCircadian,
	summarizePeriod,
	summarizeVitals,
	workloadRatio,
	workoutNights,
	workoutTimingImpact
} from './overview';

const HOUR = 3600;

function night(
	day: string,
	quality: number,
	asleepHours = 7,
	notes: string[] = [],
	overrides: Partial<SleepNight> = {}
): SleepNight {
	const wokeUp = Date.parse(`${day}T06:00:00Z`) + 86_400_000;
	return {
		night: day,
		wentToBed: wokeUp - (asleepHours + 1) * HOUR * 1000,
		wokeUp,
		sleepQuality: quality,
		timeAsleepSeconds: asleepHours * HOUR,
		timeInBedSeconds: (asleepHours + 1) * HOUR,
		asleepAfterSeconds: 600,
		snoreTimeSeconds: 0,
		notes,
		...overrides
	};
}

function training(
	day: string,
	volume: number,
	workouts = 1,
	overrides: Partial<TrainingDay> = {}
): TrainingDay {
	return {
		day,
		workouts,
		volume,
		workingSets: 10,
		hardSets: 0,
		latestEndTime: Date.parse(`${day}T12:00:00Z`),
		...overrides
	};
}

describe('mainNights and recordsByDay', () => {
	it('leaves out naps and keeps the longest sleep of a day', () => {
		const nap = night('2026-10-01', 90, 1);
		const short = night('2026-10-02', 60, 5);
		const long = night('2026-10-02', 80, 8);
		expect(mainNights([nap, short])).toEqual([short]);

		const records = recordsByDay([nap, short, long], [training('2026-10-03', 100)]);
		expect([...records.keys()].sort()).toEqual(['2026-10-02', '2026-10-03']);
		expect(records.get('2026-10-02')?.night).toBe(long);
		expect(records.get('2026-10-03')?.training?.volume).toBe(100);
	});
});

describe('periodDays', () => {
	const records = recordsByDay([night('2026-09-15', 70)], [training('2026-09-10', 1)]);

	it('ends a fixed period today', () => {
		expect(periodDays(records, '2026-10-28', 7)).toEqual({ from: '2026-10-22', to: '2026-10-28' });
	});

	it('starts every record at the oldest one', () => {
		expect(periodDays(records, '2026-10-28', 'all')).toEqual({
			from: '2026-09-10',
			to: '2026-10-28'
		});
	});
});

describe('summarizePeriod', () => {
	// The last 7 days end on 2026-10-28; the 7 before them end on 2026-10-21.
	const nights = [
		night('2026-10-15', 60, 6),
		night('2026-10-20', 70, 6),
		night('2026-10-25', 80, 7),
		night('2026-10-27', 90, 8)
	];
	const days = [
		training('2026-10-16', 1000),
		training('2026-10-24', 1500, 2),
		training('2026-10-26', 1000)
	];
	const records = recordsByDay(nights, days);

	it('averages the period and compares it with the one before', () => {
		const summary = summarizePeriod(records, '2026-10-28', 7);
		expect(summary.comparable).toBe(true);
		expect(summary.nights).toHaveLength(2);
		expect(summary.quality).toBe(85);
		expect(summary.qualityChange).toBe(20);
		expect(summary.asleep).toBe(7.5 * HOUR);
		expect(summary.asleepChange).toBeCloseTo(0.25);
		expect(summary.inBed).toBe(8.5 * HOUR);
		expect(summary.efficiency).toBeCloseTo(((7 / 8 + 8 / 9) / 2) * 100);
		expect(summary.workouts).toBe(3);
		expect(summary.workoutsChange).toBe(2);
		expect(summary.trainingDays).toBe(2);
		expect(summary.volume).toBe(2500);
		expect(summary.volumeChange).toBe(1.5);
	});

	it('does not compare when the records start inside the previous period', () => {
		const summary = summarizePeriod(records, '2026-10-28', 30);
		expect(summary.comparable).toBe(false);
		expect(summary.quality).toBe(75);
		expect(summary.qualityChange).toBeNull();
		expect(summary.asleepChange).toBeNull();
		expect(summary.efficiencyChange).toBeNull();
		expect(summary.workoutsChange).toBeNull();
		expect(summary.volumeChange).toBeNull();
	});

	it('covers every record without a comparison for all', () => {
		const summary = summarizePeriod(records, '2026-10-28', 'all');
		expect(summary.from).toBe('2026-10-15');
		expect(summary.comparable).toBe(false);
		expect(summary.nights).toHaveLength(4);
		expect(summary.volume).toBe(3500);
	});

	it('reports no averages for a period without nights', () => {
		const summary = summarizePeriod(recordsByDay([], []), '2026-10-28', 30);
		expect(summary.quality).toBeNull();
		expect(summary.asleep).toBeNull();
		expect(summary.efficiency).toBeNull();
		expect(summary.workouts).toBe(0);
	});
});

describe('workloadRatio', () => {
	it('computes 7-day acute load against 28-day weekly baseline', () => {
		const records = recordsByDay(
			[],
			[
				training('2026-10-01', 2000),
				training('2026-10-08', 2000),
				training('2026-10-15', 2000),
				training('2026-10-24', 3000)
			]
		);
		// Total 28d = 9000 -> weekly baseline = 2250; acute 7d = 3000 -> ACWR = 3000 / 2250 = 1.333...
		expect(workloadRatio(records, '2026-10-28')).toBeCloseTo(3000 / 2250);
	});

	it.each([14, 20, 27, 28, 40])('is 1 for steady training with %i days of history', (days) => {
		const end = Date.parse('2026-10-28T00:00:00Z');
		const steady = Array.from({ length: days }, (_, index) =>
			training(new Date(end - index * 86_400_000).toISOString().slice(0, 10), 1000)
		);
		expect(workloadRatio(recordsByDay([], steady), '2026-10-28')).toBeCloseTo(1);
	});
});

describe('chartGranularity', () => {
	it('uses days up to 90 days, weeks up to two years and months beyond', () => {
		expect(chartGranularity('2026-07-31', '2026-10-28')).toBe('day');
		expect(chartGranularity('2026-07-30', '2026-10-28')).toBe('week');
		expect(chartGranularity('2024-11-01', '2026-10-28')).toBe('week');
		expect(chartGranularity('2024-10-01', '2026-10-28')).toBe('month');
	});
});

describe('chartPoints', () => {
	const records = recordsByDay(
		[night('2026-10-19', 60), night('2026-10-21', 80), night('2026-10-26', 90)],
		[training('2026-10-20', 500), training('2026-10-22', 700, 2)]
	);

	it('has a point for every day, with a rolling 7-day average', () => {
		const points = chartPoints(records, '2026-10-20', '2026-10-22', 'day');
		expect(points.map((point) => point.from)).toEqual(['2026-10-20', '2026-10-21', '2026-10-22']);
		expect(points[0]).toMatchObject({ quality: null, trend: 60, workouts: 1, volume: 500 });
		expect(points[1]).toMatchObject({ quality: 80, trend: 70, asleep: 7 * HOUR, volume: 0 });
		expect(points[2]).toMatchObject({ quality: null, trend: 70, workouts: 2 });
	});

	it('gives each point the workload ratio of its last day, so the last one is the headline figure', () => {
		const loaded = recordsByDay(
			[],
			['2026-10-01', '2026-10-10', '2026-10-20', '2026-10-27'].map((day) => training(day, 1000))
		);
		const points = chartPoints(loaded, '2026-10-20', '2026-10-28', 'day');
		expect(points.map((point) => point.workloadRatio)).toEqual(
			points.map((point) => workloadRatio(loaded, point.to))
		);
		// A rest day keeps a ratio; it does not drop to zero as the day's volume does.
		expect(points.at(-1)).toMatchObject({ volume: 0 });
		expect(points.at(-1)?.workloadRatio).toBe(summarizePeriod(loaded, '2026-10-28', 7).acwr);
		expect(points.at(-1)?.workloadRatio).toBeGreaterThan(0);
	});

	it('groups days into Monday-based weeks', () => {
		// 2026-10-19 and 2026-10-26 are Mondays.
		const points = chartPoints(records, '2026-10-18', '2026-10-27', 'week');
		expect(points.map((point) => [point.from, point.to])).toEqual([
			['2026-10-18', '2026-10-18'],
			['2026-10-19', '2026-10-25'],
			['2026-10-26', '2026-10-27']
		]);
		expect(points[1]).toMatchObject({ quality: 70, workouts: 3, volume: 1200 });
		expect(points[2]).toMatchObject({ quality: 90, trend: 230 / 3 });
	});

	it('groups days into calendar months', () => {
		const points = chartPoints(records, '2026-09-30', '2026-10-27', 'month');
		expect(points.map((point) => point.from)).toEqual(['2026-09-30', '2026-10-01']);
		expect(points[1].quality).toBeCloseTo(230 / 3);
	});
});

describe('rollingQuality', () => {
	it('averages the nights of the window ending on the day', () => {
		const records = recordsByDay([night('2026-10-01', 50), night('2026-10-07', 70)], []);
		expect(rollingQuality(records, '2026-10-07', 7)).toBe(60);
		expect(rollingQuality(records, '2026-10-08', 7)).toBe(70);
		expect(rollingQuality(records, '2026-10-20', 7)).toBeNull();
	});
});

describe('sleepFactors', () => {
	it('compares sufficiently sized groups and ranks uncompared factors last', () => {
		const nights: SleepNight[] = [];
		const days: TrainingDay[] = [];
		for (let i = 1; i <= 24; i++) {
			const day = `2026-09-${String(i).padStart(2, '0')}`;
			const trained = i % 2 === 0;
			const alcohol = i % 6 === 0;
			if (trained) days.push(training(day, 1000));
			nights.push(
				night(
					day,
					(trained ? 80 : 74) + (i % 3) - (alcohol ? 20 : 0),
					7,
					alcohol ? ['Alcohol'] : i % 4 === 1 ? ['Coffee'] : []
				)
			);
		}
		const records = recordsByDay(nights, days);
		const factors = sleepFactors(nights, records);

		expect(factors.map((factor) => factor.note).sort()).toEqual(['Alcohol', 'Coffee', null]);
		expect(factors.find((f) => f.note === 'Alcohol')).toMatchObject({
			nights: 4,
			clear: false,
			difference: null
		});
		expect(factors[0].note).toBeNull();
		const trainingFactor = factors.find((factor) => factor.note === null);
		expect(trainingFactor?.nights).toBe(12);
		expect(trainingFactor?.difference).not.toBeNull();
	});

	it('flips improvement sign for latency so shorter fall-asleep time is better', () => {
		const nights = Array.from({ length: 20 }, (_, i) =>
			night(dayFromNumber(dayNumber('2026-10-01') + i), 80, 7, i < 10 ? ['Read'] : [], {
				asleepAfterSeconds: (i < 10 ? 480 : 1500) + (i % 2) * 60
			})
		);
		const factors = sleepFactors(nights, recordsByDay(nights, []), 'latency');
		const readFactor = factors.find((f) => f.note === 'Read');
		expect(readFactor?.difference).toBeCloseTo(-17);
		expect(readFactor?.improvement).toBeCloseTo(17);
		expect(readFactor?.clear).toBe(true);
	});

	it('lists a note seen on too few nights without comparing it', () => {
		const nights = Array.from({ length: 20 }, (_, i) =>
			night(dayFromNumber(dayNumber('2026-10-01') + i), i < 9 ? 95 : 60, 7, i < 9 ? ['Read'] : [])
		);
		const readFactor = sleepFactors(nights, recordsByDay(nights, [])).find(
			(f) => f.note === 'Read'
		);
		expect(readFactor).toMatchObject({ nights: 9, average: 95, difference: null, clear: false });
	});

	it('leaves training uncompared with fewer than ten nights on either side', () => {
		const nights = [night('2026-10-01', 80), night('2026-10-02', 70)];
		const [trainingFactor] = sleepFactors(nights, recordsByDay(nights, []));
		expect(trainingFactor).toMatchObject({ note: null, nights: 0, difference: null, clear: false });
	});
});

describe('summarizeCircadian, sleepReadiness and workoutTimingImpact', () => {
	it('computes weekend social jetlag in minutes', () => {
		// 2026-10-05 Mon .. 2026-10-09 Fri (weekend night), 2026-10-10 Sat (weekend night)
		const nights = [
			night('2026-10-05', 80, 7, [], {
				wentToBed: Date.parse('2026-10-05T23:00:00Z'),
				wokeUp: Date.parse('2026-10-06T07:00:00Z')
			}),
			night('2026-10-06', 80, 7, [], {
				wentToBed: Date.parse('2026-10-06T23:00:00Z'),
				wokeUp: Date.parse('2026-10-07T07:00:00Z')
			}),
			night('2026-10-09', 80, 7, [], {
				wentToBed: Date.parse('2026-10-10T01:00:00Z'),
				wokeUp: Date.parse('2026-10-10T09:00:00Z')
			}),
			night('2026-10-10', 80, 7, [], {
				wentToBed: Date.parse('2026-10-11T01:00:00Z'),
				wokeUp: Date.parse('2026-10-11T09:00:00Z')
			})
		];
		const circ = summarizeCircadian(nights, 'UTC');
		expect(circ.socialJetlagMin).toBe(120);
		expect(circ.meanBedtime).toBe('00:00');
		expect(circ.meanWakeTime).toBe('08:00');
	});

	it('pairs training volume with the preceding night for readiness and evening gap for timing', () => {
		const nights = [
			night('2026-10-01', 85, 7.5),
			night('2026-10-02', 55, 5.5, [], {
				wentToBed: Date.parse('2026-10-02T23:00:00Z'),
				asleepAfterSeconds: 1800
			}),
			night('2026-10-03', 88, 7.5, [], {
				wentToBed: Date.parse('2026-10-03T23:00:00Z'),
				asleepAfterSeconds: 600
			}),
			night('2026-10-04', 60, 5.5, [], {
				wentToBed: Date.parse('2026-10-04T23:00:00Z'),
				asleepAfterSeconds: 1500
			})
		];
		const days = [
			training('2026-10-02', 6000, 1, { latestEndTime: Date.parse('2026-10-02T21:30:00Z') }),
			training('2026-10-03', 4000, 1, { latestEndTime: Date.parse('2026-10-03T15:00:00Z') }),
			training('2026-10-04', 6200, 1, { latestEndTime: Date.parse('2026-10-04T21:00:00Z') }),
			training('2026-10-05', 3800, 1)
		];
		const records = recordsByDay(nights, days);
		const readiness = sleepReadiness(records);
		expect(readiness?.restedDays).toBe(2);
		expect(readiness?.tiredDays).toBe(2);
		expect(readiness?.restedMeanVolume).toBe(6100);
		expect(readiness?.tiredMeanVolume).toBe(3900);

		const timing = workoutTimingImpact(records);
		expect(timing.find((b) => b.band === 'early')?.nights).toBe(1);
		expect(timing.find((b) => b.band === 'late')?.nights).toBe(2);
	});
});

describe('workoutNights', () => {
	it('matches each workout with the night before it and the night that began on its local day', () => {
		const records = recordsByDay([night('2026-10-26', 72), night('2026-10-27', 88)], []);
		const workout = (startTime: number) =>
			({ id: String(startTime), startTime }) as unknown as WorkoutSummary;
		// 23:30 UTC on Oct 26 is already Oct 27 in Madrid, but still Oct 26 in New York.
		const late = workout(Date.parse('2026-10-26T23:30:00Z'));
		expect(workoutNights([late], records, 'Europe/Madrid')[0]).toMatchObject({
			priorQuality: 72,
			quality: 88
		});
		expect(workoutNights([late], records, 'America/New_York')[0]).toMatchObject({
			priorQuality: null,
			quality: 72
		});
	});
});

describe('qualityBand', () => {
	it('splits scores at 65 and 80', () => {
		expect([90, 80, 79, 65, 64].map(qualityBand)).toEqual(['good', 'good', 'fair', 'fair', 'poor']);
	});
});

describe('overview range with Google-only history', () => {
	it('includes Google nights in All without giving them Sleep Cycle quality or training', () => {
		const records = recordsByDay([], []);
		const all = summarizePeriod(records, '2026-11-10', 'all', ['2026-10-01', '2026-11-08']);
		expect(all.from).toBe('2026-10-01');
		expect(all.quality).toBeNull();
		expect(all.workouts).toBe(0);
		expect(periodDays(records, '2026-11-10', 7, ['2026-10-01'])).toEqual({
			from: '2026-11-04',
			to: '2026-11-10'
		});
	});
});

describe('sleepFactors evidence', () => {
	const days = (count: number) =>
		Array.from({ length: count }, (_, i) => dayFromNumber(dayNumber('2026-08-01') + i));

	it('ranks by evidence, so a steady effect comes before a larger but erratic one', () => {
		const erratic = [60, -20, 55, -15, 50, -10, 45, -5, 40, 0];
		const nights = days(60).map((day, i) =>
			night(
				day,
				30 + (i % 2) + (i < 20 ? 12 : i < 30 ? erratic[i - 20] : 0),
				7,
				i < 20 ? ['Steady'] : i < 30 ? ['Erratic'] : []
			)
		);
		const factors = sleepFactors(nights, recordsByDay(nights, []));
		expect(factors.map((factor) => factor.note)).toEqual(['Steady', 'Erratic', null]);
		const [steady, erraticFactor, untrained] = factors;
		expect(Math.abs(erraticFactor.difference ?? 0)).toBeGreaterThan(
			Math.abs(steady.difference ?? 0)
		);
		expect(steady.clear).toBe(true);
		expect(erraticFactor.clear).toBe(false);
		expect(erraticFactor.p).toBeGreaterThan(steady.p ?? 1);
		expect(untrained).toMatchObject({ difference: null, p: null, clear: false });
	});

	it('controls the false-discovery rate across the factors compared for one target', () => {
		const nights = days(40).map((day, i) =>
			night(day, 70 + ((i * 7) % 11) + (i < 12 ? 3.25 : 0), 7, [
				...(i < 12 ? ['Marginal'] : []),
				...(i % 3 === 0 ? ['Unrelated'] : [])
			])
		);
		const marginal = sleepFactors(nights, recordsByDay(nights, [])).find(
			(factor) => factor.note === 'Marginal'
		);
		// On its own this difference would pass at 5%; as one of two comparisons it must not.
		expect(marginal?.p).toBeGreaterThan(0.025);
		expect(marginal?.p).toBeLessThan(0.05);
		expect(marginal?.clear).toBe(false);

		const alone = nights.map((entry) => ({
			...entry,
			notes: entry.notes.filter((note) => note === 'Marginal')
		}));
		expect(
			sleepFactors(alone, recordsByDay(alone, [])).find((factor) => factor.note === 'Marginal')
		).toMatchObject({ clear: true });
	});
});

describe('summarizeVitals', () => {
	const TO = '2026-10-31';
	const vitals = (
		daysAgo: number,
		values: { hrvMs?: number; rhrBpm?: number; weightKg?: number }
	) => ({
		day: dayFromNumber(dayNumber(TO) - daysAgo),
		...values
	});
	/** 40 ms for three weeks, then 60 ms for the last seven days. */
	const month = Array.from({ length: 28 }, (_, index) =>
		vitals(27 - index, { hrvMs: index < 21 ? 40 : 60, rhrBpm: index < 21 ? 56 : 52 })
	);

	it('compares the last 7 days with the last 28, whatever period is shown', () => {
		const older = vitals(200, { hrvMs: 500, rhrBpm: 200 });
		for (const from of ['2026-10-25', '2026-10-02', '2026-01-01', null]) {
			expect(summarizeVitals([older, ...month], from, TO)).toMatchObject({
				weekHrvMs: 60,
				hrvDeltaMs: 15,
				weekRhrBpm: 52,
				rhrDeltaBpm: -3
			});
		}
	});

	it('gives no change before there is anything older than the week', () => {
		expect(summarizeVitals(month.slice(-7), null, TO)).toMatchObject({
			weekHrvMs: 60,
			hrvDeltaMs: null
		});
	});

	it('leaves out readings older than the week and weights outside the period', () => {
		const old = [vitals(60, { hrvMs: 40, weightKg: 80 }), vitals(50, { hrvMs: 42, weightKg: 79 })];
		expect(summarizeVitals(old, '2026-10-02', TO)).toBeNull();
		expect(summarizeVitals(old, null, TO)).toMatchObject({
			weekHrvMs: null,
			latestWeightKg: 79,
			weightChangeKg: -1
		});
	});
});
