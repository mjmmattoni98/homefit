import { page } from 'vitest/browser';
import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import GoalCard from './GoalCard.svelte';
import type { GoalProgress } from '#lib/server/daily-goals.js';

function goal(overrides: Partial<GoalProgress> = {}): GoalProgress {
	return {
		id: 'goal-1',
		name: 'Push-ups',
		unit: 'reps',
		target: 100,
		total: 40,
		met: false,
		tracksSpeed: false,
		distanceKm: null,
		lastSpeedKmh: null,
		entries: [{ id: 'entry-1', amount: 40, createdAt: 0, speedKmh: null }],
		...overrides
	};
}

describe('GoalCard', () => {
	it('shows progress and the rep presets', async () => {
		render(GoalCard, { goal: goal(), onadd: () => {}, onundo: () => {} });

		await expect.element(page.getByText('40 / 100 reps')).toBeInTheDocument();
		await expect.element(page.getByRole('button', { name: '+5 reps' })).toBeInTheDocument();
		await expect.element(page.getByRole('button', { name: '+20 reps' })).toBeInTheDocument();
		await expect.element(page.getByText('Goal met')).not.toBeInTheDocument();
	});

	it('reports preset and custom amounts', async () => {
		const onadd = vi.fn();
		render(GoalCard, { goal: goal(), onadd, onundo: () => {} });

		await page.getByRole('button', { name: '+10 reps' }).click();
		await page.getByLabelText('Custom amount for Push-ups').fill('25');
		await page.getByRole('button', { name: 'Add', exact: true }).click();

		expect(onadd.mock.calls).toEqual([[{ amount: 10 }], [{ amount: 25 }]]);
	});

	it('uses minute presets and marks a met goal', async () => {
		render(GoalCard, {
			goal: goal({ name: 'Walking pad', unit: 'minutes', target: 60, total: 65, met: true }),
			onadd: () => {},
			onundo: () => {}
		});

		await expect.element(page.getByText('65 / 60 min')).toBeInTheDocument();
		await expect.element(page.getByRole('button', { name: '+15 min' })).toBeInTheDocument();
		await expect.element(page.getByText('Goal met')).toBeInTheDocument();
	});

	it('logs a speed with each bout and shows the distance', async () => {
		const onadd = vi.fn();
		render(GoalCard, {
			goal: goal({
				name: 'Walking pad',
				unit: 'minutes',
				target: 60,
				total: 25,
				tracksSpeed: true,
				distanceKm: 1.25,
				lastSpeedKmh: 4,
				entries: [{ id: 'entry-1', amount: 25, createdAt: 0, speedKmh: 4 }]
			}),
			onadd,
			onundo: () => {}
		});

		await expect.element(page.getByText(/1\.25 km/)).toBeInTheDocument();
		await expect.element(page.getByLabelText('Speed for Walking pad')).toHaveValue(4);

		await page.getByRole('button', { name: '+10 min' }).click();
		expect(onadd.mock.calls).toEqual([[{ amount: 10, speedKmh: 4 }]]);

		await page.getByLabelText('Speed for Walking pad').fill('');
		await expect.element(page.getByRole('button', { name: '+5 min' })).toBeDisabled();

		await page.getByLabelText('Speed for Walking pad').fill('3.5');
		await page.getByRole('button', { name: '+5 min' }).click();
		expect(onadd.mock.calls[1]).toEqual([{ amount: 5, speedKmh: 3.5 }]);
	});

	it('says a speed is needed while the amounts are off for lack of one', async () => {
		render(GoalCard, {
			goal: goal({ name: 'Walking pad', unit: 'minutes', tracksSpeed: true, distanceKm: 0 }),
			onadd: () => {},
			onundo: () => {}
		});
		const speed = page.getByLabelText('Speed for Walking pad');
		await expect.element(speed).toHaveAccessibleDescription('Enter your speed to log time.');
		await expect.element(page.getByRole('button', { name: '+5 min' })).toBeDisabled();
		await speed.fill('4');
		await expect.element(page.getByRole('button', { name: '+5 min' })).toBeEnabled();
		await expect.element(page.getByText('Enter your speed to log time.')).not.toBeInTheDocument();
	});

	it('disables undo without entries and every action while pending', async () => {
		const screen = await render(GoalCard, {
			goal: goal({ total: 0, entries: [] }),
			onadd: () => {},
			onundo: () => {}
		});
		await expect.element(page.getByRole('button', { name: 'Undo' })).toBeDisabled();

		await screen.rerender({ goal: goal(), pending: true, onadd: () => {}, onundo: () => {} });
		await expect.element(page.getByRole('button', { name: 'Undo' })).toBeDisabled();
		await expect.element(page.getByRole('button', { name: '+5 reps' })).toBeDisabled();
	});
});
