import { describe, expect, it } from 'vitest';
import type { GoogleSleepNight, SleepNight } from '#lib/server/sleep.js';
import { compareSleepSources, eveningOffsetMinutes, formatEveningMinute } from './sleep-sources';

function scNight(
	night: string,
	bedIso: string,
	wakeIso: string,
	asleepMin: number,
	inBedMin: number,
	quality = 80
): SleepNight {
	return {
		night,
		wentToBed: Date.parse(bedIso),
		wokeUp: Date.parse(wakeIso),
		sleepQuality: quality,
		timeAsleepSeconds: asleepMin * 60,
		timeInBedSeconds: inBedMin * 60,
		asleepAfterSeconds: 600,
		snoreTimeSeconds: 0,
		notes: []
	};
}

function ghNight(
	night: string,
	startIso: string,
	endIso: string,
	asleepMin: number,
	inBedMin: number,
	stages?: { deepMin: number; lightMin: number; remMin: number; awakeMin: number }
): GoogleSleepNight {
	return {
		night,
		startTime: Date.parse(startIso),
		endTime: Date.parse(endIso),
		timeAsleepSeconds: asleepMin * 60,
		timeInBedSeconds: inBedMin * 60,
		...(stages
			? {
					deepSeconds: stages.deepMin * 60,
					lightSeconds: stages.lightMin * 60,
					remSeconds: stages.remMin * 60,
					awakeSeconds: stages.awakeMin * 60
				}
			: {})
	};
}

describe('eveningOffsetMinutes & formatEveningMinute', () => {
	it('places evenings before and after midnight on one monotonic scale', () => {
		const beforeMidnight = eveningOffsetMinutes(Date.parse('2026-10-10T23:30:00Z'), 'UTC');
		const afterMidnight = eveningOffsetMinutes(Date.parse('2026-10-11T00:30:00Z'), 'UTC');
		const morning = eveningOffsetMinutes(Date.parse('2026-10-11T07:45:00Z'), 'UTC');
		expect(beforeMidnight).toBe(330);
		expect(afterMidnight).toBe(390);
		expect(morning).toBe(825);
		expect(formatEveningMinute(beforeMidnight)).toBe('23:30');
		expect(formatEveningMinute(afterMidnight)).toBe('00:30');
		expect(formatEveningMinute(morning)).toBe('07:45');
	});
});

describe('compareSleepSources', () => {
	it('pairs overlapping Sleep Cycle and Google Health nights without summing them', () => {
		const sc = [
			// Started 23:50 UTC, woke 07:50 UTC (480m in bed, 440m asleep)
			scNight('2026-10-10', '2026-10-10T23:50:00Z', '2026-10-11T07:50:00Z', 440, 480),
			// Sleep Cycle only night
			scNight('2026-10-11', '2026-10-11T23:30:00Z', '2026-10-12T07:30:00Z', 450, 480)
		];
		const gh = [
			// Started 00:05 UTC (15 min later), woke 07:45 UTC (5 min earlier), 410m asleep, 460m in bed
			ghNight('2026-10-10', '2026-10-11T00:05:00Z', '2026-10-11T07:45:00Z', 410, 460, {
				deepMin: 80,
				lightMin: 240,
				remMin: 90,
				awakeMin: 50
			}),
			// Google Health only night
			ghNight('2026-10-12', '2026-10-12T23:40:00Z', '2026-10-13T07:20:00Z', 420, 460)
		];

		const summary = compareSleepSources(sc, gh, 'UTC');
		expect(summary.sharedNights).toBe(1);
		expect(summary.sleepCycleOnlyNights).toBe(1);
		expect(summary.googleOnlyNights).toBe(1);
		expect(summary.points).toHaveLength(3);

		// Sleep Cycle measured 30 min more asleep on the shared night.
		expect(summary.meanSleepCycleAsleepMin).toBe(440);
		expect(summary.meanGoogleAsleepMin).toBe(410);
		expect(summary.asleepDeltaMin).toBe(30);
		expect(summary.asleepMeanAbsDiffMin).toBe(30);
		// Sleep Cycle went to bed 15 min earlier (-15) and woke 5 min later (+5).
		expect(summary.bedtimeOffsetMin).toBe(-15);
		expect(summary.wakeOffsetMin).toBe(5);
		expect(summary.googleStages).toEqual({
			deepMin: 80,
			lightMin: 240,
			remMin: 90,
			awakeMin: 50
		});
	});
});

describe('source availability in the selected period', () => {
	it('pairs a tracker left running with a sleep dated two evenings later', () => {
		const sc = scNight('2026-03-31', '2026-04-01T04:59:00Z', '2026-04-02T08:30:00Z', 420, 1651);
		const gh = ghNight('2026-04-02', '2026-04-02T05:00:00Z', '2026-04-02T08:30:00Z', 200, 210);
		expect(compareSleepSources([sc], [gh], 'UTC')).toMatchObject({
			sharedNights: 1,
			points: [{ night: '2026-03-31' }]
		});
	});

	it('distinguishes older Sleep Cycle history from current Google sleep', () => {
		const old = scNight('2026-04-01', '2026-04-01T22:00:00Z', '2026-04-02T06:00:00Z', 420, 480);
		const current = ghNight('2026-11-08', '2026-11-08T22:00:00Z', '2026-11-09T06:00:00Z', 420, 480);
		const result = compareSleepSources([old], [current], 'UTC', '2026-10-12', '2026-11-10');
		expect(result.availability).toEqual({
			sleepCycle: { nights: 0, latestNight: '2026-04-01' },
			googleHealth: { nights: 1, latestNight: '2026-11-08' }
		});
		expect(result.sharedNights).toBe(0);
		expect(result.points[0].googleHealth?.asleepMin).toBe(420);
	});

	it('reports no main nights when the only source records are short naps', () => {
		const nap = scNight('2026-11-08', '2026-11-08T12:00:00Z', '2026-11-08T13:00:00Z', 60, 60);
		const result = compareSleepSources([nap], [], 'UTC');
		expect(result.availability.sleepCycle.nights).toBe(0);
		expect(result.points).toEqual([]);
	});

	it('breaks equal-overlap ties by input order and handles non-UTC time zones', () => {
		// SC night spans 22:00..06:00 UTC (8h). Two GH nights overlap equally (2h each):
		// first overlaps 22:00..00:00, second overlaps 04:00..06:00.
		const sc = [scNight('2026-10-10', '2026-10-10T22:00:00Z', '2026-10-11T06:00:00Z', 420, 480)];
		const gh = [
			ghNight('2026-10-09', '2026-10-10T18:00:00Z', '2026-10-11T00:00:00Z', 300, 360),
			ghNight('2026-10-11', '2026-10-11T04:00:00Z', '2026-10-11T10:00:00Z', 350, 360)
		];
		const result = compareSleepSources(sc, gh, 'Europe/Madrid');
		const matched = result.points.find((p) => p.night === '2026-10-10');
		expect(matched?.googleHealth?.asleepMin).toBe(300);
		// 22:00 UTC in Madrid (CEST, UTC+2) is 00:00 local -> 360 min after 18:00.
		expect(matched?.sleepCycle?.bedMinute).toBe(360);
	});
});
