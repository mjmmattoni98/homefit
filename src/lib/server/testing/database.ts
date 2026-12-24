import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import type { Logger } from 'drizzle-orm/logger';
import { drizzle } from 'drizzle-orm/pglite';
import { inject } from 'vitest';
import * as schema from '../db/schema';
import type { Database } from '../db/types';

export interface TestDatabase {
	db: Database;
	close(): Promise<void>;
}

/** An in-process PostgreSQL (PGlite) with every migration applied, from `database-snapshot.ts`. */
export async function createTestDatabase(logger?: Logger): Promise<TestDatabase> {
	const snapshot = await readFile(inject('databaseSnapshot'));
	const client = new PGlite({ loadDataDir: new Blob([snapshot]) });
	const db = drizzle(client, { schema, logger });
	return { db: db as unknown as Database, close: () => client.close() };
}

let userCounter = 0;

/** Inserts a Better Auth user row and returns its ID. */
export async function createUser(db: Database, name = 'Test user'): Promise<string> {
	userCounter += 1;
	const id = `user-${userCounter}-${Math.random().toString(36).slice(2, 8)}`;
	await db.insert(schema.user).values({ id, name, email: `${id}@example.com` });
	return id;
}
