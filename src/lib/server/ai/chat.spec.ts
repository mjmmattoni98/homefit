import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { aiChat, aiChatMessage, sleepRecord, workout, workoutSet } from '../db/schema';
import { addEntry, createGoal, setSchedule } from '../daily-goals';
import { createTestDatabase, createUser, type TestDatabase } from '../testing/database';
import { streamingConfig } from '../testing/fake-ai';
import { nightRow } from '../testing/sleep';
import { buildChatTools, deleteChat, getChat, listChats, streamChat } from './chat';
import { ChatValidationError } from './errors';
import { chatPrompt } from './prompts';

describe('AI chat', () => {
	let test: TestDatabase;
	let userId: string;

	beforeEach(async () => {
		test = await createTestDatabase();
		userId = await createUser(test.db);
	});

	afterEach(async () => {
		await test.close();
	});

	/** Sends one message and reads the answer to its end, which saves it. */
	async function ask(
		chatId: string | null,
		text: string,
		{ config = streamingConfig('A short answer.'), today = '2026-12-21' } = {}
	) {
		const sent = await streamChat(
			test.db,
			config,
			userId,
			chatId,
			{ id: crypto.randomUUID(), role: 'user', parts: [{ type: 'text', text }] },
			{ today, timeZone: 'UTC', locale: 'en' },
			new AbortController().signal
		);
		return { ...sent, body: await sent.response.text() };
	}

	it('compares nights with a factor to the others, even when there are too few', async () => {
		await test.db
			.insert(sleepRecord)
			.values(
				[80, 70, 60].map((sleepQuality, index) =>
					nightRow(userId, `2026-12-1${index + 1}T06:30:00Z`, { sleepQuality })
				)
			);
		const [session] = await test.db
			.insert(workout)
			.values({
				userId,
				title: 'Push',
				startTime: new Date('2026-12-10T18:00:00Z'),
				endTime: new Date('2026-12-10T19:00:00Z')
			})
			.returning({ id: workout.id });
		await test.db.insert(workoutSet).values({
			workoutId: session.id,
			userId,
			startTime: new Date('2026-12-10T18:00:00Z'),
			exerciseTitle: 'Bench Press',
			setIndex: 0,
			setType: 'normal',
			weightKg: 60,
			reps: 5
		});
		const result = await buildChatTools(
			test.db,
			userId,
			'UTC',
			'2026-12-21'
		).compareSleep.execute?.({ by: 'training' }, { toolCallId: 'call', messages: [], context: {} });
		expect(result).toMatchObject({
			minimumNightsPerGroup: 10,
			groups: [
				{
					nights: 1,
					averageQuality: 80,
					otherNights: 2,
					otherNightsAverageQuality: 65,
					comparison: 'too few nights to compare'
				}
			]
		});
	});

	it('tells the model which day it is', () => {
		expect(chatPrompt('es', '2026-12-22', 'Europe/Madrid')).toMatch(
			/Spanish[\s\S]*Tuesday 2026-12-22 in Europe\/Madrid/
		);
	});

	it('saves every answer, in one chat and across chats', async () => {
		const { chatId: first } = await ask(null, 'How did I sleep?');
		await ask(first, 'How did I sleep?');
		const { chatId: second } = await ask(null, 'How did I sleep?');

		const roles = async (id: string) =>
			(await getChat(test.db, userId, id)).messages.map((message) => message.role);
		expect(await roles(first)).toEqual(['user', 'assistant', 'user', 'assistant']);
		expect(await roles(second)).toEqual(['user', 'assistant']);
	});

	it('streams and saves only authenticated chat history', async () => {
		const otherUser = await createUser(test.db);
		const { response, chatId, body } = await ask(null, 'How did I sleep?');
		expect(response.headers.get('X-Chat-Id')).toBe(chatId);
		expect(body).toContain('A short answer.');

		const chat = await getChat(test.db, userId, chatId);
		expect(chat.title).toBe('How did I sleep?');
		expect(chat.messages).toHaveLength(2);
		expect(chat.messages[1].role).toBe('assistant');
		expect(await listChats(test.db, userId)).toHaveLength(1);
		await expect(getChat(test.db, otherUser, chatId)).rejects.toMatchObject({
			code: 'not-found'
		});
		await expect(deleteChat(test.db, otherUser, chatId)).rejects.toMatchObject({
			code: 'not-found'
		});
		await deleteChat(test.db, userId, chatId);
		expect(await listChats(test.db, userId)).toEqual([]);
	});

	it('rejects oversized messages and enforces the request cap', async () => {
		const config = streamingConfig('A short answer.', 1);
		await ask(null, 'One', { config });
		await expect(ask(null, 'Two', { config })).rejects.toMatchObject({ code: 'limit-reached' });
		await expect(ask(null, 'x'.repeat(4_001), { today: '2026-12-22' })).rejects.toBeInstanceOf(
			ChatValidationError
		);
	});

	it('exposes only read-only data tools bounded to 366 days', async () => {
		await test.db.insert(sleepRecord).values(nightRow(userId, '2026-12-21T06:30:00Z'));
		const tools = buildChatTools(test.db, userId, 'UTC', '2026-12-21');
		expect(Object.keys(tools)).toEqual([
			'sleepSummary',
			'compareSleep',
			'trainingSummary',
			'listExercises',
			'exerciseProgress',
			'healthMetric',
			'goalHistory'
		]);
		const execute = tools.sleepSummary.execute;
		expect(execute).toBeDefined();
		const result = await execute?.(
			{ from: '2026-12-15', to: '2026-12-21' },
			{ toolCallId: 'call-1', messages: [], context: {} }
		);
		expect(result).toMatchObject({ nights: 1, quality: 80 });
		await expect(
			execute?.(
				{ from: '2020-01-01', to: '2026-12-21' },
				{ toolCallId: 'call-2', messages: [], context: {} }
			)
		).rejects.toThrow('date range');
	});

	it('reads past goal days as finished and leaves out days still to come', async () => {
		const goalId = await createGoal(test.db, userId, '2026-12-14', {
			name: 'Walk',
			unit: 'minutes',
			target: 20
		});
		await setSchedule(test.db, userId, '2026-12-14', 127);
		await addEntry(test.db, userId, '2026-12-21', { goalId, day: '2026-12-15', amount: 20 });
		const { goalHistory } = buildChatTools(test.db, userId, 'UTC', '2026-12-21');
		const read = (from: string, to: string) =>
			goalHistory.execute?.({ from, to }, { toolCallId: 'call-1', messages: [], context: {} });

		expect(await read('2026-12-15', '2026-12-16')).toMatchObject({
			days: [{ status: 'done' }, { status: 'missed' }],
			currentStreak: 0
		});
		expect(await read('2026-12-20', '2026-12-27')).toMatchObject({
			days: [
				{ day: '2026-12-20', status: 'missed' },
				{ day: '2026-12-21', status: 'in-progress' }
			]
		});
	});

	it('keeps a chat below the 200-message ceiling', async () => {
		const [chat] = await test.db
			.insert(aiChat)
			.values({ userId, title: 'Full chat' })
			.returning({ id: aiChat.id });
		await test.db.insert(aiChatMessage).values(
			Array.from({ length: 199 }, (_, index) => ({
				id: `message-${index}`,
				chatId: chat.id,
				role: index % 2 === 0 ? 'user' : 'assistant',
				parts: [{ type: 'text', text: 'Existing' }]
			}))
		);
		await expect(ask(chat.id, 'One more')).rejects.toBeInstanceOf(ChatValidationError);
		expect((await getChat(test.db, userId, chat.id)).messages).toHaveLength(199);
	});
});
