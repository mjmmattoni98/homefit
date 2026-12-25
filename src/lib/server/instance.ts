/** Database name reserved for the disposable Compose project in `compose.test.yaml`. */
export const TEST_DATABASE_NAME = 'homefit_test';

/** Values that `src/env.ts` has already trimmed and validated. */
export interface InstanceBoundary {
	instance: 'main' | 'test';
	database: string;
	googleHealthClientId?: string;
	googleHealthClientSecret?: string;
	googleHealthEncryptionKey?: string;
	aiGatewayApiKey?: string;
}

/**
 * Refuses to boot when the test stack could reach the main database or real external
 * credentials, and when the main stack is pointed at the disposable database.
 */
export function assertInstanceBoundary(input: InstanceBoundary): void {
	const { instance, database } = input;
	if (instance === 'test' && database !== TEST_DATABASE_NAME) {
		throw new Error(`HOMEFIT_INSTANCE=test only starts when POSTGRES_DB is ${TEST_DATABASE_NAME}.`);
	}
	if (instance === 'main' && database === TEST_DATABASE_NAME) {
		throw new Error(
			`POSTGRES_DB=${TEST_DATABASE_NAME} belongs to the disposable test stack. Set HOMEFIT_INSTANCE=test to use it.`
		);
	}
	if (instance !== 'test') return;

	const present = (
		[
			['GOOGLE_HEALTH_CLIENT_ID', input.googleHealthClientId],
			['GOOGLE_HEALTH_CLIENT_SECRET', input.googleHealthClientSecret],
			['GOOGLE_HEALTH_TOKEN_ENCRYPTION_KEY', input.googleHealthEncryptionKey],
			['AI_GATEWAY_API_KEY', input.aiGatewayApiKey]
		] as const
	).filter(([, value]) => value);
	if (present.length > 0) {
		throw new Error(
			`The test stack starts with external integrations disabled. Unset ${present.map(([name]) => name).join(', ')}.`
		);
	}
}
