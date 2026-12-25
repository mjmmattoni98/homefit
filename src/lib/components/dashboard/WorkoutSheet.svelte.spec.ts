import { page } from 'vitest/browser';
import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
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

vi.mock('#lib/remote/imports.remote.js', () => ({
	getWorkout: () => ({
		current: {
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
		},
		ready: true,
		error: undefined
	})
}));

describe('workout sheet', () => {
	it('leaves warm-ups out of the volume, as the list of workouts does', async () => {
		render(WorkoutSheet, { workoutId: 'w1', open: true });
		await expect.element(page.getByText('40 kg × 10')).toBeVisible();
		const volume = page.getByRole('definition').nth(2);
		await expect.element(volume).toHaveTextContent('500kg');
	});
});
