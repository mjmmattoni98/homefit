import type { createGateway } from 'ai';
import { DEFAULT_AI_MODEL, isValidAiModelId } from './model-id';

export { DEFAULT_AI_MODEL } from './model-id';

export type AiGateway = ReturnType<typeof createGateway>;
export type AiModel = ReturnType<AiGateway>;

export interface AiConfig {
	readonly modelId: string;
	readonly dailyLimit: number;
	/** Lazily creates the Gateway provider using the API key from `$app/env/private`. */
	getGateway(): Promise<AiGateway>;
	/** Lazily creates the configured Gateway language model. */
	getModel(): Promise<AiModel>;
}

export interface AiEnv {
	AI_GATEWAY_API_KEY: string;
	HOMEFIT_AI_MODEL: string;
	HOMEFIT_AI_DAILY_LIMIT: number;
}

/**
 * Parses the AI SDK configuration without loading the SDK. Returns `null` when
 * `AI_GATEWAY_API_KEY` is empty, which disables server-side AI features. A malformed
 * model identifier is a deployment mistake and fails loudly even while AI is disabled.
 */
export function loadAiConfig(env: AiEnv): AiConfig | null {
	const modelId = env.HOMEFIT_AI_MODEL.trim() || DEFAULT_AI_MODEL;
	if (!isValidAiModelId(modelId)) {
		throw new Error('HOMEFIT_AI_MODEL must use the AI Gateway provider/model format.');
	}
	const dailyLimit = env.HOMEFIT_AI_DAILY_LIMIT;
	if (!Number.isInteger(dailyLimit) || dailyLimit < 1 || dailyLimit > 10_000) {
		throw new Error('HOMEFIT_AI_DAILY_LIMIT must be an integer from 1 to 10000.');
	}
	const apiKey = env.AI_GATEWAY_API_KEY.trim();
	if (apiKey === '') return null;

	let gatewayPromise: Promise<AiGateway> | undefined;
	let modelPromise: Promise<AiModel> | undefined;
	const getGateway = () => {
		gatewayPromise ??= import('ai')
			.then(({ createGateway }) => createGateway({ apiKey }))
			.catch((error) => {
				gatewayPromise = undefined;
				throw error;
			});
		return gatewayPromise;
	};
	const getModel = () => {
		modelPromise ??= getGateway()
			.then((gateway) => gateway(modelId))
			.catch((error) => {
				modelPromise = undefined;
				throw error;
			});
		return modelPromise;
	};
	return Object.freeze({ modelId, dailyLimit, getGateway, getModel });
}
