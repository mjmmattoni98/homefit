import { page } from 'vitest/browser';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { setLocale } from '#lib/paraglide/runtime.js';
import WorkoutSheet from './WorkoutSheet.svelte';

const set = (setIndex: number, setType: string, weightKg: number, reps: number) => ({
	setIndex,
	setType,
	weightKg,
	reps,
	distanceKm: null,
	durationSeconds: null,
	rpe: null
});
const workout = {
	title: 'Push day',
	startTime: Date.UTC(2026, 9, 20, 17),
	endTime: Date.UTC(2026, 9, 20, 18),
	description: null,
	exercises: [
		{
			exerciseTitle: 'Bench Press',
			notes: null,
			sets: [set(0, 'warmup', 40, 10), set(1, 'normal', 100, 5)]
		}
	]
};
const mocks = vi.hoisted(() => ({
	query: {} as { current?: unknown; ready: boolean; error?: Error }
}));

vi.mock('#lib/remote/imports.remote.js', () => ({ getWorkout: () => mocks.query }));

describe('workout sheet', () => {
	beforeEach(() => {
		mocks.query = { current: workout, ready: true };
	});

	it('leaves warm-ups out of the volume, as the list of workouts does', async () => {
		render(WorkoutSheet, { workoutId: 'w1', open: true });
		await expect.element(page.getByText('40 kg × 10')).toBeVisible();
		const volume = page.getByRole('definition').nth(2);
		await expect.element(volume).toHaveTextContent('500kg');
	});

	it('tells a workout that could not be loaded from one that is gone', async () => {
		mocks.query = { ready: false, error: new Error('Failed to fetch') };
		const { unmount } = await render(WorkoutSheet, { workoutId: 'w1', open: true });
		await expect.element(page.getByText('Your data is unavailable')).toBeInTheDocument();
		await expect.element(page.getByText('This workout no longer exists.')).not.toBeInTheDocument();
		await unmount();

		mocks.query = { current: null, ready: true };
		render(WorkoutSheet, { workoutId: 'w1', open: true });
		await expect.element(page.getByText('This workout no longer exists.')).toBeInTheDocument();
	});

	it('names the close button in the chosen language', async () => {
		setLocale('es', { reload: false });
		try {
			render(WorkoutSheet, { workoutId: 'w1', open: true });
			await expect.element(page.getByRole('button', { name: 'Cerrar' })).toBeInTheDocument();
		} finally {
			setLocale('en', { reload: false });
		}
	});
});
