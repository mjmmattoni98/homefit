import type { AiInsightKind, GoalsAnswer, InsightContent } from './schemas';

/** Text a model writes to itself rather than to the reader. */
const SELF_TALK =
	/\b(final answer|let'?s craft|i need to|need to include|the user|json|schema|bullet list|as an ai)\b/i;
/** Identifiers such as `medical_note`. */
const IDENTIFIER = /\b[a-z]+(?:_[a-z]+)+\b/gi;

/** The schema's limits: a provider that enforces them simply stops writing there. */
const MAX_LENGTH = { headline: 120, point: 300, other: 200 } as const;
/** Below these a target is a number of sets, or minutes, written in the wrong unit. */
const MIN_TARGET = { minutes: 1, reps: 5, seconds: 10 } as const;

function isCutOff(text: string, limit: number): boolean {
	return text.length >= limit - 2 && !/[.!?…)»”"]$/.test(text);
}

function isSentence(text: string): boolean {
	return (text.match(/\p{L}{2,}/gu)?.length ?? 0) >= 2;
}

/**
 * What makes an answer unfit to show although it fits the schema: placeholders, identifiers and
 * leaked planning notes. Returns null when the text reads as text. `source` is the data the model
 * was given; words the person wrote there themselves are fine.
 */
export function findWritingProblem(
	kind: AiInsightKind,
	content: InsightContent | GoalsAnswer,
	source: string
): string | null {
	const sentences: string[] = [];
	const cutOff: boolean[] = [];
	const labels: string[] = [];
	if (kind === 'goals') {
		for (const suggestion of (content as GoalsAnswer).suggestions) {
			labels.push(suggestion.name);
			sentences.push(suggestion.reason);
			cutOff.push(isCutOff(suggestion.reason, MAX_LENGTH.other));
			if (suggestion.target < MIN_TARGET[suggestion.unit]) {
				return `implausible target: ${suggestion.target} ${suggestion.unit}`;
			}
		}
	} else if ('points' in content) {
		sentences.push(content.headline, ...content.points.map((point) => point.text));
		sentences.push(...content.suggestions);
		cutOff.push(isCutOff(content.headline, MAX_LENGTH.headline));
		cutOff.push(...content.points.map((point) => isCutOff(point.text, MAX_LENGTH.point)));
		cutOff.push(...content.suggestions.map((text) => isCutOff(text, MAX_LENGTH.other)));
		if ('nextSession' in content && content.nextSession) sentences.push(content.nextSession.note);
	}
	if (cutOff.includes(true)) return 'cut off at the length limit';
	for (const text of sentences) if (!isSentence(text)) return `not a sentence: ${text}`;
	for (const text of [...labels, ...sentences]) {
		if (SELF_TALK.test(text)) return `planning note: ${text}`;
		const identifier = text.match(IDENTIFIER)?.find((word) => !source.includes(word));
		if (identifier !== undefined) return `identifier: ${identifier}`;
	}
	return null;
}
