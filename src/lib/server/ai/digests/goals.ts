import type { Database } from '../../db/types';
import { listGoals, loadGoalHistory } from '../../daily-goals';
import { listTrainingDays } from '../../workouts';
import type { AiDigest } from './shared';
import { round } from './shared';

export async function buildGoalsDigest(
	db: Database,
	userId: string,
	today: string,
	timeZone = 'UTC'
): Promise<AiDigest<Record<string, unknown>>> {
	const [settings, history, trainingDays] = await Promise.all([
		listGoals(db, userId, today),
		loadGoalHistory(db, userId, today, 28),
		listTrainingDays(db, userId, timeZone)
	]);
	const recentTraining = trainingDays.filter((day) => day.day <= today).slice(-28);
	const completed = history.days.filter((day) => day.allMet).length;

	return {
		empty: settings.goals.length === 0 && recentTraining.length === 0,
		data: {
			today,
			scheduleWeekdays: settings.weekdays,
			goals: settings.goals.map((goal) => ({
				name: goal.name,
				unit: goal.unit,
				target: goal.target,
				tracksSpeed: goal.tracksSpeed
			})),
			history: {
				days: history.days.map((day) => ({
					day: day.day,
					status: day.status,
					allMet: day.allMet
				})),
				completedDays: completed,
				currentStreak: history.currentStreak,
				bestStreak: history.bestStreak
			},
			recentTraining: recentTraining.map((day) => ({
				day: day.day,
				workouts: day.workouts,
				volumeKg: round(day.volume),
				workingSets: day.workingSets ?? 0,
				hardSets: day.hardSets ?? 0,
				meanRpe: round(day.meanRpe)
			}))
		}
	};
}
