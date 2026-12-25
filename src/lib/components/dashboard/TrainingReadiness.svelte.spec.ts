import { page } from 'vitest/browser';
import { expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { summarizeVitals } from '#lib/overview.js';
import TrainingReadiness from './TrainingReadiness.svelte';

it('shows body fat when nothing else was recorded', async () => {
	const vitals = summarizeVitals([{ day: '2026-10-30', bodyFatPct: 18.24 }], null, '2026-10-31');
	render(TrainingReadiness, { readiness: null, timing: [], vitals });
	await expect.element(page.getByText('Vitals & body baseline')).toBeInTheDocument();
	await expect.element(page.getByText('Body fat')).toBeInTheDocument();
	await expect.element(page.getByText('18.2')).toBeInTheDocument();
});
