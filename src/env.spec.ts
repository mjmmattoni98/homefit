import { describe, expect, it } from 'vitest';
import { variables } from './env';

type EnvSchema = {
	'~standard': {
		validate: (
			value: unknown
		) => Promise<{ value?: unknown; issues?: readonly { message: string }[] }>;
	};
};

async function read(schema: EnvSchema, value: string | undefined): Promise<unknown> {
	const result = await schema['~standard'].validate(value);
	if (result.issues) throw new Error(result.issues.map((issue) => issue.message).join('\n'));
	return result.value;
}

describe('PostgreSQL environment variables', () => {
	it('defaults the user, database, host, and port when they are unset', async () => {
		const user = variables.POSTGRES_USER.schema as EnvSchema;
		const database = variables.POSTGRES_DB.schema as EnvSchema;
		const host = variables.POSTGRES_HOST.schema as EnvSchema;
		const port = variables.POSTGRES_PORT.schema as EnvSchema;
		expect(
			await Promise.all([
				read(user, undefined),
				read(database, ' '),
				read(host, ''),
				read(port, undefined)
			])
		).toEqual(['homefit', 'homefit', 'localhost', '5432']);
	});

	it('rejects a host or port that cannot be placed in the connection string', async () => {
		const host = variables.POSTGRES_HOST.schema as EnvSchema;
		const port = variables.POSTGRES_PORT.schema as EnvSchema;
		await expect(read(host, 'db:5432')).rejects.toThrow(/POSTGRES_HOST/);
		await expect(read(port, '0')).rejects.toThrow(/POSTGRES_PORT/);
		await expect(read(port, '65536')).rejects.toThrow(/POSTGRES_PORT/);
	});
});

describe('HOMEFIT_INSTANCE', () => {
	it('defaults to main and accepts test', async () => {
		const instance = variables.HOMEFIT_INSTANCE.schema as EnvSchema;
		expect(await read(instance, undefined)).toBe('main');
		expect(await read(instance, ' test ')).toBe('test');
		await expect(read(instance, 'production')).rejects.toThrow(/HOMEFIT_INSTANCE/);
	});
});

it('defaults registration to first-user and validates modes', async () => {
	const mode = variables.SIGNUP_MODE.schema as EnvSchema;
	expect(await read(mode, undefined)).toBe('first-user');
	expect(await read(mode, 'open')).toBe('open');
	expect(await read(mode, 'closed')).toBe('closed');
	await expect(read(mode, 'unknown')).rejects.toThrow();
});

describe('AI environment variables', () => {
	it('disables the Gateway key when unset and defaults the model', async () => {
		const key = variables.AI_GATEWAY_API_KEY.schema as EnvSchema;
		const model = variables.HOMEFIT_AI_MODEL.schema as EnvSchema;
		expect(await read(key, undefined)).toBe('');
		expect(await read(key, '  key  ')).toBe('key');
		expect(await read(model, undefined)).toBe('anthropic/claude-sonnet-5.5');
		expect(await read(model, '  ')).toBe('anthropic/claude-sonnet-5.5');
		expect(await read(model, ' openai/gpt-6-astra ')).toBe('openai/gpt-6-astra');
		await expect(read(model, 'not-a-gateway-model')).rejects.toThrow(/HOMEFIT_AI_MODEL/);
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
		const schema = variables[name].schema as EnvSchema;
		expect(await read(schema, undefined)).toBe(expected);
		expect(await read(schema, '')).toBe(expected);
		expect(await read(schema, ' ')).toBe(expected);
	});

	it('still reads flags and limits that are set', async () => {
		const flag = variables.RUN_MIGRATIONS.schema as EnvSchema;
		const limit = variables.HOMEFIT_AI_DAILY_LIMIT.schema as EnvSchema;
		expect(await read(flag, 'false')).toBe(false);
		expect(await read(flag, ' YES ')).toBe(true);
		expect(await read(limit, '75')).toBe(75);
		await expect(read(limit, '0')).rejects.toThrow();
	});
});
