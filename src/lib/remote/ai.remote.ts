import * as v from 'valibot';
import { error } from '@sveltejs/kit';
import { command, query, requested } from '$app/server';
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
	isAiEnabled,
	setAiEnabled as persistAiEnabled
} from '#lib/server/ai/settings.js';
import { aiInsightKinds, type AiInsightKind } from '#lib/server/ai/schemas.js';
import { reportAiError } from '#lib/server/ai/errors.js';
import { aiConfig } from '#lib/server/config.js';
import { db } from '#lib/server/db/index.js';
import { requestContext } from '#lib/server/session.js';
import { getGoalDay, getGoalHistory, getGoals } from './goals.remote.js';

const insightKind = v.picklist(aiInsightKinds);
const subject = v.pipe(v.string(), v.maxLength(500));
const chatId = v.pipe(v.string(), v.uuid());
const insightInput = v.object({ kind: insightKind, subject });

const context = () => ({ ...requestContext(), locale: getLocale(), countUsage: true });

function requireConfigured() {
	if (aiConfig === null) error(404, 'AI is not configured');
	return aiConfig;
}

async function requireEnabled(userId: string) {
	requireConfigured();
	if (!(await isAiEnabled(db, userId))) error(403, 'AI is turned off for this account');
}

async function guarded<T>(work: () => Promise<T>): Promise<T> {
	try {
		return await work();
	} catch (cause) {
		return reportAiError(cause);
	}
}

export const getAiStatus = query(async () => {
	const { userId, today } = context();
	return aiStatus(db, userId, today, aiConfig !== null, HOMEFIT_AI_DAILY_LIMIT);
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
			requested(getAiStatus, 1).refreshAll(),
			requested(listWeeklySummaries, 1).refreshAll()
		]);
		return result;
	}
);

export const acceptSuggestion = command(v.string(), async (suggestionId) => {
	const { userId, today } = context();
	await requireEnabled(userId);
	await guarded(() => acceptGoalSuggestion(db, userId, suggestionId, today));
	await Promise.all([
		requested(getInsight, 2).refreshAll(),
		requested(getGoalDay, 4).refreshAll(),
		requested(getGoalHistory, 1).refreshAll(),
		requested(getGoals, 1).refreshAll()
	]);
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
	await requested(listChats, 1).refreshAll();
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
		requested(listWeeklySummaries, 1).refreshAll(),
		requested(listChats, 1).refreshAll()
	]);
});
