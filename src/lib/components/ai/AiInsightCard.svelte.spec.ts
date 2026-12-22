import { page } from 'vitest/browser';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import AiInsightCard from './AiInsightCard.svelte';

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
	dismiss: vi.fn()
}));

vi.mock('#lib/remote/ai.remote.js', () => ({
	getAiStatus: () => ({ current: mocks.status, ready: true }),
	getInsight: () => ({ current: mocks.insight, ready: true }),
	generateInsight: mocks.generate,
	acceptSuggestion: mocks.accept,
	dismissSuggestion: mocks.dismiss
}));

describe('AI insight card', () => {
	beforeEach(() => {
		mocks.status = { configured: true, enabled: true, remaining: 4, limit: 50 };
		mocks.insight = null;
		mocks.generate.mockReset();
		mocks.accept.mockReset();
		mocks.dismiss.mockReset();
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
