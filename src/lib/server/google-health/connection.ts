import { randomBytes } from 'node:crypto';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { DELETE_CONFIRMATION } from '#lib/google-health/confirmation.js';
import type { Database, Executor } from '../db/types';
import {
	googleHealthConnection,
	googleHealthOAuthState,
	googleHealthSyncRun,
	googleHealthSyncCursor,
	healthDataPoint
} from '../db/schema';
import {
	GoogleHealthError,
	buildAuthorizationUrl,
	exchangeAuthorizationCode,
	getHealthIdentity,
	revokeGoogleToken
} from './api-client';
import type { GoogleHealthConfig } from './config';
import { decryptRefreshToken, encryptRefreshToken, type EncryptedTokenEnvelope } from './crypto';
import { countFinishedBackfills, initializeBackfillCursors, queueReconciliation } from './cursors';
import { sha256Base64Url } from './normalize';
import { METRIC_DEFINITIONS } from './registry';
import { SYNCABLE_STATUSES, type ConnectionStatus } from './types';

export const IMPORT_RETURN_PATH = '/dashboard/import';
export { DELETE_CONFIRMATION };
const OAUTH_STATE_LIFETIME_MS = 10 * 60 * 1000;
const STATE_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const IMPORTABLE_SCOPES = new Set(METRIC_DEFINITIONS.map((definition) => definition.scope));
const DELETE_BATCH_SIZE = 5_000;
/** Error codes that pause the whole connection instead of one metric. Also used as SQL. */
export const SHARED_ERROR = /^(token_refresh|rate_limit)_/;

type ConnectionRow = typeof googleHealthConnection.$inferSelect;

export interface ConnectionStatusView {
	status: ConnectionStatus;
	backfillTotalTypes: number;
	backfillCompletedTypes: number;
	lastSuccessfulSyncAt?: number;
	nextRetryAt?: number;
	syncIssues: SyncIssue[];
	sharedRetryAt?: number;
}

export interface SyncIssue {
	dataType: string;
	mode: 'backfill' | 'incremental';
	status: 'retry' | 'failed';
	attempts: number;
	errorCode?: string;
	nextRetryAt?: number;
}

function flowError(code: string): GoogleHealthError {
	return new GoogleHealthError(code, null, false);
}

export function storedTokenEnvelope(connection: ConnectionRow): EncryptedTokenEnvelope | null {
	const { encryptedRefreshToken, tokenNonce, tokenTag, tokenKeyVersion } = connection;
	if (
		encryptedRefreshToken === null ||
		tokenNonce === null ||
		tokenTag === null ||
		tokenKeyVersion === null
	) {
		return null;
	}
	return { encryptedRefreshToken, tokenNonce, tokenTag, tokenKeyVersion };
}

async function connectionForUpdate(tx: Executor, userId: string): Promise<ConnectionRow | null> {
	const [connection] = await tx
		.select()
		.from(googleHealthConnection)
		.where(eq(googleHealthConnection.userId, userId))
		.for('update');
	return connection ?? null;
}

export async function getConnectionStatus(
	db: Database,
	userId: string
): Promise<ConnectionStatusView | null> {
	const [connection] = await db
		.select()
		.from(googleHealthConnection)
		.where(eq(googleHealthConnection.userId, userId));
	if (connection === undefined) return null;
	const ms = (value: Date | null) => (value === null ? undefined : value.getTime());
	const cursors = await db
		.select({
			dataType: googleHealthSyncCursor.dataType,
			mode: googleHealthSyncCursor.mode,
			status: googleHealthSyncCursor.status,
			attempts: googleHealthSyncCursor.attempt,
			nextAttemptAt: googleHealthSyncCursor.nextAttemptAt,
			errorCode: sql<string | null>`(
				select ${googleHealthSyncRun.errorCode} from ${googleHealthSyncRun}
				where ${googleHealthSyncRun.connectionId} = ${googleHealthSyncCursor.connectionId}
					and ${googleHealthSyncRun.dataType} = ${googleHealthSyncCursor.dataType}
					and ${googleHealthSyncRun.mode} = ${googleHealthSyncCursor.mode}
					and ${googleHealthSyncRun.status} = 'failed'
				order by ${googleHealthSyncRun.startedAt} desc limit 1
			)`
		})
		.from(googleHealthSyncCursor)
		.where(
			and(
				eq(googleHealthSyncCursor.connectionId, connection.id),
				eq(googleHealthSyncCursor.generation, connection.generation),
				inArray(googleHealthSyncCursor.status, ['retry', 'failed'])
			)
		);
	const syncIssues: SyncIssue[] = cursors.map((cursor) => ({
		dataType: cursor.dataType,
		mode: cursor.mode,
		status: cursor.status as SyncIssue['status'],
		attempts: cursor.attempts,
		errorCode: cursor.errorCode ?? undefined,
		nextRetryAt: cursor.status === 'retry' ? ms(cursor.nextAttemptAt) : undefined
	}));
	const retryTimes = syncIssues.flatMap((issue) => issue.nextRetryAt ?? []);
	const retryAt = retryTimes.length > 0 ? Math.min(...retryTimes) : undefined;
	const status =
		SYNCABLE_STATUSES.has(connection.status) && syncIssues.some((issue) => issue.status === 'retry')
			? 'delayed'
			: connection.status;
	const sharedRetryAt = SHARED_ERROR.test(connection.lastErrorCode ?? '')
		? ms(connection.nextRetryAt)
		: undefined;
	return {
		status,
		backfillTotalTypes: connection.backfillTotalTypes,
		backfillCompletedTypes: Math.max(
			0,
			connection.backfillCompletedTypes -
				syncIssues.filter((issue) => issue.mode === 'backfill' && issue.status === 'failed').length
		),
		lastSuccessfulSyncAt: ms(connection.lastSuccessfulSyncAt),
		nextRetryAt: sharedRetryAt ?? retryAt ?? ms(connection.nextRetryAt),
		syncIssues,
		sharedRetryAt
	};
}

