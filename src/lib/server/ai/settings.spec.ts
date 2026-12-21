import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { aiChat, aiChatMessage, aiInsight, aiSettings } from '../db/schema';
import { createTestDatabase, createUser, type TestDatabase } from '../testing/database';
import { aiStatus, deleteAiHistory, isAiEnabled, recordAiLocale, setAiEnabled } from './settings';

describe('AI settings', () => {
	let test: TestDatabase;
	let userId: string;

	beforeEach(async () => {
		test = await createTestDatabase();
		userId = await createUser(test.db);
	});

	afterEach(async () => {
		await test.close();
	});

	it('defaults to enabled and reports the configured request budget', async () => {
		expect(await isAiEnabled(test.db, userId)).toBe(true);
		expect(await aiStatus(test.db, userId, '2026-12-21', true, 50)).toEqual({
			configured: true,
			enabled: true,
			remaining: 50,
			limit: 50
		});
	});

	it('persists opt-out while locale updates preserve the switch', async () => {
		await setAiEnabled(test.db, userId, false);
		await recordAiLocale(test.db, userId, 'es');
		expect(
			await test.db.select().from(aiSettings).where(eq(aiSettings.userId, userId))
		).toMatchObject([{ enabled: false, locale: 'es' }]);
		expect((await aiStatus(test.db, userId, '2026-12-21', true, 12)).enabled).toBe(false);
	});

	it('deletes insights and chats without deleting fitness settings', async () => {
		await test.db.insert(aiInsight).values({
			userId,
			kind: 'weekly',
			subject: '2026-12-15',
			content: { headline: 'Week' },
			fingerprint: 'hash',
			locale: 'en',
			model: 'test/model'
		});
		const [chat] = await test.db
			.insert(aiChat)
			.values({ userId, title: 'Question' })
			.returning({ id: aiChat.id });
		await test.db.insert(aiChatMessage).values({
			id: 'message-1',
			chatId: chat.id,
			role: 'user',
			parts: [{ type: 'text', text: 'Question' }]
		});
		await setAiEnabled(test.db, userId, false);

		await deleteAiHistory(test.db, userId);

		expect(await test.db.select().from(aiInsight)).toEqual([]);
		expect(await test.db.select().from(aiChat)).toEqual([]);
		expect(await test.db.select().from(aiChatMessage)).toEqual([]);
		expect(await test.db.select().from(aiSettings)).toMatchObject([{ enabled: false }]);
	});
});
