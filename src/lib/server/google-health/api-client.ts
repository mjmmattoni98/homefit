import { BodyError, readBounded } from './bounded-body';
import { parseCivilDate } from './civil-date';
import {
	GOOGLE_HEALTH_READ_SCOPES,
	type MetricFilterStrategy,
	type MetricReadMode
} from './registry';
import { isPlainObject, type PlainObject } from './types';

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
const HEALTH_BASE_URL = 'https://health.googleapis.com/v4';
const REDACTED_ERROR_MESSAGE = 'Google Health request failed';
const SAFE_REMOTE_ERROR_CODE = /^[a-z][a-z0-9_.-]{0,79}$/;
const MAX_CREDENTIAL_LENGTH = 16_384;
const REQUEST_TIMEOUT_MS = 15_000;
const ERROR_RESPONSE_LIMIT_BYTES = 16 * 1024;
const JSON_RESPONSE_LIMIT_BYTES = 64 * 1024;
const HEALTH_PAGE_RESPONSE_LIMIT_BYTES = 16 * 1024 * 1024;
const MAX_REQUEST_URL_BYTES = 32 * 1024;
const MAX_REQUEST_BODY_BYTES = 64 * 1024;
const MAX_PAGE_TOKEN_LENGTH = 4096;
const MAX_ACCESS_TOKEN_LIFETIME_SECONDS = 24 * 60 * 60;

export interface GoogleTokenResult {
	accessToken: string;
	expiresIn: number;
	grantedScopes: string[];
	tokenType: 'Bearer';
	refreshToken?: string;
}

export class GoogleHealthError extends Error {
	readonly code: string;
	readonly status: number | null;
	readonly retryable: boolean;

	constructor(code: string, status: number | null, retryable: boolean) {
		super(REDACTED_ERROR_MESSAGE);
		Object.defineProperty(this, 'name', { value: 'GoogleHealthError', configurable: true });
		this.code = sanitizeErrorCode(code, status);
		this.status = status;
		this.retryable = retryable;
	}
}

/**
 * What a log line may say about a failure. Provider errors carry a sanitized code; any other
 * error is reduced to its type, because database and network messages can quote the
 * authorization code, tokens, state or request body.
 */
export function failureLabel(error: unknown): string {
	if (error instanceof GoogleHealthError) {
		return error.status === null ? error.code : `${error.code} (HTTP ${error.status})`;
	}
	return error instanceof Error ? error.name : typeof error;
}

function sanitizeErrorCode(code: string, status: number | null): string {
	if (SAFE_REMOTE_ERROR_CODE.test(code)) return code;
	return status === null ? 'network_error' : `http_${status}`;
}

function invalidResponse(status: number): GoogleHealthError {
	return new GoogleHealthError('invalid_response', status, false);
}

function invalidRequest(): GoogleHealthError {
	return new GoogleHealthError('invalid_request', null, false);
}

function isRetryableStatus(status: number): boolean {
	return status === 429 || status >= 500;
}

function responseTooLarge(status: number): GoogleHealthError {
	return new GoogleHealthError('response_too_large', status, isRetryableStatus(status));
}

function requestTimeout(): GoogleHealthError {
	return new GoogleHealthError('request_timeout', null, true);
}

function requiredBoundedString(
	value: unknown,
	maximumLength = MAX_CREDENTIAL_LENGTH
): string | null {
	if (
		typeof value !== 'string' ||
		value.length === 0 ||
		value.length > maximumLength ||
		value.trim() !== value
	) {
		return null;
	}
	return value;
}

function assertCredential(value: string): void {
	if (requiredBoundedString(value) === null) throw invalidRequest();
}

function assertRedirectUri(value: string): void {
	if (requiredBoundedString(value, 2048) === null) throw invalidRequest();
	let url: URL;
	try {
		url = new URL(value);
	} catch {
		throw invalidRequest();
	}
	// Google accepts plain HTTP redirects only for loopback hosts during local development.
	const isLoopbackHttp =
		url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1');
	if (
		(url.protocol !== 'https:' && !isLoopbackHttp) ||
		url.username !== '' ||
		url.password !== '' ||
		url.hash !== '' ||
		url.search !== ''
	) {
		throw invalidRequest();
	}
}

