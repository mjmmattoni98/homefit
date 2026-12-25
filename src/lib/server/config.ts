import { building } from '$app/env';
import {
	AI_GATEWAY_API_KEY,
	GOOGLE_HEALTH_CLIENT_ID,
	GOOGLE_HEALTH_CLIENT_SECRET,
	GOOGLE_HEALTH_REDIRECT_URI,
	GOOGLE_HEALTH_TOKEN_ENCRYPTION_KEY,
	GOOGLE_HEALTH_TOKEN_ENCRYPTION_KEY_VERSION,
	GOOGLE_HEALTH_TOKEN_PREVIOUS_KEYS,
	GOOGLE_HEALTH_WEBHOOK_AUTHORIZATION,
	HOMEFIT_AI_DAILY_LIMIT,
	HOMEFIT_AI_MODEL,
	ORIGIN
} from '$app/env/private';
import { loadAiConfig } from './ai/config';
import { loadGoogleHealthConfig } from './google-health/config';

/** Google Health settings, or `null` when the optional integration is not configured. */
export const googleHealthConfig =
	building || process.env.VITEST !== undefined
		? null
		: loadGoogleHealthConfig({
				ORIGIN,
				GOOGLE_HEALTH_CLIENT_ID,
				GOOGLE_HEALTH_CLIENT_SECRET,
				GOOGLE_HEALTH_REDIRECT_URI,
				GOOGLE_HEALTH_TOKEN_ENCRYPTION_KEY,
				GOOGLE_HEALTH_TOKEN_ENCRYPTION_KEY_VERSION,
				GOOGLE_HEALTH_TOKEN_PREVIOUS_KEYS,
				GOOGLE_HEALTH_WEBHOOK_AUTHORIZATION
			});

/** AI SDK settings, or `null` when `AI_GATEWAY_API_KEY` is not configured. */
export const aiConfig =
	building || process.env.VITEST !== undefined
		? null
		: loadAiConfig({ AI_GATEWAY_API_KEY, HOMEFIT_AI_MODEL, HOMEFIT_AI_DAILY_LIMIT });
