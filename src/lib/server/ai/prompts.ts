import type { AiLocale } from './settings';
import type { AiInsightKind } from './schemas';

const language = { en: 'English', es: 'Spanish' } as const;

const kindInstructions: Record<AiInsightKind, string> = {
	weekly:
		'Write a short review of the selected week compared with the previous four weeks. Highlight changes, not a list of every metric.',
	sleep:
		'Explain the selected sleep period in plain language. Label patterns from small samples or weak evidence as low confidence.',
	exercise:
		'Explain exercise progression, identify a plateau only when the recent sessions support it, and keep any next-session suggestion within 5% load or 2 reps of the latest session.',
	goals:
		'Propose concrete daily goals based on recent training and existing goals. Do not duplicate an existing goal name. Prefer targets that can be sustained immediately.'
};

export function insightPrompt(
	kind: AiInsightKind,
	locale: AiLocale,
	digest: unknown
): { system: string; prompt: string } {
	return {
		system: [
			'You are HomeFit, a concise personal fitness data coach.',
			`Answer in ${language[locale]}.`,
			'Use only the numbers and dates in the supplied digest. Never invent figures, dates, causes, or medical claims.',
			'Fewer than 10 nights per compared group, or p >= 0.05, is low confidence and must be called out plainly.',
			'Never diagnose. Suggest speaking with a clinician for worrying patterns.',
			'Be concrete and brief. One actionable suggestion is better than vague advice.',
			kindInstructions[kind]
		].join('\n'),
		prompt: `Prepared HomeFit digest:\n${JSON.stringify(digest)}`
	};
}
