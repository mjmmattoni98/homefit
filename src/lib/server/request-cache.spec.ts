import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ locals: null as Record<string, unknown> | null }));

vi.mock('$app/server', () => ({
	getRequestEvent: () => {
		if (state.locals === null) throw new Error('Outside request');
		// Mimic SvelteKit's `derive_remote_function_event`, which returns a fresh `{ ...event }`
		// wrapper per remote call while sharing the same `locals` reference.
		return { locals: state.locals };
	}
}));

import { createGoal, listGoals, loadGoalDay, loadGoalHistory } from './daily-goals';
import { googleHealthConnection, healthDailySummary } from './db/schema';
import { listCategories, listMetrics } from './google-health/records';
import { createTestDatabase, createUser, type TestDatabase } from './testing/database';

let database: TestDatabase;
const statements: string[] = [];

beforeAll(async () => {
	database = await createTestDatabase({ logQuery: (query) => statements.push(query) });
});

afterAll(async () => {
	await database.close();
});

beforeEach(() => {
	state.locals = null;
	statements.length = 0;
});

describe('request-scoped caches keyed on event.locals', () => {
	it('shares daily-goal rules across derived request events, invalidates on write, and evicts failures', async () => {
		const { db } = database;
		const userId = await createUser(db);
		const day = '2026-11-02';
		await createGoal(db, userId, day, { name: 'Push-ups', unit: 'reps', target: 50 });

		state.locals = {};
		statements.length = 0;
		const [settings, goalDay, history] = await Promise.all([
			listGoals(db, userId, day),
			loadGoalDay(db, userId, day, day),
			loadGoalHistory(db, userId, day, 7)
		]);
		expect(settings.goals).toHaveLength(1);
		expect(goalDay.goals).toHaveLength(1);
		expect(history.days).toHaveLength(7);
		// Only one `daily_goal` rules scan ran despite three separate remote-call events.
		expect(statements.filter((q) => q.includes('from "daily_goal"'))).toHaveLength(1);

		// A mutation invalidates the cached rules for this request's `locals`.
		await createGoal(db, userId, day, { name: 'Plank', unit: 'seconds', target: 60 });
		const refreshed = await listGoals(db, userId, day);
		expect(refreshed.goals).toHaveLength(2);

		// A rejected load is evicted so a subsequent retry can succeed.
		state.locals = {};
		const failingDb = {
			select: () => {
				throw new Error('transient');
			}
		} as unknown as typeof db;
		await expect(listGoals(failingDb, userId, day)).rejects.toThrow('transient');
		expect((await listGoals(db, userId, day)).goals).toHaveLength(2);
	});

	it('shares latestSummaries across derived request events and evicts failures', async () => {
		const { db } = database;
		const userId = await createUser(db);
		const [conn] = await db
			.insert(googleHealthConnection)
			.values({ userId, status: 'active' })
			.returning({ id: googleHealthConnection.id });
		await db.insert(healthDailySummary).values({
			userId,
			dataType: 'steps',
			localDate: '2026-11-02',
			connectionId: conn.id,
			category: 'activity',
			count: 1,
			sum: 8000
		});

		state.locals = {};
		statements.length = 0;
		const [categories, metrics] = await Promise.all([
			listCategories(db, userId),
			listMetrics(db, userId, null)
		]);
		expect(categories).toEqual([{ category: 'activity', count: 1 }]);
		expect(metrics).toHaveLength(1);
		expect(statements.filter((q) => q.includes('health_daily_summary'))).toHaveLength(1);

		// A rejected scan is evicted so a retry succeeds.
		state.locals = {};
		const failingDb = {
			execute: () => Promise.reject(new Error('transient'))
		} as unknown as typeof db;
		await expect(listCategories(failingDb, userId)).rejects.toThrow('transient');
		expect(await listCategories(db, userId)).toEqual([{ category: 'activity', count: 1 }]);
	});
});
