import { page } from 'vitest/browser';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import AiInsightCard from './AiInsightCard.svelte';
import { getAiStatus, listWeeklySummaries } from '#lib/remote/ai.remote.js';

const mocks = vi.hoisted(() => ({
	status: {
		configured: true,
		enabled: true,
		remaining: 4,
		limit: 50
	},
	insight: null as null | {
		content: Record<string, unknown>;
		createdAt: Date;
		stale: boolean;
	},
	generate: vi.fn(),
	accept: vi.fn(),
	dismiss: vi.fn(),
	/** What each command asked the server to refresh. */
	updates: vi.fn()
}));

/** A remote command: a promise that also takes the queries to refresh. */
function command(run: (...args: unknown[]) => unknown) {
	return (...args: unknown[]) => {
		const result = Promise.resolve(run(...args));
		result.catch(() => {});
		return Object.assign(result, {
			updates: (...queries: unknown[]) => {
				mocks.updates(...queries);
				return result;
			}
		});
	};
}

vi.mock('#lib/remote/ai.remote.js', () => ({
	getAiStatus: () => ({ current: mocks.status, ready: true }),
	getInsight: (input: unknown) => ({ input, current: mocks.insight, ready: true }),
	listWeeklySummaries: () => ({ current: [], ready: true }),
	generateInsight: command(mocks.generate),
	acceptSuggestion: command(mocks.accept),
	dismissSuggestion: command(mocks.dismiss)
}));
vi.mock('#lib/remote/goals.remote.js', () => ({
	getGoalDay: vi.fn(),
	getGoalHistory: vi.fn(),
	getGoals: vi.fn()
}));

