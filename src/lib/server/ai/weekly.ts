import { and, eq, isNull, or } from 'drizzle-orm';
import { dayFromNumber, dayNumber, weekStart } from '#lib/days.js';
import type { AiConfig } from './config';
import { aiInsight, aiSettings, csvSettings, user } from '../db/schema';
import type { Database } from '../db/types';
import { localDate, resolveTimeZone } from '../dashboard';
import { AiNotEnoughDataError } from './errors';
import { generateInsight } from './insights';
import type { AiLocale } from './settings';
import { cleanupAiUsage } from './usage';

export interface DueWeeklySummary {
	userId: string;
	timeZone: string;
	locale: AiLocale;
	today: string;
	subject: string;
}

const hourFormatters = new Map<string, Intl.DateTimeFormat>();

function localHour(timeZone: string, now: Date): number {
	let formatter = hourFormatters.get(timeZone);
	if (formatter === undefined) {
		formatter = new Intl.DateTimeFormat('en-GB', {
			timeZone,
			hour: '2-digit',
			hourCycle: 'h23'
		});
		if (hourFormatters.size < 1_000) hourFormatters.set(timeZone, formatter);
	}
	const hour = formatter.formatToParts(now).find((part) => part.type === 'hour')?.value;
	return Number(hour);
}

export async function findDueWeeklySummaries(
	db: Database,
	now = new Date()
): Promise<DueWeeklySummary[]> {
	const users = await db
		.select({
			userId: user.id,
			timeZone: csvSettings.timeZone,
			locale: aiSettings.locale,
			enabled: aiSettings.enabled
		})
		.from(user)
		.leftJoin(aiSettings, eq(aiSettings.userId, user.id))
		.leftJoin(csvSettings, eq(csvSettings.userId, user.id))
		.where(or(isNull(aiSettings.userId), eq(aiSettings.enabled, true)));
	const due: DueWeeklySummary[] = [];
	for (const account of users) {
		const timeZone = resolveTimeZone(account.timeZone ?? undefined);
		const today = localDate(timeZone, now);
		if (weekStart(today) !== today || localHour(timeZone, now) < 7) continue;
		const subject = dayFromNumber(dayNumber(today) - 7);
		const [existing] = await db
			.select({ createdAt: aiInsight.createdAt })
			.from(aiInsight)
			.where(
				and(
					eq(aiInsight.userId, account.userId),
					eq(aiInsight.kind, 'weekly'),
					eq(aiInsight.subject, subject)
				)
			)
			.limit(1);
		// A summary written before the week ended covers only part of it, so it is written again.
		if (existing === undefined || localDate(timeZone, existing.createdAt) < today) {
			due.push({
				userId: account.userId,
				timeZone,
				locale: account.locale === 'es' ? 'es' : 'en',
				today,
				subject
			});
		}
	}
	return due;
}

export async function runWeeklyAiJob(
	db: Database,
	ai: AiConfig,
	now = new Date()
): Promise<{ generated: number; skipped: number; deletedUsage: number }> {
	const deletedUsage = await cleanupAiUsage(db, localDate('UTC', now));
	const due = await findDueWeeklySummaries(db, now);
	let generated = 0;
	let skipped = 0;
	for (const account of due) {
		try {
			await generateInsight(db, ai, account.userId, 'weekly', account.subject, {
				timeZone: account.timeZone,
				today: account.today,
				day: account.today,
				locale: account.locale,
				countUsage: false
			});
			generated += 1;
		} catch (cause) {
			if (cause instanceof AiNotEnoughDataError) {
				skipped += 1;
				continue;
			}
			console.error('[ai-weekly] failed for account', account.userId, cause);
		}
	}
	return { generated, skipped, deletedUsage };
}
