import * as v from 'valibot';
import { error } from '@sveltejs/kit';
import { command, getRequestEvent, query, requested } from '$app/server';
import { HOMEFIT_AI_DAILY_LIMIT } from '$app/env/private';
import { getLocale } from '#lib/paraglide/runtime.js';
import {
	acceptSuggestion as acceptGoalSuggestion,
	dismissSuggestion as dismissGoalSuggestion,
	generateInsight as createInsight,
	getInsight as loadInsight,
	listWeeklySummaries as loadWeeklySummaries
} from '#lib/server/ai/insights.js';
import {
	deleteChat as removeChat,
	getChat as loadChat,
	listChats as loadChats
} from '#lib/server/ai/chat.js';
import {
	aiStatus,
	deleteAiHistory as deleteHistory,
	setAiEnabled as persistAiEnabled
} from '#lib/server/ai/settings.js';
import { aiInsightKinds, type AiInsightKind } from '#lib/server/ai/schemas.js';
import { AiError } from '#lib/server/ai/errors.js';
import { isAiEnabled } from '#lib/server/ai/settings.js';
import { aiConfig } from '#lib/server/config.js';
import { localDate, resolveTimeZone } from '#lib/server/dashboard.js';
import { db } from '#lib/server/db/index.js';
import { requireUserId } from '#lib/server/session.js';
import { TIME_ZONE_COOKIE } from '#lib/time-zone.js';
import { getGoalDay, getGoalHistory, getGoals } from './goals.remote.js';

const insightKind = v.picklist(aiInsightKinds);
const subject = v.pipe(v.string(), v.maxLength(500));
const chatId = v.pipe(v.string(), v.uuid());
const insightInput = v.object({ kind: insightKind, subject });

function context() {
	const userId = requireUserId();
	const timeZone = resolveTimeZone(getRequestEvent().cookies.get(TIME_ZONE_COOKIE));
	const today = localDate(timeZone, new Date());
	return {
		userId,
		timeZone,
		today,
		day: today,
		locale: getLocale() === 'es' ? ('es' as const) : ('en' as const),
		countUsage: true
	};
}

function requireConfigured() {
	if (aiConfig === null) error(404, 'AI is not configured');
	return aiConfig;
}

async function requireEnabled(userId: string) {
	requireConfigured();
	if (!(await isAiEnabled(db, userId))) error(403, 'AI is turned off for this account');
}

function reportAiError(cause: unknown): never {
	if (!(cause instanceof AiError)) throw cause;
	const status = {
		'not-configured': 404,
		disabled: 403,
		'limit-reached': 429,
		'not-enough-data': 400,
		'not-found': 404,
		unavailable: 502
	}[cause.code];
	if (cause.code === 'unavailable') console.error('[ai]', cause.cause);
	error(status, cause.message);
}

async function guarded<T>(work: () => Promise<T>): Promise<T> {
	try {
		return await work();
	} catch (cause) {
		return reportAiError(cause);
	}
}

export const getAiStatus = query(async () => {
	const { userId, day } = context();
	return aiStatus(db, userId, day, aiConfig !== null, HOMEFIT_AI_DAILY_LIMIT);
});

export const getInsight = query(insightInput, async ({ kind, subject: requestedSubject }) => {
	const request = context();
	await requireEnabled(request.userId);
	return guarded(() => loadInsight(db, request.userId, kind, requestedSubject, request));
});

export const listWeeklySummaries = query(async () => {
	const { userId } = context();
	await requireEnabled(userId);
	return guarded(() => loadWeeklySummaries(db, userId));
});

export const generateInsight = command(
	insightInput,
	async ({ kind, subject: requestedSubject }) => {
		const request = context();
		const config = requireConfigured();
		const result = await guarded(() =>
			createInsight(db, config, request.userId, kind as AiInsightKind, requestedSubject, request)
		);
		await Promise.all([
			requested(getInsight, 2).refreshAll(),
			requested(getAiStatus, 0).refreshAll(),
			...(kind === 'weekly' ? [requested(listWeeklySummaries, 0).refreshAll()] : [])
		]);
		return result;
	}
);

export const acceptSuggestion = command(v.string(), async (suggestionId) => {
	const { userId, today } = context();
	await requireEnabled(userId);
	const result = await guarded(() => acceptGoalSuggestion(db, userId, suggestionId, today));
	await Promise.all([
		requested(getInsight, 2).refreshAll(),
		requested(getGoalDay, 4).refreshAll(),
		requested(getGoalHistory, 1).refreshAll(),
		requested(getGoals, 1).refreshAll()
	]);
	return result;
});

export const dismissSuggestion = command(v.string(), async (suggestionId) => {
	const { userId } = context();
	await requireEnabled(userId);
	await guarded(() => dismissGoalSuggestion(db, userId, suggestionId));
	await requested(getInsight, 2).refreshAll();
});

export const listChats = query(async () => {
	const { userId } = context();
	await requireEnabled(userId);
	return guarded(() => loadChats(db, userId));
});

export const getChat = query(chatId, async (id) => {
	const { userId } = context();
	await requireEnabled(userId);
	return guarded(() => loadChat(db, userId, id));
});

export const deleteChat = command(chatId, async (id) => {
	const { userId } = context();
	await requireEnabled(userId);
	await guarded(() => removeChat(db, userId, id));
	await requested(listChats, 0).refreshAll();
});

export const setAiEnabled = command(v.boolean(), async (enabled) => {
	requireConfigured();
	const { userId } = context();
	await persistAiEnabled(db, userId, enabled);
	void getAiStatus().refresh();
});

export const deleteAiHistory = command(async () => {
	const { userId } = context();
	await deleteHistory(db, userId);
	await Promise.all([
		requested(getInsight, 2).refreshAll(),
		requested(listWeeklySummaries, 0).refreshAll(),
		requested(listChats, 0).refreshAll()
	]);
});