/** Starts the OAuth flow, storing only a digest of the single-use state. */
export async function beginConnection(
	db: Database,
	config: GoogleHealthConfig,
	userId: string
): Promise<{ authorizationUrl: string }> {
	const state = randomBytes(32).toString('base64url');
	const authorizationUrl = buildAuthorizationUrl({
		clientId: config.clientId,
		redirectUri: config.redirectUri,
		state
	});
	const [connection] = await db
		.select({
			id: googleHealthConnection.id,
			status: googleHealthConnection.status,
			generation: googleHealthConnection.generation
		})
		.from(googleHealthConnection)
		.where(eq(googleHealthConnection.userId, userId));
	if (connection?.status === 'deleting') {
		throw new Error('Google Health data deletion is in progress');
	}
	await db.insert(googleHealthOAuthState).values({
		userId,
		stateDigest: sha256Base64Url(state),
		expectedConnectionId: connection?.id ?? null,
		expectedGeneration: connection?.generation ?? null,
		expiresAt: new Date(Date.now() + OAUTH_STATE_LIFETIME_MS)
	});
	return { authorizationUrl };
}

/**
 * Completes the OAuth callback: consumes the state, exchanges the code, stores the encrypted
 * refresh token and queues the historical import. Throws a {@link GoogleHealthError} on failure.
 */
