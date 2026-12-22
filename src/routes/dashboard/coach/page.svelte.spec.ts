import { page } from 'vitest/browser';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import CoachPage from './+page.svelte';

const mocks = vi.hoisted(() => ({ weeks: [] as string[] }));
const summary = vi.hoisted(() => (subject: string) => ({
	subject,
	createdAt: new Date('2026-12-22T10:00:00Z'),
	stale: false,
	content: {
		headline: `Week of ${subject}`,
		points: [{ text: 'A point', confidence: 'high' }],
		suggestions: ['A suggestion']
	}
}));

vi.mock('$app/paths', () => ({ resolve: (path: string) => path }));
vi.mock('#lib/remote/goals.remote.js', () => ({
	getGoalDay: () => ({ current: { today: '2026-12-22' }, ready: true }),
	getGoalHistory: vi.fn(),
	getGoals: vi.fn()
}));
vi.mock('#lib/remote/ai.remote.js', () => ({
	getAiStatus: () => ({
		current: { configured: true, enabled: true, remaining: 48, limit: 50 },
		ready: true
	}),
	getInsight: ({ subject }: { subject: string }) => ({
		current: mocks.weeks.includes(subject) ? summary(subject) : null,
		ready: true
	}),
	listWeeklySummaries: () => ({ current: mocks.weeks.map(summary), ready: true }),
	generateInsight: vi.fn(),
	acceptSuggestion: vi.fn(),
	dismissSuggestion: vi.fn()
}));

describe('coach weekly summaries', () => {
	beforeEach(() => (mocks.weeks = []));

	it('offers the last full week first', async () => {
		render(CoachPage);
		await expect.element(page.getByRole('heading', { name: 'Weekly summary' })).toBeVisible();
		await expect.element(page.getByText('This week so far')).not.toBeInTheDocument();
		await expect.element(page.getByText('No earlier summaries yet.')).toBeVisible();
	});

	it('keeps the summary on top once written, with the current week offered below', async () => {
		mocks.weeks = ['2026-12-14', '2026-12-07'];
		render(CoachPage);
		const top = page.getByRole('region', { name: 'Weekly summary', exact: true });
		await expect.element(top.getByText('Week of 2026-12-14')).toBeVisible();
		await expect
			.element(
				page
					.getByRole('region', { name: 'This week so far' })
					.getByRole('button', { name: 'Write summary' })
			)
			.toBeVisible();
		// Only weeks not already shown above are listed as earlier ones.
		const earlier = page.getByRole('region', { name: 'Earlier summaries' });
		await expect.element(earlier.getByText('December 7, 2026')).toBeVisible();
		await expect.element(earlier.getByText('December 14, 2026')).not.toBeInTheDocument();
	});
});
