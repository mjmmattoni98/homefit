import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestDatabase, createUser, type TestDatabase } from '../testing/database';
import { aiStatus } from './settings';
import { cleanupAiUsage, consumeAiRequest, refundAiRequest } from './usage';

describe('AI request usage', () => {
	let test: TestDatabase;
	let userId: string;

	beforeEach(async () => {
		test = await createTestDatabase();
		userId = await createUser(test.db);
	});

	afterEach(async () => {
		await test.close();
	});

	it('enforces the limit atomically under concurrent consumption', async () => {
		const results = await Promise.all(
			Array.from({ length: 20 }, () => consumeAiRequest(test.db, userId, '2026-12-21', 7))
		);
		expect(results.filter(Boolean)).toHaveLength(7);
		expect(await aiStatus(test.db, userId, '2026-12-21', true, 7)).toMatchObject({
			remaining: 0
		});
	});

	it('isolates local days and refunds a failed request without going below zero', async () => {
		await consumeAiRequest(test.db, userId, '2026-12-20', 5);
		await consumeAiRequest(test.db, userId, '2026-12-21', 5);
		await consumeAiRequest(test.db, userId, '2026-12-21', 5);
		await refundAiRequest(test.db, userId, '2026-12-21');
		await refundAiRequest(test.db, userId, '2026-12-19');

		expect(await aiStatus(test.db, userId, '2026-12-20', true, 5)).toMatchObject({
			remaining: 4
		});
		expect(await aiStatus(test.db, userId, '2026-12-21', true, 5)).toMatchObject({
			remaining: 4
		});
	});

	it('cleans only usage rows at least 30 days old', async () => {
		await consumeAiRequest(test.db, userId, '2026-11-20', 5);
		await consumeAiRequest(test.db, userId, '2026-11-21', 5);
		await cleanupAiUsage(test.db, '2026-12-21');
		expect(await aiStatus(test.db, userId, '2026-11-20', true, 5)).toMatchObject({
			remaining: 5
		});
		expect(await aiStatus(test.db, userId, '2026-11-21', true, 5)).toMatchObject({
			remaining: 4
		});
	});
});
