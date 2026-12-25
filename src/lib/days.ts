/**
 * Calendar dates as `YYYY-MM-DD` strings. Arithmetic runs on UTC day numbers, so results are the
 * same whether the page renders on the server or in the browser.
 */
const DAY_MS = 24 * 60 * 60 * 1000;

function parts(day: string): [number, number, number] {
	const [year, month, date] = day.split('-').map(Number);
	return [year, month, date];
}

/** Days since 1970-01-01. */
export function dayNumber(day: string): number {
	const [year, month, date] = parts(day);
	return Date.UTC(year, month - 1, date) / DAY_MS;
}

/** The date `n` days after 1970-01-01. */
export function dayFromNumber(n: number): string {
	return new Date(n * DAY_MS).toISOString().slice(0, 10);
}

/** Monday = 0 … Sunday = 6. */
export function weekdayIndex(day: string): number {
	// 1970-01-01 was a Thursday, the fourth day of a Monday-based week.
	return (((dayNumber(day) + 3) % 7) + 7) % 7;
}

/** The Monday starting the week of `day`. */
export function weekStart(day: string): string {
	return dayFromNumber(dayNumber(day) - weekdayIndex(day));
}

/** The first day of the month of `day`. */
export function monthStart(day: string): string {
	return `${day.slice(0, 7)}-01`;
}

/** Local midnight of `day`, for charts and formatting. */
export function dayToDate(day: string): Date {
	const [year, month, date] = parts(day);
	return new Date(year, month - 1, date);
}

// Creating an Intl formatter is far slower than using one, so one is reused per time zone.
const localDateFormatters = new Map<string, Intl.DateTimeFormat>();

/** The calendar date in `timeZone` at `time`. */
export function localDate(timeZone: string, time: Date | number): string {
	let formatter = localDateFormatters.get(timeZone);
	if (formatter === undefined) {
		// en-CA formats dates as YYYY-MM-DD.
		formatter = new Intl.DateTimeFormat('en-CA', {
			timeZone,
			year: 'numeric',
			month: '2-digit',
			day: '2-digit'
		});
		if (localDateFormatters.size < 1_000) localDateFormatters.set(timeZone, formatter);
	}
	return formatter.format(time);
}