describe('AI insight card', () => {
	beforeEach(() => {
		mocks.status = { configured: true, enabled: true, remaining: 4, limit: 50 };
		mocks.insight = null;
		mocks.generate.mockReset();
		mocks.accept.mockReset();
		mocks.dismiss.mockReset();
		mocks.updates.mockReset();
	});

	it('shows the action when there is no saved answer', async () => {
		render(AiInsightCard, {
			kind: 'sleep',
			subject: '7',
			title: 'Explain sleep',
			description: 'A useful explanation.',
			action: 'Explain'
		});
		await page.getByRole('button', { name: 'Explain' }).click();
		expect(mocks.generate).toHaveBeenCalledWith({ kind: 'sleep', subject: '7' });
		// Without these the answer is saved but never appears.
		expect(mocks.updates).toHaveBeenCalledWith(
			expect.objectContaining({ input: { kind: 'sleep', subject: '7' } }),
			getAiStatus
		);
	});

	it('also refreshes the list of weeks after a weekly summary', async () => {
		render(AiInsightCard, {
			kind: 'weekly',
			subject: '2026-12-14',
			title: 'Weekly summary',
			description: 'A review.',
			action: 'Write summary'
		});
		await page.getByRole('button', { name: 'Write summary' }).click();
		expect(mocks.updates.mock.calls[0]).toContain(listWeeklySummaries);
	});

	it('shows confidence, stale and next-session state for a saved answer', async () => {
		mocks.insight = {
			createdAt: new Date('2026-12-21T12:00:00Z'),
			stale: true,
			content: {
				headline: 'Progress is steady',
				points: [
					{ text: 'One point', confidence: 'low' },
					{ text: 'Two point', confidence: 'medium' },
					{ text: 'Three point', confidence: 'high' }
				],
				suggestions: ['Keep the load steady', 'Recheck after a session'],
				nextSession: { weightKg: 82.5, reps: 5, note: 'A small increase.' }
			}
		};
		render(AiInsightCard, {
			kind: 'exercise',
			subject: 'Squat',
			title: 'Exercise coach',
			description: 'Progress summary.',
			action: 'Explain progress'
		});
		await expect.element(page.getByText('New data since this was written')).toBeInTheDocument();
		await expect.element(page.getByText('Low confidence')).toBeInTheDocument();
		await expect.element(page.getByText('Next session')).toBeInTheDocument();
		await expect.element(page.getByRole('button', { name: 'Refresh' })).toBeInTheDocument();
	});

	it('accepts and ignores goal suggestions without recreating handled cards', async () => {
		mocks.insight = {
			createdAt: new Date('2026-12-21T12:00:00Z'),
			stale: false,
			content: {
				suggestions: [
					{
						id: '11111111-1111-4111-8111-111111111111',
						name: 'Walk',
						unit: 'minutes',
						target: 20,
						reason: 'Recent activity supports it.'
					}
				],
				handled: {}
			}
		};
		render(AiInsightCard, {
			kind: 'goals',
			subject: '',
			title: 'Goal suggestions',
			description: 'Small daily targets.',
			action: 'Suggest goals'
		});
		await page.getByRole('button', { name: 'Accept' }).click();
		expect(mocks.accept).toHaveBeenCalledWith('11111111-1111-4111-8111-111111111111');
		expect(mocks.updates.mock.calls[0]).toHaveLength(4);
	});

	it.each([
		['Accept', mocks.accept],
		['Ignore', mocks.dismiss]
	])('keeps the suggestions when %s fails, so it can be tried again', async (name, action) => {
		mocks.insight = {
			createdAt: new Date('2026-12-21T12:00:00Z'),
			stale: false,
			content: {
				suggestions: [
					{ id: 'walk', name: 'Walk', unit: 'minutes', target: 20, reason: 'Recent activity.' }
				],
				handled: {}
			}
		};
		action.mockRejectedValueOnce(new TypeError('Failed to fetch'));
		render(AiInsightCard, {
			kind: 'goals',
			subject: '',
			title: 'Goal suggestions',
			description: 'Small daily targets.',
			action: 'Suggest goals'
		});
		const button = page.getByRole('button', { name });
		await button.click();
		await expect
			.element(page.getByText('Your answer was not saved. Try again.'))
			.toBeInTheDocument();
		await button.click();
		expect(action).toHaveBeenCalledTimes(2);
		await expect
			.element(page.getByText('Your answer was not saved. Try again.'))
			.not.toBeInTheDocument();
		expect(mocks.generate).not.toHaveBeenCalled();
	});

	it('says so when every goal suggestion has been answered', async () => {
		const id = '11111111-1111-4111-8111-111111111111';
		mocks.insight = {
			createdAt: new Date('2026-12-21T12:00:00Z'),
			stale: false,
			content: {
				suggestions: [
					{ id, name: 'Walk', unit: 'minutes', target: 20, reason: 'Recent activity.' }
				],
				handled: { [id]: 'accepted' }
			}
		};
		render(AiInsightCard, {
			kind: 'goals',
			subject: '',
			title: 'Goal suggestions',
			description: 'Small daily targets.',
			action: 'Suggest goals'
		});
		await expect.element(page.getByRole('heading', { name: 'Goal suggestions' })).toBeVisible();
		await expect
			.element(page.getByText('All suggestions handled. Refresh for new ones.'))
			.toBeInTheDocument();
	});

	it('disables generation at the daily limit', async () => {
		mocks.status = { configured: true, enabled: true, remaining: 0, limit: 50 };
		render(AiInsightCard, {
			kind: 'sleep' as const,
			subject: '7',
			title: 'Explain sleep',
			description: 'A useful explanation.',
			action: 'Explain'
		});
		await expect
			.element(page.getByText("You've used today's AI requests. Try again tomorrow."))
			.toBeInTheDocument();
	});

	it('shows a not-enough-data result without an unavailable error', async () => {
		mocks.status = { configured: true, enabled: true, remaining: 1, limit: 50 };
		mocks.generate.mockRejectedValueOnce({ status: 400 });
		render(AiInsightCard, {
			kind: 'sleep',
			subject: '7',
			title: 'Explain sleep',
			description: 'A useful explanation.',
			action: 'Explain'
		});
		await page.getByRole('button', { name: 'Explain' }).click();
		await expect.element(page.getByText('Not enough data yet.')).toBeInTheDocument();
	});
});
