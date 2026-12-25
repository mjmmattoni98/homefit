import { convertArrayToReadableStream, MockLanguageModelV4 } from 'ai/test';
import type { LanguageModelV4GenerateResult, LanguageModelV4StreamPart } from '@ai-sdk/provider';
import type { AiConfig } from '../ai/config';

const usage = {
	inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
	outputTokens: { total: 10, text: 10, reasoning: 0 }
};
const finishReason = { unified: 'stop', raw: 'stop' } as const;

type MockOptions = NonNullable<ConstructorParameters<typeof MockLanguageModelV4>[0]>;

export function fakeAiConfig(dailyLimit: number, answers: MockOptions = {}): AiConfig {
	return {
		modelId: 'test/model',
		dailyLimit,
		model: new MockLanguageModelV4({ modelId: 'test/model', ...answers })
	};
}

/** Answers every request with `output` as structured data. */
export function generatingConfig(output: unknown, dailyLimit = 50): AiConfig {
	const doGenerate: LanguageModelV4GenerateResult = {
		content: [{ type: 'text', text: JSON.stringify(output) }],
		finishReason,
		usage,
		warnings: []
	};
	return fakeAiConfig(dailyLimit, { doGenerate });
}

/** Streams `text` once as a chat answer. */
export function streamingConfig(text: string, dailyLimit = 50): AiConfig {
	const chunks: LanguageModelV4StreamPart[] = [
		{ type: 'stream-start', warnings: [] },
		{ type: 'response-metadata', id: 'response-1', modelId: 'test/model' },
		{ type: 'text-start', id: 'text-1' },
		{ type: 'text-delta', id: 'text-1', delta: text },
		{ type: 'text-end', id: 'text-1' },
		{ type: 'finish', finishReason, usage }
	];
	return fakeAiConfig(dailyLimit, { doStream: { stream: convertArrayToReadableStream(chunks) } });
}