function parseGrantedScopes(value: unknown, status: number): string[] {
	const rawScopes = requiredBoundedString(value, 16_384);
	if (rawScopes === null) throw invalidResponse(status);
	const approved = new Set(GOOGLE_HEALTH_READ_SCOPES);
	const seen = new Set<string>();
	const grantedScopes: string[] = [];
	for (const scope of rawScopes.trim().split(/\s+/)) {
		if (approved.has(scope) && !seen.has(scope)) {
			seen.add(scope);
			grantedScopes.push(scope);
		}
	}
	return grantedScopes;
}

type RequestDeadline = {
	controller: AbortController;
	timedOut: () => boolean;
	expired: Promise<never>;
	finish: () => void;
};

function createRequestDeadline(): RequestDeadline {
	const controller = new AbortController();
	let didTimeOut = false;
	const { promise: expired, reject: rejectExpired } = Promise.withResolvers<never>();
	const timeout = setTimeout(() => {
		didTimeOut = true;
		controller.abort();
		rejectExpired(requestTimeout());
	}, REQUEST_TIMEOUT_MS);
	return {
		controller,
		timedOut: () => didTimeOut,
		expired,
		finish: () => clearTimeout(timeout)
	};
}

const textEncoder = new TextEncoder();

function encodedByteLength(value: string): number {
	return textEncoder.encode(value).byteLength;
}

function assertRequestBounds(input: string, init: RequestInit): void {
	if (encodedByteLength(input) > MAX_REQUEST_URL_BYTES) throw invalidRequest();
	if (init.body !== undefined) {
		if (typeof init.body !== 'string' || encodedByteLength(init.body) > MAX_REQUEST_BODY_BYTES) {
			throw invalidRequest();
		}
	}
}

async function boundedJsonObject(
	response: Response,
	limit: number,
	deadline: RequestDeadline
): Promise<PlainObject> {
	// A length that no number can hold is malformed rather than merely too large.
	if (!Number.isSafeInteger(Number(response.headers.get('content-length')))) {
		throw invalidResponse(response.status);
	}
	let bytes: Uint8Array;
	try {
		bytes = await readBounded(response, limit, deadline.expired);
	} catch (error) {
		if (error instanceof BodyError) {
			throw error.reason === 'too_large'
				? responseTooLarge(response.status)
				: invalidResponse(response.status);
		}
		if (error instanceof GoogleHealthError) throw error;
		if (deadline.timedOut()) throw requestTimeout();
		throw new GoogleHealthError('network_error', null, true);
	}
	let text: string;
	try {
		text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
	} catch {
		throw invalidResponse(response.status);
	}
	let value: unknown;
	try {
		value = JSON.parse(text);
	} catch {
		throw invalidResponse(response.status);
	}
	if (!isPlainObject(value)) throw invalidResponse(response.status);
	return value;
}

async function responseError(
	response: Response,
	deadline: RequestDeadline
): Promise<GoogleHealthError> {
	let code = `http_${response.status}`;
	try {
		const value = await boundedJsonObject(response, ERROR_RESPONSE_LIMIT_BYTES, deadline);
		if (typeof value.error === 'string') code = value.error;
	} catch (error) {
		if (
			error instanceof GoogleHealthError &&
			(error.code === 'response_too_large' ||
				error.code === 'request_timeout' ||
				error.code === 'network_error')
		) {
			throw error;
		}
		// Malformed error bodies are ignored; status remains the safe source of truth.
	}
	return new GoogleHealthError(code, response.status, isRetryableStatus(response.status));
}

async function executeRequest<Result>(
	input: string,
	init: RequestInit,
	consume: (response: Response, deadline: RequestDeadline) => Promise<Result>
): Promise<Result> {
	assertRequestBounds(input, init);
	const deadline = createRequestDeadline();
	try {
		const response = await Promise.race([
			fetch(input, { ...init, signal: deadline.controller.signal }),
			deadline.expired
		]);
		if (!response.ok) throw await responseError(response, deadline);
		return await consume(response, deadline);
	} catch (error) {
		if (error instanceof GoogleHealthError) throw error;
		if (deadline.timedOut()) throw requestTimeout();
		throw new GoogleHealthError('network_error', null, true);
	} finally {
		deadline.finish();
	}
}

