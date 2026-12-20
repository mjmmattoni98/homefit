export const DEFAULT_AI_MODEL = 'anthropic/claude-sonnet-5.5';

/** AI Gateway model identifiers use the `creator/model-name` form. */
const MODEL_ID = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._:-]+$/;

export function isValidAiModelId(value: string): boolean {
	return MODEL_ID.test(value);
}
