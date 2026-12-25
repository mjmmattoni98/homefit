import { buildRepMaxLedger, summarizeExerciseProgression } from '#lib/progression.js';
import type { Database } from '../../db/types';
import { listScaleWeights, localDate } from '../../dashboard';
import { exerciseSessions, listExercises } from '../../workouts';
import type { AiDigest } from './shared';
import { round } from './shared';

const RECENT_SESSIONS = 12;

export async function buildExerciseDigest(
	db: Database,
	userId: string,
	exerciseTitle: string,
	timeZone: string
): Promise<AiDigest<Record<string, unknown>>> {
	const [sessions, scaleWeights, exercises] = await Promise.all([
		exerciseSessions(db, userId, exerciseTitle),
		listScaleWeights(db, userId),
		listExercises(db, userId)
	]);
	const day = (epochMs: number) => localDate(timeZone, new Date(epochMs));
	const summary = summarizeExerciseProgression(sessions, scaleWeights);
	const recent = sessions.slice(-RECENT_SESSIONS);
	const older = sessions.slice(0, -RECENT_SESSIONS);
	const mode = exercises.find((exercise) => exercise.exerciseTitle === exerciseTitle)?.mode;

	return {
		empty: sessions.length === 0,
		data: {
			exercise: exerciseTitle,
			mode: mode ?? null,
			sessionCount: sessions.length,
			prCount: summary.prCount,
			bestEstimatedOneRepMaxKg: round(summary.bestE1rm?.e1rm),
			heaviestWeightKg: round(summary.heaviest?.maxWeight),
			bestSessionVolumeKg: round(summary.biggestVolume?.volume),
			bestRelativeStrength: round(summary.bestRelativeE1rm?.ratio, 3),
			repMaxes: buildRepMaxLedger(sessions).map((entry) => ({
				reps: entry.reps,
				weightKg: round(entry.weight),
				date: day(entry.startTime),
				exact: entry.exact
			})),
			olderSessions:
				older.length === 0
					? null
					: {
							count: older.length,
							firstDate: day(older[0].startTime),
							lastDate: day(older.at(-1)!.startTime),
							averageEstimatedOneRepMaxKg: round(
								older.reduce((sum, session) => sum + session.e1rm, 0) / older.length
							),
							averageVolumeKg: round(
								older.reduce((sum, session) => sum + session.volume, 0) / older.length
							)
						},
			recentSessions: recent.map((session) => ({
				date: day(session.startTime),
				sets: session.sets,
				workingSets: session.workingSets,
				hardSets: session.hardSets,
				maxWeightKg: round(session.maxWeight),
				estimatedOneRepMaxKg: round(session.e1rm),
				volumeKg: round(session.volume),
				maxReps: round(session.maxReps),
				totalReps: round(session.totalReps),
				distanceKm: round(session.distanceKm),
				durationMinutes: round(session.durationSeconds / 60),
				meanRpe: round(session.meanRpe)
			}))
		}
	};
}
