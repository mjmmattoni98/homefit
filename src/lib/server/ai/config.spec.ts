import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_AI_MODEL, loadAiConfig } from './config';

const createGateway = vi.hoisted(() => vi.fn());
const sdk = vi.hoisted(() => ({ loads: 0 }));

vi.mock('ai', async (importOriginal) => {
	sdk.loads += 1;
	const actual = await importOriginal<typeof import('ai')>();
	return {
		...actual,
		createGateway: (options?: Parameters<typeof actual.createGateway>[0]) => {
			createGateway(options);
			return actual.createGateway(options);
		}
	};
});

describe('loadAiConfig', () => {
	beforeEach(() => {
		createGateway.mockClear();
	});

	it('disables AI without loading the SDK when the Gateway API key is empty', () => {
		expect(sdk.loads).toBe(0);
		expect(
			loadAiConfig({
				AI_GATEWAY_API_KEY: '',
				HOMEFIT_AI_MODEL: '',
				HOMEFIT_AI_DAILY_LIMIT: 50
			})
		).toBeNull();
		expect(
			loadAiConfig({
				AI_GATEWAY_API_KEY: '   ',
				HOMEFIT_AI_MODEL: 'openai/gpt-6-astra',
				HOMEFIT_AI_DAILY_LIMIT: 50
			})
		).toBeNull();
		expect(sdk.loads).toBe(0);
		expect(createGateway).not.toHaveBeenCalled();
	});

	it('loads the SDK lazily, trims the API key, and uses the default model', async () => {
		const config = loadAiConfig({
			AI_GATEWAY_API_KEY: '  test-gateway-key  ',
			HOMEFIT_AI_MODEL: '',
			HOMEFIT_AI_DAILY_LIMIT: 50
		});
		expect(config?.modelId).toBe(DEFAULT_AI_MODEL);
		expect(config?.dailyLimit).toBe(50);
		expect(createGateway).not.toHaveBeenCalled();

		const model = await config?.getModel();
		expect(createGateway).toHaveBeenCalledTimes(1);
		expect(createGateway).toHaveBeenCalledWith({ apiKey: 'test-gateway-key' });
		expect(model?.modelId).toBe(DEFAULT_AI_MODEL);
		expect(model?.provider).toBe('gateway');

		await config?.getGateway();
		await config?.getModel();
		expect(createGateway).toHaveBeenCalledTimes(1);
	});

	it('uses a configured Gateway model identifier', async () => {
		const config = loadAiConfig({
			AI_GATEWAY_API_KEY: 'test-gateway-key',
			HOMEFIT_AI_MODEL: ' openai/gpt-6-astra ',
			HOMEFIT_AI_DAILY_LIMIT: 75
		});
		expect(config?.modelId).toBe('openai/gpt-6-astra');
		expect(config?.dailyLimit).toBe(75);
		const model = await config?.getModel();
		expect(model?.modelId).toBe('openai/gpt-6-astra');
		expect(model?.provider).toBe('gateway');
	});

	it.each(['gpt-6-astra', 'anthropic/', '/claude-sonnet-5.5', 'anthropic/claude sonnet'])(
		'rejects malformed model identifier %j',
		(model) => {
			expect(() =>
				loadAiConfig({
					AI_GATEWAY_API_KEY: 'test-gateway-key',
					HOMEFIT_AI_MODEL: model,
					HOMEFIT_AI_DAILY_LIMIT: 50
				})
			).toThrow(/HOMEFIT_AI_MODEL/);
			expect(() =>
				loadAiConfig({
					AI_GATEWAY_API_KEY: '',
					HOMEFIT_AI_MODEL: model,
					HOMEFIT_AI_DAILY_LIMIT: 50
				})
			).toThrow(/HOMEFIT_AI_MODEL/);
		}
	);

	it.each([0, 1.5, 10_001, Number.NaN])('rejects invalid daily limit %j', (dailyLimit) => {
		expect(() =>
			loadAiConfig({
				AI_GATEWAY_API_KEY: 'test-gateway-key',
				HOMEFIT_AI_MODEL: '',
				HOMEFIT_AI_DAILY_LIMIT: dailyLimit
			})
		).toThrow(/HOMEFIT_AI_DAILY_LIMIT/);
	});
});
