import { describe, expect, it } from 'vitest';
import {
	colorSchemeContent,
	parseColorSchemePreference,
	toggledColorSchemePreference
} from './color-scheme';

describe('colorSchemeContent', () => {
	it('pins an explicit scheme and follows the system otherwise', () => {
		expect(colorSchemeContent('light')).toBe('light');
		expect(colorSchemeContent('dark')).toBe('dark');
		expect(colorSchemeContent('system')).toBe('light dark');
		expect(colorSchemeContent(null)).toBe('light dark');
		expect(colorSchemeContent('sepia')).toBe('light dark');
	});
});

describe('parseColorSchemePreference', () => {
	it('falls back to the system for missing or unknown values', () => {
		expect(parseColorSchemePreference('dark')).toBe('dark');
		expect(parseColorSchemePreference('light')).toBe('light');
		expect(parseColorSchemePreference(null)).toBe('system');
		expect(parseColorSchemePreference('purple')).toBe('system');
	});
});

describe('toggledColorSchemePreference', () => {
	it('pins the opposite of the shown scheme when the system differs', () => {
		expect(toggledColorSchemePreference('light', 'light')).toBe('dark');
		expect(toggledColorSchemePreference('dark', 'dark')).toBe('light');
	});

	it('clears the override when the opposite matches the system', () => {
		expect(toggledColorSchemePreference('dark', 'light')).toBe('system');
		expect(toggledColorSchemePreference('light', 'dark')).toBe('system');
	});

	it('treats an unknown system preference as light', () => {
		expect(toggledColorSchemePreference('dark', undefined)).toBe('system');
		expect(toggledColorSchemePreference(undefined, undefined)).toBe('dark');
	});
});
