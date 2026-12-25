import { page, userEvent } from 'vitest/browser';
import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import type { ComponentProps } from 'svelte';
import HealthCompareSection from './HealthCompareSection.svelte';
import '../../../routes/layout.css';

type Metric = ComponentProps<typeof HealthCompareSection>['metrics'][number];

function metric(dataType: string, primaryUnit: string, values: number[]): Metric {
	const trend = values.map((value, index) => ({
		localDate: `2026-12-0${index + 1}`,
		count: 1,
		latestValue: value,
		latestTimestamp: null,
		sum: value,
		average: value,
		min: value,
		max: value,
		durationSeconds: null
	}));
	return {
		dataType,
		category: 'activity',
		aggregation: 'sum',
		primaryUnit,
		trend
	} as unknown as Metric;
}

describe('HealthCompareSection', () => {
	it('lets the keyboard inspect each day', async () => {
		render(HealthCompareSection, {
			days: 30,
			metrics: [
				metric('steps', 'steps', [4000, 5000, 6000, 7000]),
				metric('total-calories', 'kcal', [2100, 2200, 2300, 2400])
			]
		});
		const chart = page.getByRole('slider');
		await expect.element(chart).toHaveAttribute('aria-valuenow', '3');
		(chart.element() as HTMLElement).focus();
		await userEvent.keyboard('{Home}{ArrowRight}');
		await expect.element(chart).toHaveAttribute('aria-valuenow', '1');
		await expect
			.element(chart)
			.toHaveAttribute('aria-valuetext', expect.stringMatching(/Dec 2.*5,000.*2,200/));
	});

	it('dates the second metric by its own day in the next-day comparison', async () => {
		render(HealthCompareSection, {
			days: 30,
			metrics: [
				metric('steps', 'steps', [4000, 5000, 6000, 7000]),
				metric('total-calories', 'kcal', [2100, 2200, 2300, 2400])
			]
		});
		await page.getByRole('radio', { name: 'Next day (+1d)' }).click();
		const chart = page.getByRole('slider');
		(chart.element() as HTMLElement).focus();
		await userEvent.keyboard('{Home}{ArrowRight}');
		await expect
			.element(chart)
			.toHaveAttribute('aria-valuetext', expect.stringMatching(/Dec 2.*5,000.*\(Dec 3\) 2,300/));
		await expect.element(page.getByText('Dec 3', { exact: true }).last()).toBeVisible();
	});

	it('keeps the day chosen with the keyboard when the mouse leaves the chart', async () => {
		render(HealthCompareSection, {
			days: 30,
			metrics: [
				metric('steps', 'steps', [4000, 5000, 6000, 7000]),
				metric('total-calories', 'kcal', [2100, 2200, 2300, 2400])
			]
		});
		const chart = page.getByRole('slider');
		(chart.element() as HTMLElement).focus();
		await userEvent.keyboard('{Home}{ArrowRight}');
		await expect.element(chart).toHaveAttribute('aria-valuenow', '1');

		// Sent directly: when a real one arrives depends on layout and mouse timing.
		chart.element().querySelector('svg')!.dispatchEvent(new PointerEvent('pointerleave'));
		await expect.element(chart).toHaveAttribute('aria-valuenow', '1');
		await userEvent.keyboard('{ArrowRight}');
		await expect.element(chart).toHaveAttribute('aria-valuenow', '2');
	});

	it('shows the day under the mouse until the mouse leaves', async () => {
		render(HealthCompareSection, {
			days: 30,
			metrics: [
				metric('steps', 'steps', [4000, 5000, 6000, 7000]),
				metric('total-calories', 'kcal', [2100, 2200, 2300, 2400])
			]
		});
		const chart = page.getByRole('slider');
		await expect.poll(() => chart.element().querySelectorAll('circle').length).toBe(8);
		const svg = chart.element().querySelector('svg')!;
		const { left, width } = svg.getBoundingClientRect();
		svg.dispatchEvent(
			new PointerEvent('pointermove', { clientX: left + width * 0.4, bubbles: true })
		);
		await expect.element(chart).toHaveAttribute('aria-valuenow', '1');
		await expect.element(page.getByText('5,000 steps')).toBeVisible();

		svg.dispatchEvent(new PointerEvent('pointerleave'));
		await expect.element(chart).toHaveAttribute('aria-valuenow', '3');
		await expect.element(page.getByText('5,000 steps')).not.toBeInTheDocument();
	});
});
