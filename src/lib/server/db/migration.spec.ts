import { mkdtemp, cp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { expect, it } from 'vitest';

it('upgrades a populated database without discarding historical duplicate workouts', async () => {
	const folder = await mkdtemp(resolve(tmpdir(), 'homefit-migration-'));
	const client = new PGlite();
	try {
		await cp(resolve('drizzle'), folder, { recursive: true });
		const journalPath = resolve(folder, 'meta/_journal.json');
		const journal = JSON.parse(await readFile(journalPath, 'utf8'));
		// Stop before the migration that marks existing walking goals, however many follow it.
		const cut = journal.entries.findIndex(
			(entry: { tag: string }) => entry.tag === '0005_walking_speed'
		);
		expect(cut).toBeGreaterThan(0);
		journal.entries = journal.entries.slice(0, cut);
		await writeFile(journalPath, JSON.stringify(journal));
		const db = drizzle(client);
		await migrate(db, { migrationsFolder: folder });
		await client.exec(`INSERT INTO "user" (id, name, email) VALUES ('synthetic-owner', 'Synthetic', 'synthetic@example.com');
   INSERT INTO workout (user_id, title, start_time, end_time) VALUES
   ('synthetic-owner', 'Original', '2026-01-01T18:00Z', '2026-01-01T19:00Z'),
   ('synthetic-owner', 'Old rename duplicate', '2026-01-01T18:00Z', '2026-01-01T19:00Z');
   INSERT INTO daily_goal (user_id, name, unit, sort_order) VALUES
   ('synthetic-owner', 'Walking pad', 'minutes', 0),
   ('synthetic-owner', 'Cinta de andar', 'minutes', 1),
   ('synthetic-owner', 'Push-ups', 'reps', 2);`);
		await migrate(db, { migrationsFolder: resolve('drizzle') });
		expect(
			(await client.query<{ count: number }>('SELECT count(*)::integer AS count FROM workout'))
				.rows[0].count
		).toBe(2);
		await client.exec(
			`INSERT INTO csv_settings (user_id, time_zone) VALUES ('synthetic-owner', 'Europe/Madrid')`
		);
		expect((await client.query('SELECT * FROM signup_gate')).rows).toEqual([]);
		expect(
			(
				await client.query<{ name: string; tracks_speed: boolean }>(
					'SELECT name, tracks_speed FROM daily_goal ORDER BY sort_order'
				)
			).rows
		).toEqual([
			{ name: 'Walking pad', tracks_speed: true },
			{ name: 'Cinta de andar', tracks_speed: true },
			{ name: 'Push-ups', tracks_speed: false }
		]);
		await client.exec(`
			INSERT INTO ai_settings (user_id, enabled, locale)
				VALUES ('synthetic-owner', true, 'en');
			INSERT INTO ai_usage (user_id, day, count)
				VALUES ('synthetic-owner', '2026-01-01', 2);
			INSERT INTO ai_insight (user_id, kind, subject, content, fingerprint, locale, model)
				VALUES (
					'synthetic-owner', 'weekly', '2025-12-29', '{"headline":"A useful week"}',
					'abc123', 'en', 'test/model'
				);
			INSERT INTO ai_chat (id, user_id, title)
				VALUES ('00000000-0000-4000-8000-000000000001', 'synthetic-owner', 'A question');
			INSERT INTO ai_chat_message (id, chat_id, role, parts)
				VALUES (
					'message-1', '00000000-0000-4000-8000-000000000001', 'user',
					'[{"type":"text","text":"How did I sleep?"}]'
				);
		`);
		expect(
			await client.query<{ count: number }>(
				`SELECT
					(SELECT count(*) FROM ai_settings)::int +
					(SELECT count(*) FROM ai_usage)::int +
					(SELECT count(*) FROM ai_insight)::int +
					(SELECT count(*) FROM ai_chat)::int +
					(SELECT count(*) FROM ai_chat_message)::int AS count`
			)
		).toMatchObject({ rows: [{ count: 5 }] });
		await client.exec(`DELETE FROM "user" WHERE id = 'synthetic-owner'`);
		expect(
			(
				await client.query<{ count: number }>(
					`SELECT
						(SELECT count(*) FROM ai_settings)::int +
						(SELECT count(*) FROM ai_usage)::int +
						(SELECT count(*) FROM ai_insight)::int +
						(SELECT count(*) FROM ai_chat)::int +
						(SELECT count(*) FROM ai_chat_message)::int AS count`
				)
			).rows[0].count
		).toBe(0);
	} finally {
		await client.close();
		await rm(folder, { recursive: true, force: true });
	}
	// A new database plus every migration can take over 4 seconds on a busy CI runner.
}, 30_000);
