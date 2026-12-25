import { dayFromNumber, dayNumber } from '#lib/days.js';

export interface AiDigest<T> {
	data: T;
	empty: boolean;
}

export function round(value: number | null | undefined, digits = 2): number | null {
	return value !== null && value !== undefined && Number.isFinite(value)
		? Number(value.toFixed(digits))
		: null;
}

/** Seconds as rounded hours. */
export function hours(seconds: number | null): number | null {
	return seconds === null ? null : round(seconds / 3600);
}

export function requireDateRange(from: string, to: string): number {
	const days = dayNumber(to) - dayNumber(from) + 1;
	if (
		!Number.isSafeInteger(days) ||
		days < 1 ||
		days > 366 ||
		dayFromNumber(dayNumber(from)) !== from ||
		dayFromNumber(dayNumber(to)) !== to
	) {
		throw new Error('Invalid AI digest date range');
	}
	return days;
}
