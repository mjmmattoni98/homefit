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

export function requireDateRange(from: string, to: string, maximumDays = 366): number {
	const days = dayNumber(to) - dayNumber(from) + 1;
	if (
		!Number.isSafeInteger(days) ||
		days < 1 ||
		days > maximumDays ||
		dayFromNumber(dayNumber(from)) !== from ||
		dayFromNumber(dayNumber(to)) !== to
	) {
		throw new Error('Invalid AI digest date range');
	}
	return days;
}

export function isoTimestamp(epochMs: number): string {
	return new Date(epochMs).toISOString();
}
