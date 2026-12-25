import { getRequestEvent } from '$app/server';

/**
 * Shares one `load` per user among the queries of a request that need the same rows. Failed loads
 * are dropped so they can be retried. Outside a request (jobs, tests) every call loads again.
 */
export function perRequest<Db, T>(load: (db: Db, userId: string) => Promise<T>) {
	const cache = new WeakMap<object, Map<string, Promise<T>>>();

	// SvelteKit wraps the event anew for each remote function; only `locals` is the same object.
	function loadsByUser(): Map<string, Promise<T>> | undefined {
		let locals: object;
		try {
			locals = getRequestEvent().locals;
		} catch {
			return undefined;
		}
		let byUser = cache.get(locals);
		if (byUser === undefined) {
			byUser = new Map();
			cache.set(locals, byUser);
		}
		return byUser;
	}

	return {
		load(db: Db, userId: string): Promise<T> {
			const byUser = loadsByUser();
			const existing = byUser?.get(userId);
			if (existing !== undefined) return existing;
			const pending = load(db, userId);
			byUser?.set(userId, pending);
			void pending.catch(() => {
				if (byUser?.get(userId) === pending) byUser.delete(userId);
			});
			return pending;
		},
		/** Forgets the user's rows after this request changed them. */
		invalidate(userId: string): void {
			loadsByUser()?.delete(userId);
		}
	};
}
