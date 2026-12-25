import { afterEach, describe, expect, it, vi } from 'vitest';
import { MAX_WEBHOOK_BODY_BYTES, readBoundedRawBody } from './webhook';

const request = (body: BodyInit, headers?: HeadersInit) =>
	new Request('https://homefit.example/webhook', {
		method: 'POST',
		body,
		headers,
		duplex: 'half'
	} as RequestInit);

afterEach(() => {
	vi.useRealTimers();
});

describe('Google Health webhook body', () => {
	it('returns the exact text, up to the size limit', async () => {
		expect(await readBoundedRawBody(request('\ufeff{"é":1}'))).toEqual({
			kind: 'ok',
			value: '\ufeff{"é":1}'
		});
		const full = ' '.repeat(MAX_WEBHOOK_BODY_BYTES);
		expect(await readBoundedRawBody(request(full))).toEqual({ kind: 'ok', value: full });
		expect(await readBoundedRawBody(request(`${full} `))).toEqual({ kind: 'too_large' });
	});

	it('trusts neither the declared length nor the encoding', async () => {
		const declared = (length: string) => request('{}', { 'content-length': length });
		expect(await readBoundedRawBody(declared(String(MAX_WEBHOOK_BODY_BYTES + 1)))).toEqual({
			kind: 'too_large'
		});
		expect(await readBoundedRawBody(declared('two'))).toEqual({ kind: 'invalid' });
		expect(await readBoundedRawBody(request(Uint8Array.of(0xff)))).toEqual({ kind: 'invalid' });
	});

	it('gives up on a sender that stalls', async () => {
		vi.useFakeTimers();
		const pending = readBoundedRawBody(request(new ReadableStream({ start() {} })));
		await vi.advanceTimersByTimeAsync(5_000);
		expect(await pending).toEqual({ kind: 'timed_out' });
	});
});
