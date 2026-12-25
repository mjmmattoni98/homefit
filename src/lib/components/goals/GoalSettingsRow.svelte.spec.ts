import { page } from 'vitest/browser';
import { expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import GoalSettingsRow from './GoalSettingsRow.svelte';

const goal = { id: 'g1', name: 'Walk', unit: 'minutes' as const, target: 30, tracksSpeed: false };

it.each([
	['keeps the tick while the saved goal is on its way', true],
	['takes the tick back when the change was not saved', false]
])('%s', async (_, saved) => {
	const ontracks = vi.fn(async () => saved);
	render(GoalSettingsRow, {
		goal,
		first: true,
		last: true,
		onsave: vi.fn(),
		onmove: vi.fn(),
		onarchive: vi.fn(),
		ontracks
	});
	const box = page.getByRole('checkbox');
	await box.click();
	expect(ontracks).toHaveBeenCalledExactlyOnceWith(true);
	await expect.poll(() => (box.element() as HTMLInputElement).checked).toBe(saved);
});
