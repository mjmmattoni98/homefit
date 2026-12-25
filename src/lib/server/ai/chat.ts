import {
	convertToModelMessages,
	createUIMessageStreamResponse,
	isStepCount,
	streamText,
	toUIMessageStream,
	tool,
	type ToolSet,
	type UIMessage
} from 'ai';
import { and, asc, desc, eq } from 'drizzle-orm';
import * as z from 'zod';
import { weekdayIndex } from '#lib/daily-goals.js';
import { MIN_COMPARED_NIGHTS, mean } from '#lib/stats.js';
import {
	mainNights,
	recordsByDay,
	sleepFactors,
	summarizePeriod,
	type Period
} from '#lib/overview.js';
import type { AiConfig } from './config';
import { buildExerciseDigest } from './digests/exercise';
import { requireDateRange } from './digests/shared';
import { aiChat, aiChatMessage } from '../db/schema';
import type { Database } from '../db/types';
import { loadDashboard, localDate } from '../dashboard';
import { loadGoalHistory } from '../daily-goals';
import { getMetricTrend } from '../google-health/records';
import { listExercises } from '../workouts';
import { AiDisabledError, AiLimitError, AiNotFoundError, AiUnavailableError } from './errors';
import { chatPrompt } from './prompts';
import { isAiEnabled, recordAiLocale, type AiLocale } from './settings';
import { consumeAiRequest, refundAiRequest } from './usage';

const MAX_MESSAGES = 200;
const MAX_MESSAGE_CHARS = 4_000;

export interface ChatSummary {
	id: string;
	title: string;
	updatedAt: Date;
}

export interface SavedChat extends ChatSummary {
	messages: UIMessage[];
}

export interface ChatContext {
	day: string;
	today: string;
	timeZone: string;
	locale: AiLocale;
}

export class ChatValidationError extends Error {
	readonly name = 'ChatValidationError';
}

function textFromMessage(message: UIMessage): string {
	return message.parts
		.flatMap((part) => (part.type === 'text' && typeof part.text === 'string' ? [part.text] : []))
		.join('\n')
		.trim();
}

export function validateNewChatMessage(message: UIMessage): string {
	if (message.role !== 'user') throw new ChatValidationError('Only user messages can be sent');
	const text = textFromMessage(message);
	if (text.length === 0) throw new ChatValidationError('Write a message before sending');
	if (text.length > MAX_MESSAGE_CHARS) {
		throw new ChatValidationError(`Messages are limited to ${MAX_MESSAGE_CHARS} characters`);
	}
	if (message.parts.some((part) => part.type !== 'text')) {
		throw new ChatValidationError('Only text chat messages are supported');
	}
	return text;
}

export async function listChats(db: Database, userId: string): Promise<ChatSummary[]> {
	return db
		.select({
			id: aiChat.id,
			title: aiChat.title,
			updatedAt: aiChat.updatedAt
		})
		.from(aiChat)
		.where(eq(aiChat.userId, userId))
		.orderBy(desc(aiChat.updatedAt))
		.limit(100);
}

async function requireChat(db: Database, userId: string, chatId: string): Promise<ChatSummary> {
	const [row] = await db
		.select({
			id: aiChat.id,
			title: aiChat.title,
			updatedAt: aiChat.updatedAt
		})
		.from(aiChat)
		.where(and(eq(aiChat.id, chatId), eq(aiChat.userId, userId)))
		.limit(1);
	if (row === undefined) throw new AiNotFoundError();
	return row;
}

export async function getChat(db: Database, userId: string, chatId: string): Promise<SavedChat> {
	const chat = await requireChat(db, userId, chatId);
	const rows = await db
		.select({
			id: aiChatMessage.id,
			role: aiChatMessage.role,
			parts: aiChatMessage.parts
		})
		.from(aiChatMessage)
		.where(eq(aiChatMessage.chatId, chatId))
		.orderBy(asc(aiChatMessage.createdAt), asc(aiChatMessage.id))
		.limit(MAX_MESSAGES);
	return {
		...chat,
		messages: rows.map((row) => ({
			id: row.id,
			role: row.role as 'user' | 'assistant',
			parts: row.parts as UIMessage['parts']
		}))
	};
}

