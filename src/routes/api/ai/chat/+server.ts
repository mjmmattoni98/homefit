import { error, json, type RequestHandler } from '@sveltejs/kit';
import { safeValidateUIMessages, type UIMessage } from 'ai';
import { getLocale } from '#lib/paraglide/runtime.js';
import { aiConfig } from '#lib/server/config.js';
import { db } from '#lib/server/db/index.js';
import { streamChat } from '#lib/server/ai/chat.js';
import { reportAiError } from '#lib/server/ai/errors.js';
import { requestContext } from '#lib/server/session.js';

export const POST: RequestHandler = async ({ request }) => {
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
	const { userId, ...context } = requestContext();
	try {
		const { response } = await streamChat(
			db,
			aiConfig,
			userId,
			body.chatId,
			validated.data[0],
			{ ...context, locale: getLocale() },
			request.signal
		);
		return response;
	} catch (cause) {
		return reportAiError(cause);
	}
};