async function requestJsonObject(
	input: string,
	init: RequestInit,
	responseLimit = JSON_RESPONSE_LIMIT_BYTES
): Promise<{ value: PlainObject; status: number }> {
	return await executeRequest(input, init, async (response, deadline) => ({
		value: await boundedJsonObject(response, responseLimit, deadline),
		status: response.status
	}));
}

async function requestWithoutResponseBody(input: string, init: RequestInit): Promise<void> {
	await executeRequest(input, init, async () => undefined);
}

function boundedLifetime(value: unknown, maximum: number, status: number): number {
	if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0 || value > maximum) {
		throw invalidResponse(status);
	}
	return value;
}

function parseTokenResponse(
	value: PlainObject,
	status: number,
	scopeFallback?: readonly string[]
): GoogleTokenResult {
	const accessToken = requiredBoundedString(value.access_token);
	if (accessToken === null || value.token_type !== 'Bearer') {
		throw invalidResponse(status);
	}

	const expiresIn = boundedLifetime(value.expires_in, MAX_ACCESS_TOKEN_LIFETIME_SECONDS, status);
	let grantedScopes: string[];
	if (value.scope === undefined) {
		if (scopeFallback === undefined) throw invalidResponse(status);
		grantedScopes = [...scopeFallback];
	} else {
		grantedScopes = parseGrantedScopes(value.scope, status);
	}
	const refreshToken =
		value.refresh_token === undefined ? null : requiredBoundedString(value.refresh_token);
	if (value.refresh_token !== undefined && refreshToken === null) {
		throw invalidResponse(status);
	}

	return {
		accessToken,
		expiresIn,
		grantedScopes,
		tokenType: 'Bearer',
		...(refreshToken === null ? {} : { refreshToken })
	};
}

export function buildAuthorizationUrl(args: {
	clientId: string;
	redirectUri: string;
	state: string;
}): string {
	assertCredential(args.clientId);
	assertRedirectUri(args.redirectUri);

	const url = new URL(AUTH_URL);
	url.searchParams.set('client_id', args.clientId);
	url.searchParams.set('redirect_uri', args.redirectUri);
	url.searchParams.set('response_type', 'code');
	url.searchParams.set('scope', GOOGLE_HEALTH_READ_SCOPES.join(' '));
	url.searchParams.set('access_type', 'offline');
	url.searchParams.set('include_granted_scopes', 'true');
	url.searchParams.set('prompt', 'consent');
	url.searchParams.set('state', args.state);
	return url.toString();
}

export async function exchangeAuthorizationCode(args: {
	code: string;
	clientId: string;
	clientSecret: string;
	redirectUri: string;
}): Promise<GoogleTokenResult> {
	assertCredential(args.code);
	assertCredential(args.clientId);
	assertCredential(args.clientSecret);
	assertRedirectUri(args.redirectUri);
	const body = new URLSearchParams({
		code: args.code,
		client_id: args.clientId,
		client_secret: args.clientSecret,
		redirect_uri: args.redirectUri,
		grant_type: 'authorization_code'
	});
	const response = await requestJsonObject(TOKEN_URL, {
		method: 'POST',
		headers: { 'content-type': 'application/x-www-form-urlencoded' },
		body: body.toString()
	});
	return parseTokenResponse(response.value, response.status);
}

export async function refreshAccessToken(args: {
	refreshToken: string;
	clientId: string;
	clientSecret: string;
	grantedScopes: readonly string[];
}): Promise<GoogleTokenResult> {
	assertCredential(args.refreshToken);
	assertCredential(args.clientId);
	assertCredential(args.clientSecret);
	const body = new URLSearchParams({
		refresh_token: args.refreshToken,
		client_id: args.clientId,
		client_secret: args.clientSecret,
		grant_type: 'refresh_token'
	});
	const response = await requestJsonObject(TOKEN_URL, {
		method: 'POST',
		headers: { 'content-type': 'application/x-www-form-urlencoded' },
		body: body.toString()
	});
	return parseTokenResponse(response.value, response.status, args.grantedScopes);
}

export async function getHealthIdentity(accessToken: string): Promise<{ healthUserId: string }> {
	assertCredential(accessToken);
	const response = await requestJsonObject(`${HEALTH_BASE_URL}/users/me/identity`, {
		method: 'GET',
		headers: { authorization: `Bearer ${accessToken}` }
	});
	const healthUserId = response.value.healthUserId;
	if (typeof healthUserId !== 'string' || !/^[A-Za-z0-9-]{1,63}$/.test(healthUserId)) {
		throw invalidResponse(response.status);
	}
	return { healthUserId };
}

