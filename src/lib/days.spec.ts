import { describe, expect, it } from 'vitest';
import { dayFromNumber, dayNumber, dayToDate, monthStart, weekdayIndex, weekStart } from './days';

describe('calendar days', () => {
	it('converts between dates and day numbers', () => {
		expect(dayNumber('1970-01-02')).toBe(1);
		expect(dayFromNumber(dayNumber('2026-10-27'))).toBe('2026-10-27');
		expect(dayNumber('2026-03-01') - dayNumber('2026-02-28')).toBe(1);
	});

	it('counts weekdays from Monday', () => {
		expect(weekdayIndex('2026-11-02')).toBe(0);
		expect(weekdayIndex('2026-11-08')).toBe(6);
	});

	it('finds the Monday starting each week', () => {
		expect(weekStart('2026-10-22')).toBe('2026-10-19'); // Thursday
		expect(weekStart('2026-10-19')).toBe('2026-10-19'); // Monday
		expect(weekStart('2026-10-25')).toBe('2026-10-19'); // Sunday
		expect(weekStart('2026-01-01')).toBe('2025-12-29');
	});

	it('finds the first day of the month', () => {
		expect(monthStart('2026-10-27')).toBe('2026-10-01');
	});

	it('maps a day to local midnight', () => {
		expect(dayToDate('2026-10-27')).toEqual(new Date(2026, 9, 27));
	});
});