export async function completeConnection(
	db: Database,
	config: GoogleHealthConfig,
	args: { code: string; state: string; userId: string }
): Promise<{ connectionId: string }> {
	if (!STATE_PATTERN.test(args.state)) throw flowError('invalid_state');
	// Claim the state once, but keep it until the connection is saved: deleting the connection
	// meanwhile removes the user's states, which cancels this callback.
	const [oauthState] = await db
		.update(googleHealthOAuthState)
		.set({ consumedAt: new Date() })
		.where(
			and(
				eq(googleHealthOAuthState.stateDigest, sha256Base64Url(args.state)),
				isNull(googleHealthOAuthState.consumedAt),
				sql`${googleHealthOAuthState.expiresAt} > now()`
			)
		)
		.returning();
	// The callback must land in the same HomeFit session that started the authorization.
	if (oauthState === undefined || oauthState.userId !== args.userId)
		throw flowError('invalid_state');

	const tokens = await exchangeAuthorizationCode({
		code: args.code,
		clientId: config.clientId,
		clientSecret: config.clientSecret,
		redirectUri: config.redirectUri
	});
	if (tokens.refreshToken === undefined) throw flowError('missing_refresh_token');
	if (!tokens.grantedScopes.some((scope) => IMPORTABLE_SCOPES.has(scope))) {
		throw flowError('no_importable_scopes');
	}
	const { healthUserId } = await getHealthIdentity(tokens.accessToken);
	const envelope = await encryptRefreshToken(
		tokens.refreshToken,
		oauthState.userId,
		config.keyring.activeKey,
		config.keyring.activeVersion
	);
	const { grantedScopes } = tokens;

	try {
		return await db.transaction(async (tx) => {
			const existing = await connectionForUpdate(tx, oauthState.userId);
			const [claimed] = await tx
				.delete(googleHealthOAuthState)
				.where(eq(googleHealthOAuthState.id, oauthState.id))
				.returning({ id: googleHealthOAuthState.id });
			if (claimed === undefined) {
				throw flowError('connection_lifecycle_changed');
			}
			if (
				(existing?.id ?? null) !== oauthState.expectedConnectionId ||
				(existing?.generation ?? null) !== oauthState.expectedGeneration
			) {
				throw flowError('connection_lifecycle_changed');
			}
			const generation = (existing?.generation ?? 0) + 1;
			const values = {
				healthUserId,
				status: 'backfilling' as const,
				...envelope,
				grantedScopes,
				generation,
				backfillTotalTypes: 0,
				backfillCompletedTypes: 0,
				lastErrorCode: null,
				lastErrorMessage: null,
				nextRetryAt: null,
				disconnectedAt: null
			};
			let connectionId: string;
			if (existing === null) {
				const [created] = await tx
					.insert(googleHealthConnection)
					.values({ userId: oauthState.userId, ...values })
					.returning({ id: googleHealthConnection.id });
				connectionId = created.id;
			} else {
				connectionId = existing.id;
				await tx
					.update(googleHealthConnection)
					.set(values)
					.where(eq(googleHealthConnection.id, connectionId));
				await failRunningRuns(tx, connectionId, 'stale_generation');
			}
			const total = await initializeBackfillCursors(tx, {
				connectionId,
				generation,
				grantedScopes
			});
			await tx
				.update(googleHealthConnection)
				.set({ backfillTotalTypes: total })
				.where(eq(googleHealthConnection.id, connectionId));
			return { connectionId };
		});
	} catch (error) {
		await revokeEnvelope(config, oauthState.userId, envelope);
		throw error;
	}
}

/** Queues an overlapping reconciliation of every granted metric. */
export async function requestManualSync(
	db: Database,
	userId: string
): Promise<{ connectionId: string; queued: number }> {
	return await db.transaction(async (tx) => {
		const connection = await connectionForUpdate(tx, userId);
		if (connection === null) throw new Error('Google Health connection not found');
		if (!SYNCABLE_STATUSES.has(connection.status)) {
			throw new Error('Google Health connection is not ready to sync');
		}
		const queued = await queueReconciliation(tx, toCursorOwner(connection), 'manual', Date.now());
		// Retry from the committed page, without resetting the token or reconciliation range.
		await tx
			.update(googleHealthSyncCursor)
			.set({ status: 'queued', nextAttemptAt: null })
			.where(
				and(
					eq(googleHealthSyncCursor.connectionId, connection.id),
					eq(googleHealthSyncCursor.generation, connection.generation),
					eq(googleHealthSyncCursor.status, 'retry')
				)
			);
		const completed = await countFinishedBackfills(tx, connection.id, connection.generation);
		await tx
			.update(googleHealthConnection)
			.set({
				status: completed < connection.backfillTotalTypes ? 'backfilling' : 'active',
				nextRetryAt: null,
				lastErrorCode: null,
				lastErrorMessage: null
			})
			.where(eq(googleHealthConnection.id, connection.id));
		return { connectionId: connection.id, queued };
	});
}

export function toCursorOwner(connection: ConnectionRow) {
	return {
		connectionId: connection.id,
		generation: connection.generation,
		grantedScopes: connection.grantedScopes
	};
}

async function failRunningRuns(
	tx: Executor,
	connectionId: string,
	errorCode: string
): Promise<void> {
	await tx
		.update(googleHealthSyncRun)
		.set({
			status: 'failed',
			finishedAt: new Date(),
			errorCode,
			errorMessage: 'Google Health connection generation changed'
		})
		.where(
			and(
				eq(googleHealthSyncRun.connectionId, connectionId),
				eq(googleHealthSyncRun.status, 'running')
			)
		);
}

/** Ends the generation and clears the credential, which is returned so it can be revoked. */
async function invalidateConnection(
	tx: Executor,
	connection: ConnectionRow,
	status: 'disconnected' | 'deleting'
): Promise<EncryptedTokenEnvelope | null> {
	await failRunningRuns(tx, connection.id, status);
	await tx
		.update(googleHealthConnection)
		.set({
			status,
			generation: connection.generation + 1,
			encryptedRefreshToken: null,
			tokenNonce: null,
			tokenTag: null,
			tokenKeyVersion: null,
			lastErrorCode: null,
			lastErrorMessage: null,
			nextRetryAt: null,
			disconnectedAt: new Date()
		})
		.where(eq(googleHealthConnection.id, connection.id));
	return storedTokenEnvelope(connection);
}

