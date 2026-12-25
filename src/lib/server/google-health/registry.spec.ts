import { describe, expect, it } from 'vitest';
import { GOOGLE_HEALTH_READ_SCOPES, METRIC_DEFINITIONS, getMetricDefinition } from './registry';

const EXPECTED_DEFINITION_ROWS = [
	'active-energy-burned|activeEnergyBurned|interval|activity|activity_and_fitness|reconcile|false|sum|kcal',
	'active-minutes|activeMinutes|interval|activity|activity_and_fitness|reconcile|false|sum|min',
	'active-zone-minutes|activeZoneMinutes|interval|activity|activity_and_fitness|reconcile|true|sum|min',
	'activity-level|activityLevel|interval|activity|activity_and_fitness|reconcile|true|duration|',
	'altitude|altitude|interval|activity|activity_and_fitness|reconcile|true|sum|m',
	'basal-energy-burned|basalEnergyBurned|interval|activity|activity_and_fitness|reconcile|false|sum|kcal',
	'blood-glucose|bloodGlucose|sample|vitals|health_metrics_and_measurements|reconcile|true|average|mmol/L',
	'body-fat|bodyFat|sample|body|health_metrics_and_measurements|reconcile|true|average|%',
	'calories-in-heart-rate-zone|caloriesInHeartRateZone|daily|activity|activity_and_fitness|dailyRollUp|true|sum|kcal',
	'core-body-temperature|coreBodyTemperature|sample|vitals|health_metrics_and_measurements|reconcile|false|average|°C',
	'daily-heart-rate-variability|dailyHeartRateVariability|daily|vitals|health_metrics_and_measurements|reconcile|true|latest|ms',
	'daily-heart-rate-zones|dailyHeartRateZones|daily|vitals|health_metrics_and_measurements|reconcile|true|latest|',
	'daily-oxygen-saturation|dailyOxygenSaturation|daily|vitals|health_metrics_and_measurements|reconcile|true|average|%',
	'daily-respiratory-rate|dailyRespiratoryRate|daily|vitals|health_metrics_and_measurements|reconcile|true|average|breaths/min',
	'daily-resting-heart-rate|dailyRestingHeartRate|daily|vitals|health_metrics_and_measurements|reconcile|true|latest|bpm',
	'daily-sleep-temperature-derivations|dailySleepTemperatureDerivations|daily|vitals|health_metrics_and_measurements|reconcile|true|latest|°C',
	'daily-vo2-max|dailyVo2Max|daily|activity|activity_and_fitness|reconcile|false|latest|mL/kg/min',
	'distance|distance|interval|activity|activity_and_fitness|reconcile|true|sum|m',
	'electrocardiogram|electrocardiogram|session|vitals|ecg|list|false|latest|',
	'exercise|exercise|session|activity|activity_and_fitness|reconcile|true|duration|min',
	'floors|floors|interval|activity|activity_and_fitness|reconcile|true|sum|floors',
	'food|food|reference|nutrition|nutrition|list|false|latest|',
	'food-measurement-unit|foodMeasurementUnit|reference|nutrition|nutrition|list|false|latest|',
	'heart-rate|heartRate|sample|vitals|health_metrics_and_measurements|reconcile|true|average|bpm',
	'heart-rate-variability|heartRateVariability|sample|vitals|health_metrics_and_measurements|reconcile|true|average|ms',
	'height|height|sample|body|health_metrics_and_measurements|reconcile|true|latest|m',
	'hydration-log|hydrationLog|session|nutrition|nutrition|reconcile|true|sum|mL',
	'irregular-rhythm-notification|irregularRhythmNotification|session|vitals|irn|list|false|latest|',
	'nutrition-log|nutritionLog|session|nutrition|nutrition|reconcile|true|sum|kcal',
	'oxygen-saturation|oxygenSaturation|sample|vitals|health_metrics_and_measurements|reconcile|false|average|%',
	'respiratory-rate-sleep-summary|respiratoryRateSleepSummary|sample|vitals|health_metrics_and_measurements|reconcile|true|average|breaths/min',
	'run-vo2-max|runVo2Max|sample|activity|activity_and_fitness|reconcile|true|latest|mL/kg/min',
	'sedentary-period|sedentaryPeriod|interval|activity|activity_and_fitness|reconcile|true|duration|',
	'sleep|sleep|session|sleep|sleep|reconcile|true|duration|min',
	'steps|steps|interval|activity|activity_and_fitness|reconcile|true|sum|steps',
	'swim-lengths-data|swimLengthsData|interval|activity|activity_and_fitness|reconcile|false|sum|strokes',
	'time-in-heart-rate-zone|timeInHeartRateZone|interval|activity|activity_and_fitness|reconcile|true|duration|',
	'total-calories|totalCalories|daily|activity|activity_and_fitness|dailyRollUp|false|sum|kcal',
	'vo2-max|vo2Max|sample|activity|activity_and_fitness|reconcile|false|latest|mL/kg/min',
	'weight|weight|sample|body|health_metrics_and_measurements|reconcile|true|latest|kg'
] as const;

