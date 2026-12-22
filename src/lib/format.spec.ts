import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatCompact, formatHours, formatSigned, splitUnit } from './format';

const locale = vi.hoisted(() => ({ current: 'en' }));
vi.mock('#lib/paraglide/runtime.js', () => ({ getLocale: () => locale.current }));
afterEach(() => (locale.current = 'en'));

describe('formatCompact and formatHours', () => {
	it('shortens thousands and keeps small numbers whole', () => {
		expect([0, 0.25, 950, 1200, 9000, 15000].map(formatCompact)).toEqual([
			'0',
			'0.25',
			'950',
			'1.2k',
			'9.0k',
			'15k'
		]);
		expect(formatHours(7 * 3600)).toBe('7.0 h');
	});

	it('uses the decimal comma in Spanish', () => {
		locale.current = 'es';
		expect(formatCompact(9000)).toBe('9,0k');
		expect(formatHours(6.5 * 3600)).toBe('6,5 h');
	});
});

describe('formatSigned', () => {
	it('signs changes and rounds them to the given digits', () => {
		expect(formatSigned(5.44, 1)).toBe('+5.4');
		expect(formatSigned(-14.62, 1)).toBe('−14.6');
		expect(formatSigned(1234)).toBe('+1,234');
	});

	it('shows changes that round to zero as ±0', () => {
		expect(formatSigned(0.04, 1)).toBe('±0');
		expect(formatSigned(-0.4)).toBe('±0');
	});
});

describe('splitUnit', () => {
	it('separates a number from the unit after it', () => {
		expect(splitUnit('126,868 kg')).toEqual({ number: '126,868', unit: 'kg' });
		expect(splitUnit('6.7 h')).toEqual({ number: '6.7', unit: 'h' });
		expect(splitUnit('16\u00a0breaths/min')).toEqual({ number: '16', unit: 'breaths/min' });
	});

	it('leaves values that are not one number and a unit whole', () => {
		expect(splitUnit('77%')).toEqual({ number: '77%', unit: '' });
		expect(splitUnit('1 h 30 min')).toEqual({ number: '1 h 30 min', unit: '' });
		expect(splitUnit('Recorded')).toEqual({ number: 'Recorded', unit: '' });
	});
});