export async function deleteChat(db: Database, userId: string, chatId: string): Promise<void> {
	const result = await db
		.delete(aiChat)
		.where(and(eq(aiChat.id, chatId), eq(aiChat.userId, userId)))
		.returning({ id: aiChat.id });
	if (result.length === 0) throw new AiNotFoundError();
}

async function prepareChat(
	db: Database,
	userId: string,
	chatId: string | null,
	message: UIMessage
): Promise<{ chat: ChatSummary; messages: UIMessage[] }> {
	const text = validateNewChatMessage(message);
	let chat: ChatSummary;
	let previous: UIMessage[] = [];
	if (chatId === null) {
		const [created] = await db
			.insert(aiChat)
			.values({ userId, title: text.slice(0, 80) })
			.returning();
		chat = created;
	} else {
		const saved = await getChat(db, userId, chatId);
		chat = saved;
		previous = saved.messages;
		if (previous.length >= MAX_MESSAGES - 1) {
			throw new ChatValidationError('This chat is full. Start a new chat to keep going.');
		}
	}
	await db.insert(aiChatMessage).values({
		id: message.id,
		chatId: chat.id,
		role: 'user',
		parts: message.parts
	});
	return { chat, messages: [...previous, message] };
}

async function saveAssistantMessage(
	db: Database,
	chatId: string,
	message: UIMessage
): Promise<void> {
	await db.insert(aiChatMessage).values({
		id: message.id,
		chatId,
		role: 'assistant',
		parts: message.parts
	});
	await db.update(aiChat).set({ updatedAt: new Date() }).where(eq(aiChat.id, chatId));
}

const rangeSchema = z.object({
	from: z.iso.date(),
	to: z.iso.date()
});

async function sleepRange(
	db: Database,
	userId: string,
	timeZone: string,
	from: string,
	to: string
) {
	const days = requireDateRange(from, to);
	const dashboard = await loadDashboard(db, userId, timeZone);
	const records = recordsByDay(dashboard.nights, dashboard.trainingDays);
	const summary = summarizePeriod(records, to, days as Period);
	return {
		from,
		to,
		nights: summary.nights.length,
		quality: summary.quality,
		asleepHours: summary.asleep === null ? null : Number((summary.asleep / 3600).toFixed(2)),
		workouts: summary.workouts,
		trainingDays: summary.trainingDays,
		volumeKg: Number(summary.volume.toFixed(1)),
		factors: sleepFactors(summary.nights, records).slice(0, 10)
	};
}

