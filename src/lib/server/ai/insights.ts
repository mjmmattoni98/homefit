import { and, desc, eq } from 'drizzle-orm';
import { NoObjectGeneratedError, Output, generateText } from 'ai';
import { weekStart } from '#lib/days.js';
import type { Period } from '#lib/overview.js';
import { listGoals, createGoal } from '../daily-goals';
import { aiInsight } from '../db/schema';
import type { Database } from '../db/types';
import type { AiConfig, AiModel } from './config';
import { buildExerciseDigest } from './digests/exercise';
import { fingerprint } from './digests/fingerprint';
import { buildGoalsDigest } from './digests/goals';
import { buildSleepDigest } from './digests/sleep';
import { buildWeeklyDigest } from './digests/weekly';
import {
	AiDisabledError,
	AiLimitError,
	AiNotEnoughDataError,
	AiNotFoundError,
	AiUnavailableError
} from './errors';
import { insightPrompt } from './prompts';
import { findWritingProblem } from './quality';
import {
	goalsInsightSchema,
	insightSchema,
	storedInsightSchema,
	type AiInsightKind,
	type GoalsAnswer,
	type GoalsInsightContent,
	type InsightContent
} from './schemas';
import { isAiEnabled, recordAiLocale, type AiLocale } from './settings';
import { consumeAiRequest, refundAiRequest } from './usage';

const PERIODS = new Map<string, Period>([
	['7', 7],
	['30', 30],
	['90', 90],
	['365', 365],
	['all', 'all']
]);

export interface InsightContext {
	timeZone: string;
	today: string;
	day: string;
	locale: AiLocale;
	countUsage: boolean;
}

export interface SavedInsight {
	kind: AiInsightKind;
	subject: string;
	content: InsightContent;
	fingerprint: string;
	createdAt: Date;
	locale: AiLocale;
	model: string;
	stale: boolean;
}

export interface WeeklySummary {
	subject: string;
	content: InsightContent;
	createdAt: Date;
	locale: AiLocale;
	model: string;
}

async function buildDigest(
	db: Database,
	userId: string,
	kind: AiInsightKind,
	subject: string,
	context: InsightContext
) {
	switch (kind) {
		case 'sleep': {
			const period = PERIODS.get(subject);
			if (period === undefined) throw new AiNotFoundError();
			return buildSleepDigest(db, userId, context.timeZone, period);
		}
		case 'exercise':
			if (subject.length === 0 || subject.length > 500) throw new AiNotFoundError();
			return buildExerciseDigest(db, userId, subject);
		case 'goals':
			if (subject !== '') throw new AiNotFoundError();
			return buildGoalsDigest(db, userId, context.today, context.timeZone);
		case 'weekly':
			if (!/^\d{4}-\d{2}-\d{2}$/.test(subject) || weekStart(subject) !== subject) {
				throw new AiNotFoundError();
			}
			return buildWeeklyDigest(db, userId, context.timeZone, subject, context.today);
	}
}

function parseSavedContent(kind: AiInsightKind, content: unknown): InsightContent {
	return storedInsightSchema(kind).parse(content) as InsightContent;
}

export async function getInsight(
	db: Database,
	userId: string,
	kind: AiInsightKind,
	subject: string,
	context: InsightContext
): Promise<SavedInsight | null> {
	const [row] = await db
		.select()
		.from(aiInsight)
		.where(
			and(eq(aiInsight.userId, userId), eq(aiInsight.kind, kind), eq(aiInsight.subject, subject))
		)
		.limit(1);
	if (row === undefined) return null;
	const digest = await buildDigest(db, userId, kind, subject, context);
	return {
		kind,
		subject,
		content: parseSavedContent(kind, row.content),
		fingerprint: row.fingerprint,
		createdAt: row.createdAt,
		locale: row.locale as AiLocale,
		model: row.model,
		stale: fingerprint(digest.data) !== row.fingerprint
	};
}

export async function listWeeklySummaries(db: Database, userId: string): Promise<WeeklySummary[]> {
	const rows = await db
		.select()
		.from(aiInsight)
		.where(and(eq(aiInsight.userId, userId), eq(aiInsight.kind, 'weekly')))
		.orderBy(desc(aiInsight.subject))
		.limit(52);
	return rows.map((row) => ({
		subject: row.subject,
		content: parseSavedContent('weekly', row.content),
		createdAt: row.createdAt,
		locale: row.locale as AiLocale,
		model: row.model
	}));
}

async function sanitizeGoalAnswer(
	db: Database,
	userId: string,
	answer: GoalsAnswer,
	today: string
): Promise<GoalsInsightContent> {
	const existing = await listGoals(db, userId, today);
	const names = new Set(existing.goals.map((goal) => goal.name.trim().toLocaleLowerCase()));
	const ids = new Set<string>();
	const suggestions = answer.suggestions.filter((suggestion) => {
		const key = suggestion.name.trim().toLocaleLowerCase();
		if (names.has(key) || ids.has(suggestion.id)) return false;
		names.add(key);
		ids.add(suggestion.id);
		return true;
	});
	return goalsInsightSchema.parse({ suggestions, handled: {} });
}

const MAX_ATTEMPTS = 3;

/**
 * Asks for an answer, and asks again when it does not fit the schema or is not fit to read. Small
 * models now and then fill a field with a placeholder or their own notes.
 */
