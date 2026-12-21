import { Temporal } from '@js-temporal/polyfill';
import { expect, it } from 'vitest';
import { toLocalTimestamp } from './parse';

it('reads named-zone wall times independently of process time zone', () => {
	const previous = process.env.TZ;
	try {
		for (const zone of ['Asia/Tokyo', 'America/New_York']) {
			process.env.TZ = zone;
			expect(toLocalTimestamp('2026-07-17 18:35', 'Europe/Madrid')).toBe(
				Date.parse('2026-07-17T16:35:00Z')
			);
		}
	} finally {
		if (previous === undefined) delete process.env.TZ;
		else process.env.TZ = previous;
	}
});
it('shifts DST gaps forward and chooses the first overlap instant', () => {
	expect(toLocalTimestamp('2026-03-29 02:30', 'Europe/Madrid')).toBe(
		Date.parse('2026-03-29T01:30:00Z')
	);
	expect(toLocalTimestamp('2026-10-25 02:30', 'Europe/Madrid')).toBe(
		Date.parse('2026-10-25T00:30:00Z')
	);
	expect(toLocalTimestamp('2026-02-30 10:00', 'Europe/Madrid')).toBeUndefined();
	expect(toLocalTimestamp('2026-01-01 10:00', 'Invalid/Zone')).toBeUndefined();
});

it('matches Temporal across a full year in northern, southern, and fixed-offset zones', () => {
	const zones = ['UTC', 'Europe/Madrid', 'America/New_York', 'Pacific/Auckland', 'Asia/Tokyo'];
	for (const zone of zones) {
		for (let day = 0; day < 365; day += 1) {
			const date = new Date(Date.UTC(2026, 0, 1 + day)).toISOString().slice(0, 10);
			for (const time of ['00:15:00', '02:30:00', '18:45:00']) {
				const input = `${date} ${time}`;
				const expected = Temporal.PlainDateTime.from(`${date}T${time}`, {
					overflow: 'reject'
				}).toZonedDateTime(zone, { disambiguation: 'compatible' }).epochMilliseconds;
				expect(toLocalTimestamp(input, zone), `${zone} ${input}`).toBe(expected);
			}
		}
	}
});