/**
 * Stops synchronization and removes the usable credential while retaining imported data.
 * Remote revocation is best effort: local invalidation is authoritative.
 */
export async function disconnect(
	db: Database,
	config: GoogleHealthConfig,
	userId: string
): Promise<void> {
	const envelope = await db.transaction(async (tx) => {
		const connection = await connectionForUpdate(tx, userId);
		if (connection === null) throw new Error('Google Health connection not found');
		if (connection.status === 'deleting')
			throw new Error('Google Health data deletion is in progress');
		if (connection.status === 'disconnected') return null;
		return await invalidateConnection(tx, connection, 'disconnected');
	});
	if (envelope !== null) await revokeEnvelope(config, userId, envelope);
}

/**
 * Marks the connection for deletion and invalidates its credential. The caller must schedule
 * {@link deleteConnectionDataBatch} until it reports completion.
 */
export async function beginDeletion(
	db: Database,
	config: GoogleHealthConfig,
	userId: string,
	confirmation: string
): Promise<{ connectionId: string; generation: number }> {
	if (confirmation !== DELETE_CONFIRMATION)
		throw new Error(`Type ${DELETE_CONFIRMATION} to confirm`);
	const { connectionId, generation, envelope } = await db.transaction(async (tx) => {
		const connection = await connectionForUpdate(tx, userId);
		if (connection === null) throw new Error('Google Health connection not found');
		if (connection.status === 'deleting') {
			return { connectionId: connection.id, generation: connection.generation, envelope: null };
		}
		return {
			connectionId: connection.id,
			generation: connection.generation + 1,
			envelope: await invalidateConnection(tx, connection, 'deleting')
		};
	});
	if (envelope !== null) await revokeEnvelope(config, userId, envelope);
	return { connectionId, generation };
}

/**
 * Deletes one bounded batch of Google-imported points. Once none remain the connection row is
 * removed, which cascades to summaries, cursors, runs and tombstones. CSV imports are untouched.
 */
export async function deleteConnectionDataBatch(
	db: Database,
	connectionId: string,
	generation: number
): Promise<'continue' | 'done' | 'stale'> {
	return await db.transaction(async (tx) => {
		const [connection] = await tx
			.select()
			.from(googleHealthConnection)
			.where(eq(googleHealthConnection.id, connectionId))
			.for('update');
		if (connection === undefined) return 'done';
		if (connection.status !== 'deleting' || connection.generation !== generation) return 'stale';
		const batch = tx
			.select({ id: healthDataPoint.id })
			.from(healthDataPoint)
			.where(eq(healthDataPoint.connectionId, connectionId))
			.limit(DELETE_BATCH_SIZE);
		const deleted = await tx
			.delete(healthDataPoint)
			.where(inArray(healthDataPoint.id, batch))
			.returning({ id: healthDataPoint.id });
		if (deleted.length > 0) return 'continue';
		await tx
			.delete(googleHealthOAuthState)
			.where(eq(googleHealthOAuthState.userId, connection.userId));
		await tx.delete(googleHealthConnection).where(eq(googleHealthConnection.id, connectionId));
		return 'done';
	});
}

/** Connections whose deletion was requested, so an interrupted deletion can be resumed. */
export async function findPendingDeletions(
	db: Database
): Promise<{ connectionId: string; generation: number }[]> {
	return await db
		.select({
			connectionId: googleHealthConnection.id,
			generation: googleHealthConnection.generation
		})
		.from(googleHealthConnection)
		.where(eq(googleHealthConnection.status, 'deleting'));
}

async function revokeEnvelope(
	config: GoogleHealthConfig,
	userId: string,
	envelope: EncryptedTokenEnvelope
): Promise<void> {
	try {
		const { refreshToken } = await decryptRefreshToken(envelope, userId, config.keyring);
		await revokeGoogleToken(refreshToken);
	} catch {
		// Local invalidation already committed; remote revocation is best effort.
	}
}

/** Best-effort revocation of a user's Google grant, used before their account is deleted. */
export async function revokeUserAccess(
	db: Database,
	config: GoogleHealthConfig,
	userId: string
): Promise<void> {
	const [connection] = await db
		.select()
		.from(googleHealthConnection)
		.where(eq(googleHealthConnection.userId, userId));
	if (connection === undefined) return;
	const envelope = storedTokenEnvelope(connection);
	if (envelope !== null) await revokeEnvelope(config, userId, envelope);
}
