import { cdp, page } from 'vitest/browser';
import { afterEach, describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import HealthMetricCard from './HealthMetricCard.svelte';
import type { HealthMetric, HealthSummary } from '#lib/google-health/view.js';

function summary(overrides: Partial<HealthSummary> = {}): HealthSummary {
	return {
		localDate: '2026-08-20',
		count: 1,
		latestValue: 72.4,
		latestTimestamp: Date.UTC(2026, 7, 20, 12),
		sum: 72.4,
		average: 72.4,
		min: 72.4,
		max: 72.4,
		durationSeconds: null,
		...overrides
	};
}

function metric(overrides: Partial<HealthMetric> = {}): HealthMetric {
	return {
		sourceLabel: 'Google Health',
		dataType: 'weight',
		category: 'body',
		recordKind: 'sample',
		aggregation: 'latest',
		primaryUnit: 'kg',
		latestSummary: summary(),
		...overrides
	};
}

// Not part of the protocol types that Vitest ships.
const browserSession = () =>
	cdp() as unknown as { send(method: string, params: object): Promise<unknown> };
const setTimeZone = (timezoneId: string) =>
	browserSession().send('Emulation.setTimezoneOverride', { timezoneId });

describe('HealthMetricCard', () => {
	afterEach(async () => {
		await setTimeZone('');
	});

	// First, because date formatters are reused and keep the zone they were made in.
	it('dates a daily record by its calendar day west of UTC', async () => {
		await setTimeZone('America/New_York');
		expect(new Date(Date.UTC(2026, 7, 14)).getDate()).toBe(13);
		render(HealthMetricCard, {
			metric: metric({
				dataType: 'daily-resting-heart-rate',
				recordKind: 'daily',
				latestSummary: summary({
					localDate: '2026-08-14',
					latestTimestamp: Date.UTC(2026, 7, 14)
				})
			})
		});
		await expect.element(page.getByText('Last recorded Aug 14, 2026')).toBeInTheDocument();
	});

	it('formats a numeric value with its unit and source', async () => {
		render(HealthMetricCard, {
			metric: metric()
		});

		await expect.element(page.getByText('Weight')).toBeInTheDocument();
		await expect.element(page.getByText('72.4 kg')).toBeInTheDocument();
		await expect.element(page.getByText('Source: Google Health')).toBeInTheDocument();
		await expect
			.element(page.getByRole('link'))
			.toHaveAttribute('href', '/dashboard/health/metrics/weight');
	});

	it('gives no date for reference records, which have none', async () => {
		render(HealthMetricCard, {
			metric: metric({
				dataType: 'food',
				category: 'nutrition',
				recordKind: 'reference',
				primaryUnit: '',
				latestSummary: summary({ localDate: '1970-01-01', latestValue: null, latestTimestamp: 0 })
			})
		});
		await expect.element(page.getByText('Recorded', { exact: true })).toBeInTheDocument();
		await expect.element(page.getByText('Last recorded', { exact: false })).not.toBeInTheDocument();
	});

	it('uses Recorded for a complex metric without a scalar value', async () => {
		render(HealthMetricCard, {
			metric: metric({
				dataType: 'electrocardiogram',
				category: 'vitals',
				recordKind: 'session',
				aggregation: 'latest',
				primaryUnit: '',
				latestSummary: summary({ latestValue: null, sum: null, average: null })
			})
		});

		await expect.element(page.getByText('Recorded', { exact: true })).toBeInTheDocument();
	});

	it('shows the change between the two latest trend values', async () => {
		render(HealthMetricCard, {
			metric: metric(),
			trend: [
				summary({ localDate: '2026-08-19', latestValue: 71.8 }),
				summary({ localDate: '2026-08-20', latestValue: 72.4 })
			]
		});

		await expect.element(page.getByText('+0.6 kg')).toBeInTheDocument();
	});
});
