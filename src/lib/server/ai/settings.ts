import { and, eq } from 'drizzle-orm';
import type { Database } from '../db/types';
import { aiChat, aiInsight, aiSettings, aiUsage } from '../db/schema';

export type AiLocale = 'en' | 'es';

export interface AiStatus {
	configured: boolean;
	enabled: boolean;
	remaining: number;
	limit: number;
}

export async function isAiEnabled(db: Database, userId: string): Promise<boolean> {
	const [row] = await db
		.select({ enabled: aiSettings.enabled })
		.from(aiSettings)
		.where(eq(aiSettings.userId, userId))
		.limit(1);
	return row?.enabled ?? true;
}

export async function aiStatus(
	db: Database,
	userId: string,
	day: string,
	configured: boolean,
	limit: number
): Promise<AiStatus> {
	const [enabled, [usageRow]] = await Promise.all([
		isAiEnabled(db, userId),
		db
			.select({ count: aiUsage.count })
			.from(aiUsage)
			.where(and(eq(aiUsage.userId, userId), eq(aiUsage.day, day)))
			.limit(1)
	]);
	const used = usageRow?.count ?? 0;
	return {
		configured,
		enabled,
		remaining: configured && enabled ? Math.max(0, limit - used) : 0,
		limit
	};
}

export async function setAiEnabled(db: Database, userId: string, enabled: boolean): Promise<void> {
	await db
		.insert(aiSettings)
		.values({ userId, enabled })
		.onConflictDoUpdate({
			target: aiSettings.userId,
			set: { enabled, updatedAt: new Date() }
		});
}

export async function recordAiLocale(
	db: Database,
	userId: string,
	locale: AiLocale
): Promise<void> {
	await db
		.insert(aiSettings)
		.values({ userId, locale })
		.onConflictDoUpdate({
			target: aiSettings.userId,
			set: { locale, updatedAt: new Date() }
		});
}

export async function deleteAiHistory(db: Database, userId: string): Promise<void> {
	await db.transaction(async (tx) => {
		await tx.delete(aiChat).where(eq(aiChat.userId, userId));
		await tx.delete(aiInsight).where(eq(aiInsight.userId, userId));
	});
}
