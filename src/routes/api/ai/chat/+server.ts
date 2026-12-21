import { error, json, type RequestHandler } from '@sveltejs/kit';
import { safeValidateUIMessages, type UIMessage } from 'ai';
import { getLocale } from '#lib/paraglide/runtime.js';
import { aiConfig } from '#lib/server/config.js';
import { localDate, resolveTimeZone } from '#lib/server/dashboard.js';
import { db } from '#lib/server/db/index.js';
import { ChatValidationError, streamChat } from '#lib/server/ai/chat.js';
import {
	AiDisabledError,
	AiLimitError,
	AiNotFoundError,
	AiUnavailableError
} from '#lib/server/ai/errors.js';
import { requireUserId } from '#lib/server/session.js';
import { TIME_ZONE_COOKIE } from '#lib/time-zone.js';

function responseError(cause: unknown): never {
	if (cause instanceof ChatValidationError) error(400, cause.message);
	if (cause instanceof AiLimitError) error(429, cause.message);
	if (cause instanceof AiDisabledError) error(403, cause.message);
	if (cause instanceof AiNotFoundError) error(404, cause.message);
	if (cause instanceof AiUnavailableError) {
		console.error('[api/ai/chat]', cause.cause);
		error(502, cause.message);
	}
	throw cause;
}

export const POST: RequestHandler = async ({ request, cookies }) => {
	if (aiConfig === null) error(404, 'AI is not configured');
	const body = await request.json().catch(() => null);
	if (
		body === null ||
		typeof body !== 'object' ||
		!('message' in body) ||
		!(body.chatId === null || typeof body.chatId === 'string')
	) {
		error(400, 'Invalid chat request');
	}
	const validated = await safeValidateUIMessages({ messages: [body.message as UIMessage] });
	if (!validated.success) return json({ message: 'Invalid chat message' }, { status: 400 });
	const timeZone = resolveTimeZone(cookies.get(TIME_ZONE_COOKIE));
	const locale = getLocale() === 'es' ? 'es' : 'en';
	try {
		const { response } = await streamChat(
			db,
			aiConfig,
			requireUserId(),
			body.chatId,
			validated.data[0],
			{
				day: localDate(timeZone, new Date()),
				today: localDate(timeZone, new Date()),
				timeZone,
				locale
			},
			request.signal
		);
		return response;
	} catch (cause) {
		return responseError(cause);
	}
};
