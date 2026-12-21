import * as z from 'zod';

export const aiInsightKinds = ['weekly', 'sleep', 'exercise', 'goals'] as const;
export type AiInsightKind = (typeof aiInsightKinds)[number];

export const insightPointSchema = z.object({
	text: z.string().min(1).max(300),
	confidence: z.enum(['high', 'medium', 'low'])
});

const baseInsightSchema = z.object({
	headline: z.string().min(1).max(120),
	points: z.array(insightPointSchema).min(3).max(5),
	suggestions: z.array(z.string().min(1).max(200)).min(2).max(3)
});

export const sleepInsightSchema = baseInsightSchema;
export const weeklyInsightSchema = baseInsightSchema;
export const exerciseInsightSchema = baseInsightSchema.extend({
	nextSession: z
		.object({
			weightKg: z.number().finite().nullable(),
			reps: z.number().int().min(1).max(1000).nullable(),
			note: z.string().min(1).max(200)
		})
		.nullable()
		.optional()
});

export const goalSuggestionSchema = z.object({
	id: z.uuid(),
	name: z.string().trim().min(1).max(100),
	unit: z.enum(['minutes', 'reps', 'seconds']),
	target: z.number().int().min(1).max(10_000),
	reason: z.string().trim().min(1).max(200)
});

export const goalsAnswerSchema = z.object({
	suggestions: z.array(goalSuggestionSchema).min(1).max(4)
});

const handledSuggestionsSchema = z.record(z.string(), z.enum(['accepted', 'dismissed']));

export const goalsInsightSchema = goalsAnswerSchema.extend({
	handled: handledSuggestionsSchema.default({})
});

export type BaseInsightContent = z.infer<typeof baseInsightSchema>;
export type ExerciseInsightContent = z.infer<typeof exerciseInsightSchema>;
export type GoalsAnswer = z.infer<typeof goalsAnswerSchema>;
export type GoalsInsightContent = z.infer<typeof goalsInsightSchema>;
export type InsightContent = BaseInsightContent | ExerciseInsightContent | GoalsInsightContent;

export function insightSchema(kind: AiInsightKind) {
	switch (kind) {
		case 'sleep':
			return sleepInsightSchema;
		case 'weekly':
			return weeklyInsightSchema;
		case 'exercise':
			return exerciseInsightSchema;
		case 'goals':
			return goalsAnswerSchema;
	}
}

export function storedInsightSchema(kind: AiInsightKind) {
	return kind === 'goals' ? goalsInsightSchema : insightSchema(kind);
}
