export type AiErrorCode =
	'not-configured' | 'disabled' | 'limit-reached' | 'not-enough-data' | 'not-found' | 'unavailable';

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

export class AiNotConfiguredError extends AiError {
	constructor() {
		super('not-configured', 'AI is not configured');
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
