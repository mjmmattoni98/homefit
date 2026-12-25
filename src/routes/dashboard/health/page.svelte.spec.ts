import { page } from 'vitest/browser';
import { expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import HealthPage from './+page.svelte';
import '../../layout.css';

const mocks = vi.hoisted(() => ({ refresh: vi.fn(async () => {}) }));

vi.mock('$app/paths', () => ({ resolve: (path: string) => path }));
vi.mock('$app/navigation', () => ({ refreshAll: vi.fn() }));
vi.mock('$app/state', () => ({
	page: { params: {}, data: { googleHealthEnabled: false, timeZoneKnown: true } }
}));
const weight = {
	sourceLabel: 'Google Health',
	dataType: 'weight',
	category: 'body',
	recordKind: 'sample',
	aggregation: 'latest',
	primaryUnit: 'kg',
	latestSummary: {
		localDate: '2026-12-20',
		count: 1,
		latestValue: 72,
		latestTimestamp: Date.UTC(2026, 11, 20, 12),
		sum: 72,
		average: 72,
		min: 72,
		max: 72,
		durationSeconds: null
	},
	trend: []
};
vi.mock('#lib/remote/health.remote.js', () => ({
	getOverview: () => ({ current: { metrics: [weight], recentActivity: [] }, ready: true }),
	getCategories: () => ({ current: [{ category: 'body', count: 1 }], ready: true }),
	getConnectionStatus: () => ({ current: null, ready: true, refresh: vi.fn() })
}));

const night = {
	night: '2026-12-20',
	wentToBed: Date.UTC(2026, 11, 20, 23),
	wokeUp: Date.UTC(2026, 11, 21, 7),
	sleepQuality: 80,
	timeInBedSeconds: 8 * 3600,
	timeAsleepSeconds: 7 * 3600,
	notes: []
};
vi.mock('#lib/remote/imports.remote.js', () => ({
	getSleepWindow: (days: number) =>
		days === 30
			? {
					current: {
						nights: [night],
						googleSleepNights: [],
						timeZone: 'UTC',
						today: '2026-12-21'
					},
					ready: true
				}
			: { ready: false, error: new Error('Failed to fetch'), refresh: mocks.refresh }
}));

it('says when a sleep period cannot be loaded and keeps the one shown selected', async () => {
	render(HealthPage);
	const month = page.getByRole('radio', { name: 'Last 30 days' });
	await expect.element(month).toBeChecked();
	await page.getByRole('radio', { name: 'Last year' }).click();

	await expect
		.element(page.getByText('The sleep comparison for this period could not be loaded.'))
		.toBeVisible();
	await expect.element(month).toBeChecked();
	await page.getByRole('button', { name: 'Try again' }).click();
	expect(mocks.refresh).toHaveBeenCalledOnce();
});
