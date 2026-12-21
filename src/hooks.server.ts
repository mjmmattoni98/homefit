import { secureResponse } from '#lib/server/security-headers.js';
import { sequence, type Handle, type ServerInit } from '@sveltejs/kit/hooks';
import { svelteKitHandler } from 'better-auth/svelte-kit';
import { building } from '$app/env';
import { BACKGROUND_JOBS, RUN_MIGRATIONS, ORIGIN } from '$app/env/private';
import { getTextDirection } from '#lib/paraglide/runtime.js';
import { paraglideMiddleware } from '#lib/paraglide/server.js';
import { auth } from '#lib/server/auth.js';
import { aiConfig, googleHealthConfig } from '#lib/server/config.js';
import { databaseUrl, db, pool } from '#lib/server/db/index.js';
import { runMigrations } from '#lib/server/db/migrate.js';
import { startJobs, stopJobs } from '#lib/server/jobs.js';
import { authEndpointRequests } from '#lib/server/rate-limit.js';

export const init: ServerInit = async () => {
	if (building) return;
	if (RUN_MIGRATIONS) await runMigrations(pool);
	if (googleHealthConfig !== null || aiConfig !== null) {
		await startJobs({
			connectionString: databaseUrl,
			db,
			googleHealth: googleHealthConfig,
			ai: aiConfig,
			worker: BACKGROUND_JOBS
		});
	}
	process.once('sveltekit:shutdown', async () => {
		await stopJobs();
		await pool.end();
	});
};

const handleRateLimit: Handle = async ({ event, resolve }) => {
	if (
		event.request.method === 'POST' &&
		event.url.pathname.startsWith('/api/auth/') &&
		!authEndpointRequests.consume(event.getClientAddress())
	) {
		return new Response('Too many requests', { status: 429, headers: { 'retry-after': '60' } });
	}
	return resolve(event);
};

const handleAuth: Handle = async ({ event, resolve }) => {
	const session = await auth.api.getSession({ headers: event.request.headers });
	if (session) {
		event.locals.session = session.session;
		event.locals.user = session.user;
	}
	return svelteKitHandler({ event, resolve, auth, building });
};

const handleParaglide: Handle = ({ event, resolve }) =>
	paraglideMiddleware(event.request, ({ request, locale }) => {
		return resolve(
			{ ...event, request },
			{
				transformPageChunk: ({ html }) =>
					html
						.replace('%paraglide.lang%', locale)
						.replace('%paraglide.dir%', getTextDirection(locale))
			}
		);
	});

const LATIN_WIDTH_FONT =
	'node_modules/@fontsource-variable/archivo/files/archivo-latin-wdth-normal.woff2';

const handleSecurityHeaders: Handle = async ({ event, resolve }) => {
	const response = await resolve(event, {
		preload: (asset) => asset.type !== 'font' || asset.filename === LATIN_WIDTH_FONT
	});
	return secureResponse(response, ORIGIN);
};

export const handle: Handle = sequence(
	handleSecurityHeaders,
	handleRateLimit,
	handleAuth,
	handleParaglide
);
