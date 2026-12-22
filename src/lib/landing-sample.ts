import type { ChartPoint } from '#lib/overview.js';
import { dayFromNumber, dayNumber } from '#lib/days.js';
import { mean } from '#lib/stats.js';

/**
 * Thirty made-up days for the chart on the landing page. Fixed numbers, so every visit and every
 * render shows the same picture.
 */
const FIRST_DAY = '2026-10-01';
const VOLUME = [
	6200, 0, 7100, 0, 0, 7400, 0, 6600, 0, 7900, 0, 0, 7200, 0, 8100, 0, 6900, 0, 0, 8400, 0, 7600, 0,
	8800, 0, 0, 8200, 0, 9100, 0
];
const QUALITY = [
	81, 66, 84, 70, 62, 83, 71, 80, 68, 87, 73, 64, 85, 72, 88, 74, 82, 69, 71, 90, 76, 86, 73, 91,
	78, 70, 89, 77, 93, 79
];

export const samplePoints: ChartPoint[] = QUALITY.map((quality, index) => {
	const day = dayFromNumber(dayNumber(FIRST_DAY) + index);
	const asleep = Math.round((5.2 + quality / 40) * 3600);
	return {
		from: day,
		to: day,
		quality,
		trend: mean(QUALITY.slice(Math.max(0, index - 6), index + 1)),
		asleep,
		inBed: asleep + 2700,
		workouts: VOLUME[index] > 0 ? 1 : 0,
		volume: VOLUME[index],
		workloadRatio: null
	};
});

export const sampleAverage = mean(QUALITY);