export async function revokeGoogleToken(refreshToken: string): Promise<void> {
	assertCredential(refreshToken);
	await requestWithoutResponseBody(`${REVOKE_URL}?token=${encodeURIComponent(refreshToken)}`, {
		method: 'POST',
		headers: { 'content-type': 'application/x-www-form-urlencoded' }
	});
}

export interface GoogleHealthTimeFilter extends Pick<MetricFilterStrategy, 'axis' | 'field'> {
	readonly start: string;
	readonly end?: string;
}

export interface GoogleHealthPageResult {
	readonly points: readonly unknown[];
	readonly nextPageToken?: string;
}

function parsePageToken(value: unknown): string | undefined {
	if (value === undefined || value === '') return undefined;
	return requiredBoundedString(value, MAX_PAGE_TOKEN_LENGTH) ?? undefined;
}

function dataPointsFromResponse(
	response: PlainObject,
	readMode: MetricReadMode,
	pageSize: number
): GoogleHealthPageResult {
	const field = readMode === 'dailyRollUp' ? 'rollupDataPoints' : 'dataPoints';
	const value = response[field];
	if (value !== undefined && !Array.isArray(value)) throw invalidResponse(200);
	const points = value ?? [];
	if (!Array.isArray(points) || points.length > pageSize) throw invalidResponse(200);
	const nextPageToken = parsePageToken(response.nextPageToken);
	if (
		response.nextPageToken !== undefined &&
		response.nextPageToken !== '' &&
		nextPageToken === undefined
	) {
		throw invalidResponse(200);
	}
	return { points, ...(nextPageToken === undefined ? {} : { nextPageToken }) };
}

function filterExpression({ field, start, end }: GoogleHealthTimeFilter): string {
	const lower = `${field} >= "${start}"`;
	return end === undefined ? lower : `${lower} AND ${field} < "${end}"`;
}

/** Reads one page. `range` is for daily roll-ups only, and `filter` for every other read. */
export async function fetchGoogleHealthDataPage(args: {
	accessToken: string;
	dataType: string;
	readMode: MetricReadMode;
	pageSize: number;
	pageToken?: string;
	filter?: GoogleHealthTimeFilter;
	range?: { start: string; end: string };
}): Promise<GoogleHealthPageResult> {
	if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(args.dataType)) throw invalidRequest();
	if (!Number.isInteger(args.pageSize) || args.pageSize < 1 || args.pageSize > 1000) {
		throw invalidRequest();
	}
	assertCredential(args.accessToken);
	if (
		args.pageToken !== undefined &&
		requiredBoundedString(args.pageToken, MAX_PAGE_TOKEN_LENGTH) === null
	) {
		throw invalidRequest();
	}
	const method = args.readMode === 'list' ? '' : `:${args.readMode}`;
	const url = new URL(`${HEALTH_BASE_URL}/users/me/dataTypes/${args.dataType}/dataPoints${method}`);
	const headers = { authorization: `Bearer ${args.accessToken}` };
	let init: RequestInit = { method: 'GET', headers };
	if (args.readMode === 'dailyRollUp') {
		const { range } = args;
		const start = range === undefined ? null : parseCivilDate(range.start);
		const end = range === undefined ? null : parseCivilDate(range.end);
		if (range === undefined || start === null || end === null || range.start >= range.end) {
			throw invalidRequest();
		}
		init = {
			method: 'POST',
			headers: { ...headers, 'content-type': 'application/json' },
			body: JSON.stringify({
				range: { start: { date: start }, end: { date: end } },
				windowSizeDays: 1,
				pageSize: args.pageSize,
				pageToken: args.pageToken
			})
		};
	} else {
		url.searchParams.set('pageSize', String(args.pageSize));
		if (args.pageToken !== undefined) url.searchParams.set('pageToken', args.pageToken);
		if (args.filter !== undefined) url.searchParams.set('filter', filterExpression(args.filter));
	}
	const response = await requestJsonObject(url.toString(), init, HEALTH_PAGE_RESPONSE_LIMIT_BYTES);
	return dataPointsFromResponse(response.value, args.readMode, args.pageSize);
}
