import { error } from '@sveltejs/kit';

const HTTP_STATUS = {
	'invalid-message': 400,
	'not-enough-data': 400,
	disabled: 403,
	'not-found': 404,
	'limit-reached': 429,
	unavailable: 502
} as const;

export type AiErrorCode = keyof typeof HTTP_STATUS;

export class AiError extends Error {
	readonly name = 'AiError';

	constructor(
		readonly code: AiErrorCode,
		message: string,
		options?: ErrorOptions
	) {
		super(message, options);
	}
}

/** Answers a request with the status and message of an `AiError`; anything else is rethrown. */
export function reportAiError(cause: unknown): never {
	if (!(cause instanceof AiError)) throw cause;
	if (cause.code === 'unavailable') console.error('[ai]', cause.cause);
	error(HTTP_STATUS[cause.code], cause.message);
}

export class ChatValidationError extends AiError {
	constructor(message: string) {
		super('invalid-message', message);
	}
}

export class AiDisabledError extends AiError {
	constructor() {
		super('disabled', 'AI is turned off for this account');
	}
}

export class AiLimitError extends AiError {
	constructor() {
		super('limit-reached', "You've used today's AI requests — try again tomorrow");
	}
}

export class AiNotEnoughDataError extends AiError {
	constructor() {
		super('not-enough-data', 'Not enough data yet');
	}
}

export class AiNotFoundError extends AiError {
	constructor() {
		super('not-found', 'AI record not found');
	}
}

export class AiUnavailableError extends AiError {
	constructor(options?: ErrorOptions) {
		super('unavailable', 'AI is unavailable right now', options);
	}
}
