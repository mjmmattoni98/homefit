import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { dailyGoal, sleepRecord, workout, workoutSet } from '../db/schema';
import { createTestDatabase, createUser, type TestDatabase } from '../testing/database';
import { fakeAiConfig, generatingConfig } from '../testing/fake-ai';
import { nightRow } from '../testing/sleep';
import {
	acceptSuggestion,
	dismissSuggestion,
	generateInsight,
	getInsight,
	type InsightContext
} from './insights';

const context: InsightContext = {
	timeZone: 'UTC',
	today: '2026-12-21',
	locale: 'en',
	countUsage: true
};

describe('AI insights', () => {
	let test: TestDatabase;
	let userId: string;

	beforeEach(async () => {
		test = await createTestDatabase();
		userId = await createUser(test.db);
	});

	afterEach(async () => {
		await test.close();
	});

	async function seedSleep() {
		await test.db.insert(sleepRecord).values(nightRow(userId, '2026-12-21T06:30:00Z'));
	}

	async function seedTraining() {
		const [session] = await test.db
			.insert(workout)
			.values({
				userId,
				title: 'Legs',
				startTime: new Date('2026-12-20T18:00:00Z'),
				endTime: new Date('2026-12-20T19:00:00Z')
			})
			.returning({ id: workout.id });
		await test.db.insert(workoutSet).values({
			workoutId: session.id,
			userId,
			startTime: new Date('2026-12-20T18:00:00Z'),
			exerciseTitle: 'Squat',
			setIndex: 1,
			setType: 'normal',
			weightKg: 100,
			reps: 5
		});
	}

	it('generates, saves, and replaces a structured insight', async () => {
		await seedSleep();
		const content = {
			headline: 'Sleep was steady',
			points: [
				{ text: 'Seven nights are not available yet.', confidence: 'low' },
				{ text: 'Average quality was 82.', confidence: 'medium' },
				{ text: 'The sample is small.', confidence: 'low' }
			],
			suggestions: ['Keep a consistent bedtime', 'Add more nights before comparing notes']
		};
		const saved = await generateInsight(
			test.db,
			generatingConfig(content),
			userId,
			'sleep',
			'7',
			context
		);
		expect(saved.content).toEqual(content);
		expect(saved.stale).toBe(false);

		const reloaded = await getInsight(test.db, userId, 'sleep', '7', context);
		expect(reloaded?.content).toEqual(content);
		expect(reloaded?.stale).toBe(false);
		await test.db.insert(sleepRecord).values(nightRow(userId, '2026-12-20T06:30:00Z'));
		expect((await getInsight(test.db, userId, 'sleep', '7', context))?.stale).toBe(true);
	});

	it('refunds usage and reports unavailable on model failure', async () => {
		await seedSleep();
		const failing = fakeAiConfig(1, {
			doGenerate: async () => {
				throw new Error('gateway unavailable');
			}
		});
		await expect(
			generateInsight(test.db, failing, userId, 'sleep', '7', context)
		).rejects.toMatchObject({ code: 'unavailable' });
		await expect(
			generateInsight(
				test.db,
				generatingConfig(
					{
						headline: 'You recovered well',
						points: [
							{ text: 'Point one', confidence: 'low' },
							{ text: 'Point two', confidence: 'low' },
							{ text: 'Point three', confidence: 'low' }
						],
						suggestions: ['Try again', 'Collect more data']
					},
					1
				),
				userId,
				'sleep',
				'7',
				context
			)
		).resolves.toBeDefined();
	});

	it('drops duplicate goal suggestions and handles accept/dismiss idempotently', async () => {
		const uncounted = { ...context, countUsage: false };
		await seedTraining();
		const content = {
			suggestions: [
				{
					id: '11111111-1111-4111-8111-111111111111',
					name: 'Walk',
					unit: 'minutes',
					target: 20,
					reason: 'Recent training supports a small daily habit.'
				},
				{
					id: '22222222-2222-4222-8222-222222222222',
					name: 'walk',
					unit: 'minutes',
					target: 30,
					reason: 'Duplicate name.'
				},
				{
					id: '33333333-3333-4333-8333-333333333333',
					name: 'Mobility',
					unit: 'minutes',
					target: 10,
					reason: 'A short mobility habit complements training.'
				}
			]
		};
		await generateInsight(test.db, generatingConfig(content), userId, 'goals', '', uncounted);

		await acceptSuggestion(test.db, userId, '11111111-1111-4111-8111-111111111111', '2026-12-21');
		await acceptSuggestion(test.db, userId, '11111111-1111-4111-8111-111111111111', '2026-12-21');
		await dismissSuggestion(test.db, userId, '33333333-3333-4333-8333-333333333333');

		expect(
			await test.db
				.select({ name: dailyGoal.name })
				.from(dailyGoal)
				.where(eq(dailyGoal.userId, userId))
		).toEqual([{ name: 'Walk' }]);
		const insight = await getInsight(test.db, userId, 'goals', '', uncounted);
		expect(insight?.content).toMatchObject({
			handled: {
				'11111111-1111-4111-8111-111111111111': 'accepted',
				'33333333-3333-4333-8333-333333333333': 'dismissed'
			}
		});
		expect((insight?.content as { suggestions: unknown[] }).suggestions).toHaveLength(2);
	});
});
