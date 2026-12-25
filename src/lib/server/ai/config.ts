import { createGateway, type LanguageModel } from 'ai';

export interface AiConfig {
	readonly modelId: string;
	readonly dailyLimit: number;
	readonly model: LanguageModel;
}

/** Variables that `src/env.ts` has already trimmed, defaulted and validated. */
export interface AiEnv {
	AI_GATEWAY_API_KEY: string;
	HOMEFIT_AI_MODEL: string;
	HOMEFIT_AI_DAILY_LIMIT: number;
}

/** The AI settings, or `null` when an empty `AI_GATEWAY_API_KEY` disables server-side AI. */
export function loadAiConfig(env: AiEnv): AiConfig | null {
	if (env.AI_GATEWAY_API_KEY === '') return null;
	return {
		modelId: env.HOMEFIT_AI_MODEL,
		dailyLimit: env.HOMEFIT_AI_DAILY_LIMIT,
		model: createGateway({ apiKey: env.AI_GATEWAY_API_KEY })(env.HOMEFIT_AI_MODEL)
	};
}
