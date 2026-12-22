import { eq } from 'drizzle-orm';
import { MockLanguageModelV4 } from 'ai/test';
import type { LanguageModelV4GenerateResult } from '@ai-sdk/provider';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { aiInsight, aiSettings, aiUsage, csvSettings, sleepRecord } from '../db/schema';
import { createTestDatabase, createUser, type TestDatabase } from '../testing/database';
import type { AiConfig, AiModel } from './config';
import { findDueWeeklySummaries, runWeeklyAiJob } from './weekly';

const usage = {
	inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
	outputTokens: { total: 10, text: 10, reasoning: 0 }
};

function fakeConfig(): AiConfig {
	const output = {
		headline: 'A useful week',
		points: [
			{ text: 'One sleep night was recorded.', confidence: 'low' },
			{ text: 'The quality average was 82.', confidence: 'low' },
			{ text: 'More data is needed for comparison.', confidence: 'low' }
		],
		suggestions: ['Keep recording sleep', 'Review the next full week']
	};
	const generated = {
		content: [{ type: 'text', text: JSON.stringify(output) }],
		finishReason: { unified: 'stop', raw: 'stop' },
		usage,
		warnings: []
	} satisfies LanguageModelV4GenerateResult;
	const model = new MockLanguageModelV4({ modelId: 'test/model', doGenerate: generated });
	return {
		modelId: 'test/model',
		dailyLimit: 50,
		getGateway: async () => {
			throw new Error('not used');
		},
		getModel: async () => model as unknown as AiModel
	};
}

describe('weekly AI summaries', () => {
	let test: TestDatabase;

	beforeEach(async () => {
		test = await createTestDatabase();
	});

	afterEach(async () => {
		await test.close();
	});

	it('finds enabled accounts after Monday 07:00 in each account time zone', async () => {
		const utc = await createUser(test.db);
		const madrid = await createUser(test.db);
		const newYork = await createUser(test.db);
		const disabled = await createUser(test.db);
		await test.db.insert(csvSettings).values([
			{ userId: utc, timeZone: 'UTC' },
			{ userId: madrid, timeZone: 'Europe/Madrid' },
			{ userId: newYork, timeZone: 'America/New_York' },
			{ userId: disabled, timeZone: 'UTC' }
		]);
		await test.db.insert(aiSettings).values([
			{ userId: madrid, locale: 'es' },
			{ userId: disabled, enabled: false }
		]);
		await test.db.insert(aiInsight).values({
			userId: utc,
			kind: 'weekly',
			subject: '2026-12-14',
			content: { headline: 'Existing', points: [], suggestions: [] },
			fingerprint: 'hash',
			locale: 'en',
			model: 'test/model'
		});

		expect(await findDueWeeklySummaries(test.db, new Date('2026-12-21T07:15:00Z'))).toEqual([
			{
				userId: madrid,
				timeZone: 'Europe/Madrid',
				locale: 'es',
				today: '2026-12-21',
				subject: '2026-12-14'
			}
		]);
	});

	it('writes a week again when its summary dates from before it ended', async () => {
		const userId = await createUser(test.db);
		await test.db.insert(csvSettings).values({ userId, timeZone: 'Europe/Madrid' });
		const monday = new Date('2026-12-21T07:15:00Z');
		await test.db.insert(aiInsight).values({
			userId,
			kind: 'weekly',
			subject: '2026-12-14',
			content: { headline: 'So far', points: [], suggestions: [] },
			fingerprint: 'hash',
			locale: 'en',
			model: 'test/model',
			createdAt: new Date('2026-12-17T10:00:00Z')
		});
		expect(await findDueWeeklySummaries(test.db, monday)).toMatchObject([
			{ subject: '2026-12-14' }
		]);

		// Written on Monday, after the week ended: complete, so it stays.
		await test.db.update(aiInsight).set({ createdAt: new Date('2026-12-20T23:30:00Z') });
		expect(await findDueWeeklySummaries(test.db, monday)).toEqual([]);
	});

	it('skips empty weeks, cleans usage, and generates without charging the account', async () => {
		const userId = await createUser(test.db);
		await test.db.insert(csvSettings).values({ userId, timeZone: 'UTC' });
		await test.db.insert(aiUsage).values({ userId, day: '2026-11-01', count: 3 });
		expect(await runWeeklyAiJob(test.db, fakeConfig(), new Date('2026-12-21T07:15:00Z'))).toEqual({
			generated: 0,
			skipped: 1,
			deletedUsage: 1
		});
		await test.db.insert(sleepRecord).values({
			userId,
			wentToBed: new Date('2026-12-15T22:30:00Z'),
			wokeUp: new Date('2026-12-16T06:30:00Z'),
			sleepQuality: 82,
			timeInBedSeconds: 8 * 3600,
			timeAsleepSeconds: 7.25 * 3600,
			asleepAfterSeconds: 15 * 60,
			didSnore: false,
			snoreTimeSeconds: 0
		});
		expect(
			await runWeeklyAiJob(test.db, fakeConfig(), new Date('2026-12-21T08:15:00Z'))
		).toMatchObject({ generated: 1, skipped: 0 });
		expect(await test.db.select().from(aiInsight).where(eq(aiInsight.userId, userId))).toHaveLength(
			1
		);
		expect(await test.db.select().from(aiUsage)).toEqual([]);
	});
});
