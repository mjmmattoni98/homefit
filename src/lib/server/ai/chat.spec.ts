import { convertArrayToReadableStream, MockLanguageModelV4 } from 'ai/test';
import type { LanguageModelV4StreamPart, LanguageModelV4StreamResult } from '@ai-sdk/provider';
import type { UIMessage } from 'ai';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { aiChat, aiChatMessage, sleepRecord, workout, workoutSet } from '../db/schema';
import { addEntry, createGoal, setSchedule } from '../daily-goals';
import { createTestDatabase, createUser, type TestDatabase } from '../testing/database';
import { buildChatTools, deleteChat, getChat, listChats, streamChat } from './chat';
import type { AiConfig, AiModel } from './config';
import { chatPrompt } from './prompts';

const usage = {
	inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
	outputTokens: { total: 10, text: 10, reasoning: 0 }
};

function streamingConfig(limit = 5): AiConfig {
	const chunks: LanguageModelV4StreamPart[] = [
		{ type: 'stream-start', warnings: [] },
		{ type: 'response-metadata', id: 'response-1', modelId: 'test/model' },
		{ type: 'text-start', id: 'text-1' },
		{ type: 'text-delta', id: 'text-1', delta: 'A short answer.' },
		{ type: 'text-end', id: 'text-1' },
		{ type: 'finish', finishReason: { unified: 'stop', raw: 'stop' }, usage }
	];
	const result: LanguageModelV4StreamResult = {
		stream: convertArrayToReadableStream(chunks)
	};
	const model = new MockLanguageModelV4({ modelId: 'test/model', doStream: result });
	return {
		modelId: 'test/model',
		dailyLimit: limit,
		getGateway: async () => {
			throw new Error('not used');
		},
		getModel: async () => model as unknown as AiModel
	};
}

function userMessage(id: string, text: string): UIMessage {
	return { id, role: 'user', parts: [{ type: 'text', text }] };
}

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

	it('compares nights with a factor to the others, even when there are too few', async () => {
		await test.db.insert(sleepRecord).values(
			[80, 70, 60].map((sleepQuality, index) => ({
				userId,
				wentToBed: new Date(`2026-12-1${index}T22:30:00Z`),
				wokeUp: new Date(`2026-12-1${index + 1}T06:30:00Z`),
				sleepQuality,
				timeInBedSeconds: 8 * 3600,
				timeAsleepSeconds: 7 * 3600,
				asleepAfterSeconds: 600,
				didSnore: false,
				snoreTimeSeconds: 0
			}))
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
		const context = {
			day: '2026-12-21',
			today: '2026-12-21',
			timeZone: 'UTC',
			locale: 'en' as const
		};
		const ask = async (chatId: string | null, id: string) => {
			const sent = await streamChat(
				test.db,
				streamingConfig(),
				userId,
				chatId,
				userMessage(id, 'How did I sleep?'),
				context,
				new AbortController().signal
			);
			await sent.response.text();
			return sent.chatId;
		};
		const first = await ask(null, 'user-1');
		await ask(first, 'user-2');
		const second = await ask(null, 'user-3');

		const roles = async (id: string) =>
			(await getChat(test.db, userId, id)).messages.map((message) => message.role);
		expect(await roles(first)).toEqual(['user', 'assistant', 'user', 'assistant']);
		expect(await roles(second)).toEqual(['user', 'assistant']);
	});

	it('streams and saves only authenticated chat history', async () => {
		const otherUser = await createUser(test.db);
		const { response, chatId } = await streamChat(
			test.db,
			streamingConfig(),
			userId,
			null,
			userMessage('user-1', 'How did I sleep?'),
			{
				day: '2026-12-21',
				today: '2026-12-21',
				timeZone: 'UTC',
				locale: 'en'
			},
			new AbortController().signal
		);
		expect(response.headers.get('X-Chat-Id')).toBe(chatId);
		expect(await response.text()).toContain('A short answer.');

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
		const config = streamingConfig(1);
		await streamChat(
			test.db,
			config,
			userId,
			null,
			userMessage('user-1', 'One'),
			{
				day: '2026-12-21',
				today: '2026-12-21',
				timeZone: 'UTC',
				locale: 'en'
			},
			new AbortController().signal
		).then(async ({ response }) => response.text());
		await expect(
			streamChat(
				test.db,
				config,
				userId,
				null,
				userMessage('user-2', 'Two'),
				{
					day: '2026-12-21',
					today: '2026-12-21',
					timeZone: 'UTC',
					locale: 'en'
				},
				new AbortController().signal
			)
		).rejects.toMatchObject({ code: 'limit-reached' });
		await expect(
			streamChat(
				test.db,
				streamingConfig(),
				userId,
				null,
				userMessage('user-long', 'x'.repeat(4_001)),
				{
					day: '2026-12-22',
					today: '2026-12-22',
					timeZone: 'UTC',
					locale: 'en'
				},
				new AbortController().signal
			)
		).rejects.toBeInstanceOf(Error);
	});

	it('exposes only read-only data tools bounded to 366 days', async () => {
		await test.db.insert(sleepRecord).values({
			userId,
			wentToBed: new Date('2026-12-20T22:30:00Z'),
			wokeUp: new Date('2026-12-21T06:30:00Z'),
			sleepQuality: 82,
			timeInBedSeconds: 8 * 3600,
			timeAsleepSeconds: 7.25 * 3600,
			asleepAfterSeconds: 15 * 60,
			didSnore: false,
			snoreTimeSeconds: 0
		});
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
		expect(result).toMatchObject({ nights: 1, quality: 82 });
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
		await expect(
			streamChat(
				test.db,
				streamingConfig(),
				userId,
				chat.id,
				userMessage('too-many', 'One more'),
				{
					day: '2026-12-21',
					today: '2026-12-21',
					timeZone: 'UTC',
					locale: 'en'
				},
				new AbortController().signal
			)
		).rejects.toBeInstanceOf(Error);
		expect((await getChat(test.db, userId, chat.id)).messages).toHaveLength(199);
	});
});
