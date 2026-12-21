import { and, asc, eq, gte, inArray, lte } from 'drizzle-orm';
import { dayFromNumber, dayNumber } from '#lib/days.js';
import { recordsByDay, sleepReadiness, summarizePeriod, type Period } from '#lib/overview.js';
import type { Database } from '../../db/types';
import { loadDashboard } from '../../dashboard';
import { loadGoalHistory } from '../../daily-goals';
import { healthDailySummary } from '../../db/schema';
import { metricMetadata } from '../../google-health/records';
import { listWorkouts } from '../../workouts';
import type { AiDigest } from './shared';
import { requireDateRange, round } from './shared';

const HEALTH_TYPES = [
	'steps',
	'daily-resting-heart-rate',
	'daily-heart-rate-variability',
	'heart-rate-variability',
	'weight'
] as const;

function periodShape(records: ReturnType<typeof recordsByDay>, from: string, to: string) {
	requireDateRange(from, to);
	const period = (dayNumber(to) - dayNumber(from) + 1) as Period;
	const summary = summarizePeriod(records, to, period);
	return {
		from,
		to,
		nights: summary.nights.length,
		qualityAverage: round(summary.quality),
		asleepHours: round(summary.asleep === null ? null : summary.asleep / 3600),
		efficiencyPercent: round(summary.efficiency),
		workouts: summary.workouts,
		trainingDays: summary.trainingDays,
		volumeKg: round(summary.volume)
	};
}

export async function buildWeeklyDigest(
	db: Database,
	userId: string,
	timeZone: string,
	weekMonday: string
): Promise<AiDigest<Record<string, unknown>>> {
	const weekSunday = dayFromNumber(dayNumber(weekMonday) + 6);
	const previousFrom = dayFromNumber(dayNumber(weekMonday) - 28);
	requireDateRange(previousFrom, weekSunday, 35);
	const [dashboard, goalHistory, recentWorkouts, healthRows] = await Promise.all([
		loadDashboard(db, userId, timeZone),
		loadGoalHistory(db, userId, weekSunday, 7),
		listWorkouts(db, userId, 500),
		db
			.select({
				dataType: healthDailySummary.dataType,
				localDate: healthDailySummary.localDate,
				sum: healthDailySummary.sum,
				average: healthDailySummary.average,
				latestValue: healthDailySummary.latestValue
			})
			.from(healthDailySummary)
			.where(
				and(
					eq(healthDailySummary.userId, userId),
					gte(healthDailySummary.localDate, weekMonday),
					lte(healthDailySummary.localDate, weekSunday),
					inArray(healthDailySummary.dataType, [...HEALTH_TYPES])
				)
			)
			.orderBy(asc(healthDailySummary.localDate))
	]);
	const records = recordsByDay(dashboard.nights, dashboard.trainingDays);
	const current = periodShape(records, weekMonday, weekSunday);
	const previous = periodShape(records, previousFrom, dayFromNumber(dayNumber(weekMonday) - 1));
	const formatter = new Intl.DateTimeFormat('en-CA', {
		timeZone,
		year: 'numeric',
		month: '2-digit',
		day: '2-digit'
	});
	const currentWorkouts = recentWorkouts.filter((workout) => {
		const day = formatter.format(workout.startTime);
		return day >= weekMonday && day <= weekSunday;
	});
	const googleNights = dashboard.googleSleepNights.filter(
		(night) => night.night >= weekMonday && night.night <= weekSunday
	);
	const googleAsleepHours =
		googleNights.length === 0
			? null
			: googleNights.reduce((sum, night) => sum + night.timeAsleepSeconds, 0) /
				googleNights.length /
				3600;
	const exerciseCounts = new Map<string, number>();
	for (const workout of currentWorkouts) {
		for (const title of workout.exerciseTitles) {
			exerciseCounts.set(title, (exerciseCounts.get(title) ?? 0) + 1);
		}
	}
	const health = new Map<
		string,
		{ values: number[]; unit: string | null; latest: { day: string; value: number } | null }
	>();
	for (const row of healthRows) {
		const value =
			row.dataType === 'steps'
				? row.sum
				: row.dataType === 'weight'
					? (row.latestValue ?? row.average)
					: (row.average ?? row.latestValue);
		if (value === null || !Number.isFinite(value)) continue;
		const metric = health.get(row.dataType) ?? {
			values: [],
			unit: metricMetadata(row.dataType).primaryUnit,
			latest: null
		};
		metric.values.push(value);
		metric.latest = { day: row.localDate, value };
		health.set(row.dataType, metric);
	}
	const healthDigest = [...health.entries()].map(([dataType, metric]) => ({
		dataType,
		unit: metric.unit,
		average: round(metric.values.reduce((sum, value) => sum + value, 0) / metric.values.length),
		latest: metric.latest
	}));
	const readiness = sleepReadiness(records);

	return {
		empty:
			current.nights === 0 &&
			googleNights.length === 0 &&
			current.workouts === 0 &&
			goalHistory.days.every((day) => day.status === 'rest') &&
			healthDigest.length === 0,
		data: {
			week: { from: weekMonday, to: weekSunday },
			current: {
				...current,
				googleSleepNights: googleNights.length,
				googleAsleepHours: round(googleAsleepHours)
			},
			previousFourWeeks: previous,
			goalCompletion: {
				completeDays: goalHistory.days.filter((day) => day.allMet).length,
				plannedDays: goalHistory.days.filter((day) => day.status !== 'rest').length,
				currentStreak: goalHistory.currentStreak,
				bestStreak: goalHistory.bestStreak
			},
			training: {
				workouts: current.workouts,
				volumeKg: current.volumeKg,
				topExercises: [...exerciseCounts.entries()]
					.sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
					.slice(0, 5)
					.map(([exercise, sessions]) => ({ exercise, sessions })),
				restedTrainingDays: readiness?.restedDays ?? 0,
				underSleptTrainingDays: readiness?.tiredDays ?? 0
			},
			health: healthDigest
		}
	};
}
