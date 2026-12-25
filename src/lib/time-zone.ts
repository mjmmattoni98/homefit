/**
 * Cookie through which the browser tells the server its time zone, so dashboard days split at
 * the user's local midnight even when the page is rendered on the server.
 */
export const TIME_ZONE_COOKIE = 'tz';

/**
 * Tells the server the browser's time zone when `serverZone`, in which it dated what the page
 * shows, is another one: on the first visit, or after travelling. True when the page should ask
 * for its data again.
 */
export function adoptBrowserTimeZone(serverZone: string): boolean {
	const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
	if (timeZone === serverZone) return false;
	document.cookie = `${TIME_ZONE_COOKIE}=${encodeURIComponent(timeZone)}; path=/; max-age=31536000; samesite=lax`;
	return true;
}