const EXPECTED_SCOPES = [
	'https://www.googleapis.com/auth/googlehealth.activity_and_fitness.readonly',
	'https://www.googleapis.com/auth/googlehealth.ecg.readonly',
	'https://www.googleapis.com/auth/googlehealth.health_metrics_and_measurements.readonly',
	'https://www.googleapis.com/auth/googlehealth.irn.readonly',
	'https://www.googleapis.com/auth/googlehealth.location.readonly',
	'https://www.googleapis.com/auth/googlehealth.nutrition.readonly',
	'https://www.googleapis.com/auth/googlehealth.sleep.readonly'
] as const;

function serializeDefinition(definition: (typeof METRIC_DEFINITIONS)[number]): string {
	return [
		definition.dataType,
		definition.payloadField,
		definition.recordKind,
		definition.category,
		definition.scope
			.replace('https://www.googleapis.com/auth/googlehealth.', '')
			.replace('.readonly', ''),
		definition.readMode,
		definition.webhook,
		definition.aggregation,
		definition.primaryUnit
	].join('|');
}

describe('Google Health metric registry', () => {
	it('preserves every endpoint, payload, display, aggregation, and unit classification', () => {
		expect(METRIC_DEFINITIONS.map(serializeDefinition)).toEqual(EXPECTED_DEFINITION_ROWS);
	});

	it('identifies core temperatures by where they were measured', () => {
		expect(
			getMetricDefinition('core-body-temperature')?.identityStrategy.components
		).toContainEqual({ kind: 'value', path: ['measurementLocation'] });
	});

	it('reads creation times only from payloads that have them', () => {
		expect(getMetricDefinition('heart-rate')?.payloadLifecycleTimestamps).toBe(false);
	});

	it('gives a unit to exactly the metrics with a primary value', () => {
		expect(
			METRIC_DEFINITIONS.every(
				(definition) =>
					definition.primaryUnit.length > 0 === (definition.primaryValueStrategy !== undefined)
			)
		).toBe(true);
	});

	it('requests exactly the seven approved read-only scopes', () => {
		expect(GOOGLE_HEALTH_READ_SCOPES).toEqual(EXPECTED_SCOPES);
		expect(new Set(METRIC_DEFINITIONS.map((definition) => definition.scope))).toEqual(
			new Set(EXPECTED_SCOPES.filter((scope) => !scope.includes('.location.')))
		);
	});

	it('reads exactly two data types as daily roll-ups', () => {
		const rollups = METRIC_DEFINITIONS.filter(
			(definition) => definition.readMode === 'dailyRollUp'
		);

		expect(rollups.map((definition) => definition.dataType)).toEqual([
			'calories-in-heart-rate-zone',
			'total-calories'
		]);
	});

	it('owns the exact current-v4 filter field, axis, selector, and comparison strategy', () => {
		expect(getMetricDefinition('heart-rate')?.filterStrategies).toEqual({
			physical: {
				axis: 'physical',
				selector: 'sample',
				field: 'heart_rate.sample_time.physical_time',
				comparison: 'closedOpen'
			},
			civil: {
				axis: 'civil',
				selector: 'sample',
				field: 'heart_rate.sample_time.civil_time',
				comparison: 'closedOpen'
			}
		});
		expect(getMetricDefinition('exercise')?.filterStrategies).toEqual({
			civil: {
				axis: 'civil',
				selector: 'start',
				field: 'exercise.interval.civil_start_time',
				comparison: 'closedOpen'
			}
		});
		expect(getMetricDefinition('sleep')?.filterStrategies).toEqual({
			physical: {
				axis: 'physical',
				selector: 'end',
				field: 'sleep.interval.end_time',
				comparison: 'closedOpen'
			},
			civil: {
				axis: 'civil',
				selector: 'end',
				field: 'sleep.interval.civil_end_time',
				comparison: 'closedOpen'
			}
		});
		expect(getMetricDefinition('electrocardiogram')?.filterStrategies).toEqual({
			physical: {
				axis: 'physical',
				selector: 'start',
				field: 'electrocardiogram.interval.start_time',
				comparison: 'lowerBoundOnly'
			}
		});
		expect(getMetricDefinition('daily-resting-heart-rate')?.filterStrategies).toEqual({
			civil: {
				axis: 'civil',
				selector: 'date',
				field: 'daily_resting_heart_rate.date',
				comparison: 'closedOpen'
			}
		});
	});

	it('returns definitions by exact data-type lookup', () => {
		const steps = METRIC_DEFINITIONS.find((definition) => definition.dataType === 'steps');

		expect(getMetricDefinition('steps')).toBe(steps);
		expect(getMetricDefinition('Steps')).toBeNull();
		expect(getMetricDefinition('unknown-type')).toBeNull();
	});
});
