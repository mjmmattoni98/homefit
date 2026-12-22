import type { Database } from '../../db/types';
import { loadDashboard } from '../../dashboard';
import {
	recordsByDay,
	sleepFactors,
	sleepReadiness,
	summarizeCircadian,
	summarizePeriod,
	type Period
} from '#lib/overview.js';
import type { AiDigest } from './shared';
import { round } from './shared';

export async function buildSleepDigest(
	db: Database,
	userId: string,
	timeZone: string,
	period: Period,
	now = new Date()
): Promise<AiDigest<Record<string, unknown>>> {
	const dashboard = await loadDashboard(db, userId, timeZone, now);
	const records = recordsByDay(dashboard.nights, dashboard.trainingDays);
	const summary = summarizePeriod(
		records,
		dashboard.today,
		period,
		dashboard.googleSleepNights.map((night) => night.night)
	);
	const selectedGoogle = dashboard.googleSleepNights.filter(
		(night) => night.night >= summary.from && night.night <= summary.to
	);
	const factors = sleepFactors(summary.nights, records);
	const circadian =
		summary.nights.length >= 2 ? summarizeCircadian(summary.nights, timeZone) : null;
	const readiness = sleepReadiness(records);
	const totalGoogleNights = selectedGoogle.length;
	const googleAsleep =
		totalGoogleNights === 0
			? null
			: selectedGoogle.reduce((sum, night) => sum + night.timeAsleepSeconds, 0) /
				totalGoogleNights /
				3600;

	return {
		empty: summary.nights.length === 0 && totalGoogleNights === 0 && summary.workouts === 0,
		data: {
			period,
			from: summary.from,
			to: summary.to,
			// Every `...Change` below is against the period before this one, not within it.
			changesComparedWith: summary.comparable ? `the ${period} days before ${summary.from}` : null,
			sleep: {
				sleepCycleNights: summary.nights.length,
				googleNights: totalGoogleNights,
				qualityAverage: round(summary.quality),
				qualityChangePoints: round(summary.qualityChange),
				asleepHours: round(summary.asleep === null ? null : summary.asleep / 3600),
				asleepChangeRatio: round(summary.asleepChange, 3),
				inBedHours: round(summary.inBed === null ? null : summary.inBed / 3600),
				efficiencyPercent: round(summary.efficiency),
				efficiencyChangePoints: round(summary.efficiencyChange),
				regularityPercent: round(summary.regularity),
				latencyMinutes: round(summary.latencyMin),
				googleAsleepHours: round(googleAsleep)
			},
			training: {
				workouts: summary.workouts,
				trainingDays: summary.trainingDays,
				volumeKg: round(summary.volume),
				workoutsChangeRatio: round(summary.workoutsChange, 3),
				volumeChangeRatio: round(summary.volumeChange, 3),
				acuteChronicWorkloadRatio: round(summary.acwr, 3)
			},
			circadian:
				circadian === null
					? null
					: {
							meanBedtime: circadian.meanBedtime,
							meanWakeTime: circadian.meanWakeTime,
							meanRegularityPercent: round(circadian.meanRegularity),
							meanLatencyMinutes: round(circadian.meanLatencyMin),
							socialJetlagMinutes: round(circadian.socialJetlagMin)
						},
			factors: factors.slice(0, 10).map((factor) => ({
				kind: factor.kind ?? 'note',
				note: factor.note?.startsWith('__') ? null : (factor.note ?? null),
				nightsWithFactor: factor.nights,
				nightsWithoutFactor: Math.max(0, summary.nights.length - factor.nights),
				average: round(factor.average),
				difference: round(factor.difference),
				improvement: round(factor.improvement),
				pValue: round(factor.p, 6),
				statisticallyClear: factor.clear,
				confidence:
					factor.nights < 10 ||
					summary.nights.length - factor.nights < 10 ||
					(factor.p !== null && factor.p >= 0.05)
						? 'low'
						: factor.clear
							? 'high'
							: 'medium'
			})),
			sleepReadiness:
				readiness === null
					? null
					: {
							restedTrainingDays: readiness.restedDays,
							underSleptTrainingDays: readiness.tiredDays,
							restedMeanVolumeKg: round(readiness.restedMeanVolume),
							underSleptMeanVolumeKg: round(readiness.tiredMeanVolume),
							volumeChangeRatio: round(readiness.volumeLift, 3),
							volumeEffectClear: readiness.volumeClear
						}
		}
	};
}
