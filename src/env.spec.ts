import { describe, expect, it } from 'vitest';
import { variables } from './env';

type EnvSchema = {
	'~standard': {
		validate: (
			value: unknown
		) => Promise<{ value?: unknown; issues?: readonly { message: string }[] }>;
	};
};

async function read(name: keyof typeof variables, value: string | undefined): Promise<unknown> {
	const schema = variables[name].schema as EnvSchema;
	const result = await schema['~standard'].validate(value);
	if (result.issues) throw new Error(result.issues.map((issue) => issue.message).join('\n'));
	return result.value;
}

describe('PostgreSQL environment variables', () => {
	it('defaults the user, database, host, and port when they are unset', async () => {
		expect(
			await Promise.all([
				read('POSTGRES_USER', undefined),
				read('POSTGRES_DB', ' '),
				read('POSTGRES_HOST', ''),
				read('POSTGRES_PORT', undefined)
			])
		).toEqual(['homefit', 'homefit', 'localhost', '5432']);
	});
});

describe('HOMEFIT_INSTANCE', () => {
	it('defaults to main and accepts test', async () => {
		expect(await read('HOMEFIT_INSTANCE', undefined)).toBe('main');
		expect(await read('HOMEFIT_INSTANCE', ' test ')).toBe('test');
		await expect(read('HOMEFIT_INSTANCE', 'production')).rejects.toThrow(/HOMEFIT_INSTANCE/);
	});
});

it('defaults registration to first-user and validates modes', async () => {
	expect(await read('SIGNUP_MODE', undefined)).toBe('first-user');
	expect(await read('SIGNUP_MODE', 'open')).toBe('open');
	expect(await read('SIGNUP_MODE', 'closed')).toBe('closed');
	await expect(read('SIGNUP_MODE', 'unknown')).rejects.toThrow();
});

describe('AI environment variables', () => {
	it('disables the Gateway key when unset and defaults the model', async () => {
		expect(await read('AI_GATEWAY_API_KEY', undefined)).toBe('');
		expect(await read('AI_GATEWAY_API_KEY', '  key  ')).toBe('key');
		expect(await read('HOMEFIT_AI_MODEL', undefined)).toBe('anthropic/claude-sonnet-5.5');
		expect(await read('HOMEFIT_AI_MODEL', '  ')).toBe('anthropic/claude-sonnet-5.5');
		expect(await read('HOMEFIT_AI_MODEL', ' openai/gpt-6-astra ')).toBe('openai/gpt-6-astra');
		await expect(read('HOMEFIT_AI_MODEL', 'not-a-gateway-model')).rejects.toThrow(
			/HOMEFIT_AI_MODEL/
		);
	});
});

describe('variables left blank in .env', () => {
	it.each([
		['RUN_MIGRATIONS', true],
		['BACKGROUND_JOBS', true],
		['DISABLE_SIGNUP', false],
		['HOMEFIT_AI_DAILY_LIMIT', 50],
		['GOOGLE_HEALTH_TOKEN_ENCRYPTION_KEY_VERSION', 'v1'],
		['GOOGLE_HEALTH_TOKEN_PREVIOUS_KEYS', '{}']
	] as const)('%s keeps its default', async (name, expected) => {
		expect(await read(name, undefined)).toBe(expected);
		expect(await read(name, '')).toBe(expected);
		expect(await read(name, ' ')).toBe(expected);
	});

	it('still reads flags and limits that are set', async () => {
		expect(await read('RUN_MIGRATIONS', 'false')).toBe(false);
		expect(await read('RUN_MIGRATIONS', ' YES ')).toBe(true);
		expect(await read('HOMEFIT_AI_DAILY_LIMIT', '75')).toBe(75);
		await expect(read('HOMEFIT_AI_DAILY_LIMIT', '0')).rejects.toThrow();
	});
});
