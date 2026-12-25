import { page } from 'vitest/browser';
import { expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { summarizeCircadian } from '#lib/overview.js';
import { setLocale } from '#lib/paraglide/runtime.js';
import CircadianSleepChart from './CircadianSleepChart.svelte';
import '../../../routes/layout.css';

type SleepNight = Parameters<typeof summarizeCircadian>[0][number];

const HOUR = 3_600_000;

function night(day: string, bedHour: number): SleepNight {
	const wentToBed = Date.parse(`${day}T00:00:00Z`) + bedHour * HOUR;
	return {
		night: day,
		wentToBed,
		wokeUp: wentToBed + 8 * HOUR,
		sleepQuality: 80,
		timeAsleepSeconds: 7 * 3600,
		timeInBedSeconds: 8 * 3600,
		asleepAfterSeconds: 600,
		snoreTimeSeconds: 0,
		notes: []
	};
}

it('draws a night that starts in the afternoon, after a night shift', async () => {
	render(CircadianSleepChart, {
		circadian: summarizeCircadian([night('2026-10-01', 14), night('2026-10-02', 23)], 'UTC'),
		regularity: null,
		latencyMin: 10
	});
	await expect.element(page.getByRole('slider')).toBeVisible();
	// The axis spans a full day, so its first and last labels are the same time.
	await expect
		.poll(
			() =>
				[...document.querySelectorAll('svg text')].filter((text) => text.textContent === '22:00')
					.length
		)
		.toBe(2);
});

it('announces the hours in the chosen language', async () => {
	setLocale('es', { reload: false });
	try {
		render(CircadianSleepChart, {
			circadian: summarizeCircadian([night('2026-10-01', 22), night('2026-10-02', 23)], 'UTC'),
			regularity: null,
			latencyMin: 10
		});
		await expect
			.element(page.getByRole('slider'))
			.toHaveAttribute('aria-valuetext', expect.stringContaining('23:00 a 07:00'));
	} finally {
		setLocale('en', { reload: false });
	}
});
