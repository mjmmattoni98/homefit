/** Why {@link readBounded} gave up. Its `expired` promise may reject with one of these too. */
export class BodyError extends Error {
	constructor(readonly reason: 'invalid' | 'too_large' | 'timed_out') {
		super(`Body could not be read: ${reason}`);
	}
}

/**
 * Reads a whole body, but never more than `limit` bytes and never past the moment `expired`
 * rejects. The rejection, like an error of the stream itself, reaches the caller unchanged.
 */
export async function readBounded(
	source: Request | Response,
	limit: number,
	expired?: Promise<never>
): Promise<Uint8Array> {
	const declared = source.headers.get('content-length');
	if (declared !== null) {
		if (!/^(0|[1-9][0-9]*)$/.test(declared)) throw new BodyError('invalid');
		if (Number(declared) > limit) throw new BodyError('too_large');
	}
	if (source.body === null) throw new BodyError('invalid');

	const reader = source.body.getReader();
	const chunks: Uint8Array[] = [];
	let total = 0;
	try {
		while (true) {
			const read = reader.read();
			const { done, value } = await (expired === undefined ? read : Promise.race([read, expired]));
			if (done) return Buffer.concat(chunks);
			total += value.byteLength;
			if (total > limit) throw new BodyError('too_large');
			chunks.push(value);
		}
	} finally {
		// Does nothing when the body was read to its end.
		void reader.cancel().catch(() => undefined);
	}
}
