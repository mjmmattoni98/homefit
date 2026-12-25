export interface CivilDate {
	year: number;
	month: number;
	day: number;
}

/** Whether the numbers name a real calendar date in the years 1 to 9999. */
export function isCivilDate(year: number, month: number, day: number): boolean {
	if (!(year >= 1 && year <= 9999)) return false;
	const date = new Date(0);
	// Date.UTC would read the years 0 to 99 as 1900 to 1999.
	date.setUTCFullYear(year, month - 1, day);
	return (
		date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
	);
}

export function parseCivilDate(value: string): CivilDate | null {
	const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
	if (match === null) return null;
	const [year, month, day] = match.slice(1).map(Number);
	return isCivilDate(year, month, day) ? { year, month, day } : null;
}

/** The UTC date of a timestamp, as `YYYY-MM-DD`. */
export function utcDate(epochMs: number): string {
	return new Date(epochMs).toISOString().slice(0, 10);
}

export function addDays(value: string, days: number): string {
	const date = new Date(`${value}T00:00:00Z`);
	return utcDate(date.setUTCDate(date.getUTCDate() + days));
}
