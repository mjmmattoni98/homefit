import { and, eq, lt, sql } from 'drizzle-orm';
import { dayFromNumber, dayNumber } from '#lib/days.js';
import type { Database } from '../db/types';
import { aiUsage } from '../db/schema';

export async function consumeAiRequest(
	db: Database,
	userId: string,
	day: string,
	limit: number
): Promise<boolean> {
	const result = (await db.execute(sql`
		insert into ${aiUsage} (user_id, day, count)
		values (${userId}, ${day}::date, 1)
		on conflict (user_id, day) do update
		set count = ${aiUsage.count} + 1
		where ${aiUsage.count} < ${limit}
		returning count
	`)) as { rows: { count: number }[] };
	return result.rows.length === 1;
}

export async function refundAiRequest(db: Database, userId: string, day: string): Promise<void> {
	await db
		.update(aiUsage)
		.set({ count: sql`greatest(${aiUsage.count} - 1, 0)` })
		.where(and(eq(aiUsage.userId, userId), eq(aiUsage.day, day)));
}

export async function cleanupAiUsage(db: Database, today: string): Promise<number> {
	const cutoff = dayFromNumber(dayNumber(today) - 30);
	const deleted = await db
		.delete(aiUsage)
		.where(lt(aiUsage.day, cutoff))
		.returning({ userId: aiUsage.userId });
	return deleted.length;
}
