import { error } from '@sveltejs/kit';
import { getRequestEvent } from '$app/server';
import { TIME_ZONE_COOKIE } from '#lib/time-zone.js';
import { localDate, resolveTimeZone } from './dashboard';

/** Returns the signed-in user's ID inside a remote function or endpoint, or responds with 401. */
export function requireUserId(): string {
	const { locals } = getRequestEvent();
	if (locals.user === undefined) error(401, 'Not authenticated');
	return locals.user.id;
}

/** The signed-in user and their local today, from the time zone cookie. */
export function requestContext() {
	const userId = requireUserId();
	const timeZone = resolveTimeZone(getRequestEvent().cookies.get(TIME_ZONE_COOKIE));
	return { userId, timeZone, today: localDate(timeZone, new Date()) };
}
