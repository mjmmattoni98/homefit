import { describe, expect, it } from 'vitest';
import { loadAiConfig } from './config';

describe('loadAiConfig', () => {
	it('disables AI when the Gateway API key is empty', () => {
		expect(
			loadAiConfig({
				AI_GATEWAY_API_KEY: '',
				HOMEFIT_AI_MODEL: 'openai/gpt-6-astra',
				HOMEFIT_AI_DAILY_LIMIT: 50
			})
		).toBeNull();
	});

	it('uses the configured Gateway model and limit', () => {
		expect(
			loadAiConfig({
				AI_GATEWAY_API_KEY: 'test-gateway-key',
				HOMEFIT_AI_MODEL: 'openai/gpt-6-astra',
				HOMEFIT_AI_DAILY_LIMIT: 75
			})
		).toMatchObject({
			modelId: 'openai/gpt-6-astra',
			dailyLimit: 75,
			model: { modelId: 'openai/gpt-6-astra', provider: 'gateway' }
		});
	});
});