async function writeAnswer(
	model: AiModel,
	kind: AiInsightKind,
	context: InsightContext,
	data: unknown
): Promise<InsightContent | GoalsAnswer> {
	const prompt = insightPrompt(kind, context.locale, data, context.today);
	const abortSignal = AbortSignal.timeout(75_000);
	for (let attempt = 1; ; attempt++) {
		let problem: string;
		try {
			const { output } = await generateText({
				model,
				system: prompt.system,
				prompt: prompt.prompt,
				output: Output.object({ schema: insightSchema(kind), name: `homefit_${kind}` }),
				reasoning: 'low',
				abortSignal,
				maxRetries: 1
			});
			const found = findWritingProblem(kind, output, prompt.prompt);
			if (found === null) return output;
			problem = found;
		} catch (cause) {
			if (!NoObjectGeneratedError.isInstance(cause)) throw cause;
			problem = 'does not fit the schema';
		}
		// The text may quote personal data, so the log only says which rule it broke.
		console.warn(`[ai] ${kind} answer ${attempt} rejected: ${problem.split(':')[0]}`);
		if (attempt === MAX_ATTEMPTS) throw new Error('The model kept returning unusable answers');
	}
}

export async function generateInsight(
	db: Database,
	ai: AiConfig,
	userId: string,
	kind: AiInsightKind,
	subject: string,
	context: InsightContext
): Promise<SavedInsight> {
	if (!(await isAiEnabled(db, userId))) throw new AiDisabledError();
	const digest = await buildDigest(db, userId, kind, subject, context);
	if (digest.empty) throw new AiNotEnoughDataError();

	let consumed = false;
	if (context.countUsage) {
		consumed = await consumeAiRequest(db, userId, context.day, ai.dailyLimit);
		if (!consumed) throw new AiLimitError();
	}

	try {
		const model = await ai.getModel();
		const output = await writeAnswer(model, kind, context, digest.data);
		const parsed =
			kind === 'goals'
				? await sanitizeGoalAnswer(db, userId, output as GoalsAnswer, context.today)
				: (storedInsightSchema(kind).parse(output) as InsightContent);
		const digestFingerprint = fingerprint(digest.data);
		await db
			.insert(aiInsight)
			.values({
				userId,
				kind,
				subject,
				content: parsed as Record<string, unknown>,
				fingerprint: digestFingerprint,
				locale: context.locale,
				model: ai.modelId
			})
			.onConflictDoUpdate({
				target: [aiInsight.userId, aiInsight.kind, aiInsight.subject],
				set: {
					content: parsed as Record<string, unknown>,
					fingerprint: digestFingerprint,
					locale: context.locale,
					model: ai.modelId,
					createdAt: new Date()
				}
			});
		await recordAiLocale(db, userId, context.locale);
		return {
			kind,
			subject,
			content: parsed,
			fingerprint: digestFingerprint,
			createdAt: new Date(),
			locale: context.locale,
			model: ai.modelId,
			stale: false
		};
	} catch (cause) {
		if (consumed) await refundAiRequest(db, userId, context.day);
		if (
			cause instanceof AiNotEnoughDataError ||
			cause instanceof AiDisabledError ||
			cause instanceof AiLimitError ||
			cause instanceof AiNotFoundError
		) {
			throw cause;
		}
		throw new AiUnavailableError({ cause });
	}
}

async function loadGoalInsight(db: Database, userId: string): Promise<GoalsInsightContent | null> {
	const [row] = await db
		.select({ content: aiInsight.content })
		.from(aiInsight)
		.where(
			and(eq(aiInsight.userId, userId), eq(aiInsight.kind, 'goals'), eq(aiInsight.subject, ''))
		)
		.orderBy(desc(aiInsight.createdAt))
		.limit(1);
	return row === undefined ? null : goalsInsightSchema.parse(row.content);
}

export async function acceptSuggestion(
	db: Database,
	userId: string,
	suggestionId: string,
	today: string
): Promise<{ goalId: string | null }> {
	const content = await loadGoalInsight(db, userId);
	if (content === null) throw new AiNotFoundError();
	const suggestion = content.suggestions.find((item) => item.id === suggestionId);
	if (suggestion === undefined) throw new AiNotFoundError();
	if (content.handled[suggestionId] !== undefined) return { goalId: null };
	const goalId = await createGoal(db, userId, today, {
		name: suggestion.name,
		unit: suggestion.unit,
		target: suggestion.target,
		tracksSpeed: false
	});
	await db
		.update(aiInsight)
		.set({
			content: {
				...content,
				handled: { ...content.handled, [suggestionId]: 'accepted' }
			}
		})
		.where(
			and(eq(aiInsight.userId, userId), eq(aiInsight.kind, 'goals'), eq(aiInsight.subject, ''))
		);
	return { goalId };
}

export async function dismissSuggestion(
	db: Database,
	userId: string,
	suggestionId: string
): Promise<void> {
	const content = await loadGoalInsight(db, userId);
	if (content === null) throw new AiNotFoundError();
	if (!content.suggestions.some((item) => item.id === suggestionId)) {
		throw new AiNotFoundError();
	}
	if (content.handled[suggestionId] !== undefined) return;
	await db
		.update(aiInsight)
		.set({
			content: {
				...content,
				handled: { ...content.handled, [suggestionId]: 'dismissed' }
			}
		})
		.where(
			and(eq(aiInsight.userId, userId), eq(aiInsight.kind, 'goals'), eq(aiInsight.subject, ''))
		);
}