export function buildChatTools(
	db: Database,
	userId: string,
	timeZone: string,
	today: string
): ToolSet {
	return {
		sleepSummary: tool({
			description: 'Summarize Sleep Cycle sleep and training for an inclusive local-date range.',
			inputSchema: rangeSchema,
			execute: async ({ from, to }) => sleepRange(db, userId, timeZone, from, to)
		}),
		compareSleep: tool({
			description:
				'Compare sleep quality by training, Sleep Cycle note, or weekday across all available nights.',
			inputSchema: z.object({ by: z.enum(['training', 'note', 'weekday']) }),
			execute: async ({ by }) => {
				const dashboard = await loadDashboard(db, userId, timeZone);
				const nights = mainNights(dashboard.nights);
				const records = recordsByDay(nights, dashboard.trainingDays);
				if (by === 'weekday') {
					const grouped = Array.from({ length: 7 }, (_, weekday) => {
						const values = nights
							.filter((night) => weekdayIndex(night.night) === weekday)
							.map((night) => night.sleepQuality);
						return { weekday, nights: values.length, quality: mean(values) };
					});
					return { by, groups: grouped };
				}
				const factors = sleepFactors(nights, records).filter((factor) =>
					by === 'training' ? factor.kind === 'training' : factor.kind === 'note'
				);
				// Both sides of each comparison: with only the nights that have the factor, the answer
				// would read as if there were no others.
				const total = nights.reduce((sum, night) => sum + night.sleepQuality, 0);
				return {
					by,
					minimumNightsPerGroup: MIN_COMPARED_NIGHTS,
					groups: factors.map((factor) => {
						const otherNights = nights.length - factor.nights;
						return {
							label: factor.note ?? 'training days',
							nights: factor.nights,
							averageQuality: factor.nights === 0 ? null : factor.average,
							otherNights,
							otherNightsAverageQuality:
								otherNights === 0 ? null : (total - factor.average * factor.nights) / otherNights,
							comparison:
								factor.difference === null
									? 'too few nights to compare'
									: factor.clear
										? 'clear difference'
										: 'no clear difference'
						};
					})
				};
			}
		}),
		trainingSummary: tool({
			description:
				'Summarize workouts, volume, and training days for an inclusive local-date range.',
			inputSchema: rangeSchema,
			execute: async ({ from, to }) => {
				const result = await sleepRange(db, userId, timeZone, from, to);
				return {
					from,
					to,
					workouts: result.workouts,
					trainingDays: result.trainingDays,
					volumeKg: result.volumeKg
				};
			}
		}),
		listExercises: tool({
			description: 'List exercise names, modes, set counts, and last performed dates.',
			inputSchema: z.object({}),
			execute: async () =>
				(await listExercises(db, userId)).map((exercise) => ({
					title: exercise.exerciseTitle,
					mode: exercise.mode,
					sets: exercise.setsCount,
					lastPerformed: localDate(timeZone, new Date(exercise.lastPerformed))
				}))
		}),
		exerciseProgress: tool({
			description: 'Read compact progression for one exercise title.',
			inputSchema: z.object({ title: z.string().trim().min(1).max(500) }),
			execute: async ({ title }) => (await buildExerciseDigest(db, userId, title, timeZone)).data
		}),
		healthMetric: tool({
			description: 'Read Google Health daily summaries for one metric and local-date range.',
			inputSchema: rangeSchema.extend({
				type: z
					.string()
					.max(96)
					.regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
			}),
			execute: async ({ type, from, to }) =>
				getMetricTrend(db, userId, { dataType: type, fromDate: from, toDate: to })
		}),
		goalHistory: tool({
			description: 'Read daily goal completion, planned/rest days, and streaks.',
			inputSchema: rangeSchema,
			execute: async ({ from, to }) => {
				// Days still to come would read as missed.
				const lastDay = to > today ? today : to;
				const days = requireDateRange(from, lastDay);
				return loadGoalHistory(db, userId, today, days, lastDay);
			}
		})
	};
}

export async function streamChat(
	db: Database,
	ai: AiConfig,
	userId: string,
	chatId: string | null,
	message: UIMessage,
	context: ChatContext,
	abortSignal: AbortSignal
): Promise<{ response: Response; chatId: string }> {
	if (!(await isAiEnabled(db, userId))) throw new AiDisabledError();
	const consumed = await consumeAiRequest(db, userId, context.day, ai.dailyLimit);
	if (!consumed) throw new AiLimitError();

	let prepared: { chat: ChatSummary; messages: UIMessage[] };
	try {
		prepared = await prepareChat(db, userId, chatId, message);
		const model = await ai.getModel();
		const tools = buildChatTools(db, userId, context.timeZone, context.today);
		const modelMessages = await convertToModelMessages(prepared.messages, { tools });
		const result = streamText({
			model,
			system: chatPrompt(context.locale, context.today, context.timeZone),
			messages: modelMessages,
			tools,
			stopWhen: isStepCount(6),
			abortSignal,
			maxRetries: 1
		});
		await recordAiLocale(db, userId, context.locale);
		const stream = toUIMessageStream({
			stream: result.stream,
			tools,
			originalMessages: prepared.messages,
			// Answers are stored by this id; without it every one would be saved under ''.
			generateMessageId: () => crypto.randomUUID(),
			onEnd: async (event) => {
				if (event.outcome.status !== 'completed' || event.isAborted || event.isCancelled === true) {
					await refundAiRequest(db, userId, context.day);
					return;
				}
				try {
					await saveAssistantMessage(db, prepared.chat.id, event.responseMessage);
				} catch (cause) {
					console.error('[ai/chat] failed to save assistant message', cause);
				}
			}
		});
		return {
			chatId: prepared.chat.id,
			response: createUIMessageStreamResponse({
				stream,
				headers: { 'X-Chat-Id': prepared.chat.id }
			})
		};
	} catch (cause) {
		await refundAiRequest(db, userId, context.day);
		if (
			cause instanceof ChatValidationError ||
			cause instanceof AiNotFoundError ||
			cause instanceof AiDisabledError
		) {
			throw cause;
		}
		throw new AiUnavailableError({ cause });
	}
}
