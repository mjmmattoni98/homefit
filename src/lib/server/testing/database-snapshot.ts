import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import type { TestProject } from 'vitest/node';

declare module 'vitest' {
	export interface ProvidedContext {
		databaseSnapshot: string;
	}
}

const migrations = resolve('drizzle');
const cache = resolve('node_modules/.cache/homefit-test-db');

/** Changes with any migration, the PGlite version or this file, so a stale snapshot is never used. */
async function snapshotKey(): Promise<string> {
	const entries = await readdir(migrations, { recursive: true, withFileTypes: true });
	const files = entries
		.filter((entry) => entry.isFile())
		.map((entry) => join(entry.parentPath, entry.name))
		.sort();
	const hash = createHash('sha256');
	for (const file of [
		...files,
		resolve('node_modules/@electric-sql/pglite/package.json'),
		import.meta.filename
	]) {
		hash
			.update(file)
			.update('\0')
			.update(await readFile(file))
			.update('\0');
	}
	return hash.digest('hex').slice(0, 16);
}

/**
 * Saves one migrated PGlite database for `createTestDatabase` to load, which is about four
 * times faster than initialising and migrating a new one. Later runs reuse the file.
 */
export default async function setup(project: TestProject) {
	const path = join(cache, `${await snapshotKey()}.tar`);
	if (!existsSync(path)) {
		const client = new PGlite();
		await migrate(drizzle(client), { migrationsFolder: migrations });
		const snapshot = await client.dumpDataDir('none');
		await client.close();

		await rm(cache, { recursive: true, force: true });
		await mkdir(cache, { recursive: true });
		// Rename so that a run started at the same time never reads a partial file.
		const partial = `${path}.${process.pid}`;
		await writeFile(partial, Buffer.from(await snapshot.arrayBuffer()));
		await rename(partial, path);
	}
	project.provide('databaseSnapshot', path);
}
