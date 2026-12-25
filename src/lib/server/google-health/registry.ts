import type {
	HealthCategory,
	MetricAggregation,
	MetricRecordKind
} from '../../google-health/types';

const GOOGLE_HEALTH_SCOPE_BASE = 'https://www.googleapis.com/auth/googlehealth.';

const READ_SCOPE_SUFFIXES = [
	'activity_and_fitness',
	'ecg',
	'health_metrics_and_measurements',
	'irn',
	'location',
	'nutrition',
	'sleep'
] as const;

export const GOOGLE_HEALTH_READ_SCOPES: readonly string[] = READ_SCOPE_SUFFIXES.map(
	(scopeSuffix) => `${GOOGLE_HEALTH_SCOPE_BASE}${scopeSuffix}.readonly`
);

export type MetricReadMode = 'list' | 'reconcile' | 'dailyRollUp';

export interface MetricFilterStrategy {
	readonly field: string;
	readonly axis: 'physical' | 'civil';
	readonly selector: 'start' | 'end' | 'sample' | 'date';
	readonly comparison: 'closedOpen' | 'lowerBoundOnly';
}

export type MetricPrimaryValueStrategy =
	| {
			readonly kind: 'direct';
			readonly path: readonly string[];
			readonly multiplier: number;
	  }
	| {
			readonly kind: 'sum';
			readonly arrayPath: readonly string[];
			readonly valuePath: readonly string[];
			readonly multiplier: number;
	  }
	| {
			readonly kind: 'duration';
			readonly path: readonly string[];
			readonly secondsMultiplier: number;
			readonly intervalFallback: boolean;
	  };

export type MetricIdentityComponent =
	| {
			readonly kind: 'value';
			readonly path: readonly string[];
	  }
	| {
			readonly kind: 'firstPresent';
			readonly paths: readonly (readonly string[])[];
	  };

export interface MetricIdentityStrategy {
	readonly components: readonly MetricIdentityComponent[];
	readonly stableReferencePath?: readonly string[];
}

export interface MetricDefinition {
	readonly dataType: string;
	readonly payloadField: string;
	readonly recordKind: MetricRecordKind;
	readonly category: HealthCategory;
	readonly scope: string;
	readonly readMode: MetricReadMode;
	readonly webhook: boolean;
	readonly aggregation: MetricAggregation;
	readonly primaryUnit: string;
	readonly identityStrategy: MetricIdentityStrategy;
	readonly primaryValueStrategy?: MetricPrimaryValueStrategy;
	readonly payloadLifecycleTimestamps: boolean;
	readonly filterStrategies: Readonly<{
		physical?: MetricFilterStrategy;
		civil?: MetricFilterStrategy;
	}>;
}

type ScopeSuffix = Exclude<(typeof READ_SCOPE_SUFFIXES)[number], 'location'>;
type RawMetricDefinition = readonly [
	dataType: string,
	payloadField: string,
	recordKind: MetricRecordKind,
	category: HealthCategory,
	scopeSuffix: ScopeSuffix,
	readMode: MetricReadMode,
	webhook: boolean,
	aggregation: MetricAggregation,
	primaryUnit: string
];

// Keep the API contract auditable against Google's data-type table.
// prettier-ignore
const definitions = [
	['active-energy-burned', 'activeEnergyBurned', 'interval', 'activity', 'activity_and_fitness', 'reconcile', false, 'sum', 'kcal'],
	['active-minutes', 'activeMinutes', 'interval', 'activity', 'activity_and_fitness', 'reconcile', false, 'sum', 'min'],
	['active-zone-minutes', 'activeZoneMinutes', 'interval', 'activity', 'activity_and_fitness', 'reconcile', true, 'sum', 'min'],
	['activity-level', 'activityLevel', 'interval', 'activity', 'activity_and_fitness', 'reconcile', true, 'duration', ''],
	['altitude', 'altitude', 'interval', 'activity', 'activity_and_fitness', 'reconcile', true, 'sum', 'm'],
	['basal-energy-burned', 'basalEnergyBurned', 'interval', 'activity', 'activity_and_fitness', 'reconcile', false, 'sum', 'kcal'],
	['blood-glucose', 'bloodGlucose', 'sample', 'vitals', 'health_metrics_and_measurements', 'reconcile', true, 'average', 'mmol/L'],
	['body-fat', 'bodyFat', 'sample', 'body', 'health_metrics_and_measurements', 'reconcile', true, 'average', '%'],
	['calories-in-heart-rate-zone', 'caloriesInHeartRateZone', 'daily', 'activity', 'activity_and_fitness', 'dailyRollUp', true, 'sum', 'kcal'],
	['core-body-temperature', 'coreBodyTemperature', 'sample', 'vitals', 'health_metrics_and_measurements', 'reconcile', false, 'average', '°C'],
	['daily-heart-rate-variability', 'dailyHeartRateVariability', 'daily', 'vitals', 'health_metrics_and_measurements', 'reconcile', true, 'latest', 'ms'],
	['daily-heart-rate-zones', 'dailyHeartRateZones', 'daily', 'vitals', 'health_metrics_and_measurements', 'reconcile', true, 'latest', ''],
	['daily-oxygen-saturation', 'dailyOxygenSaturation', 'daily', 'vitals', 'health_metrics_and_measurements', 'reconcile', true, 'average', '%'],
	['daily-respiratory-rate', 'dailyRespiratoryRate', 'daily', 'vitals', 'health_metrics_and_measurements', 'reconcile', true, 'average', 'breaths/min'],
	['daily-resting-heart-rate', 'dailyRestingHeartRate', 'daily', 'vitals', 'health_metrics_and_measurements', 'reconcile', true, 'latest', 'bpm'],
	['daily-sleep-temperature-derivations', 'dailySleepTemperatureDerivations', 'daily', 'vitals', 'health_metrics_and_measurements', 'reconcile', true, 'latest', '°C'],
	['daily-vo2-max', 'dailyVo2Max', 'daily', 'activity', 'activity_and_fitness', 'reconcile', false, 'latest', 'mL/kg/min'],
	['distance', 'distance', 'interval', 'activity', 'activity_and_fitness', 'reconcile', true, 'sum', 'm'],
	['electrocardiogram', 'electrocardiogram', 'session', 'vitals', 'ecg', 'list', false, 'latest', ''],
	['exercise', 'exercise', 'session', 'activity', 'activity_and_fitness', 'reconcile', true, 'duration', 'min'],
	['floors', 'floors', 'interval', 'activity', 'activity_and_fitness', 'reconcile', true, 'sum', 'floors'],
	['food', 'food', 'reference', 'nutrition', 'nutrition', 'list', false, 'latest', ''],
	['food-measurement-unit', 'foodMeasurementUnit', 'reference', 'nutrition', 'nutrition', 'list', false, 'latest', ''],
	['heart-rate', 'heartRate', 'sample', 'vitals', 'health_metrics_and_measurements', 'reconcile', true, 'average', 'bpm'],
	['heart-rate-variability', 'heartRateVariability', 'sample', 'vitals', 'health_metrics_and_measurements', 'reconcile', true, 'average', 'ms'],
	['height', 'height', 'sample', 'body', 'health_metrics_and_measurements', 'reconcile', true, 'latest', 'm'],
	['hydration-log', 'hydrationLog', 'session', 'nutrition', 'nutrition', 'reconcile', true, 'sum', 'mL'],
	['irregular-rhythm-notification', 'irregularRhythmNotification', 'session', 'vitals', 'irn', 'list', false, 'latest', ''],
	['nutrition-log', 'nutritionLog', 'session', 'nutrition', 'nutrition', 'reconcile', true, 'sum', 'kcal'],
	['oxygen-saturation', 'oxygenSaturation', 'sample', 'vitals', 'health_metrics_and_measurements', 'reconcile', false, 'average', '%'],
	['respiratory-rate-sleep-summary', 'respiratoryRateSleepSummary', 'sample', 'vitals', 'health_metrics_and_measurements', 'reconcile', true, 'average', 'breaths/min'],
	['run-vo2-max', 'runVo2Max', 'sample', 'activity', 'activity_and_fitness', 'reconcile', true, 'latest', 'mL/kg/min'],
	['sedentary-period', 'sedentaryPeriod', 'interval', 'activity', 'activity_and_fitness', 'reconcile', true, 'duration', ''],
	['sleep', 'sleep', 'session', 'sleep', 'sleep', 'reconcile', true, 'duration', 'min'],
	['steps', 'steps', 'interval', 'activity', 'activity_and_fitness', 'reconcile', true, 'sum', 'steps'],
	['swim-lengths-data', 'swimLengthsData', 'interval', 'activity', 'activity_and_fitness', 'reconcile', false, 'sum', 'strokes'],
	['time-in-heart-rate-zone', 'timeInHeartRateZone', 'interval', 'activity', 'activity_and_fitness', 'reconcile', true, 'duration', ''],
	['total-calories', 'totalCalories', 'daily', 'activity', 'activity_and_fitness', 'dailyRollUp', false, 'sum', 'kcal'],
	['vo2-max', 'vo2Max', 'sample', 'activity', 'activity_and_fitness', 'reconcile', false, 'latest', 'mL/kg/min'],
	['weight', 'weight', 'sample', 'body', 'health_metrics_and_measurements', 'reconcile', true, 'latest', 'kg'],
] as const satisfies readonly RawMetricDefinition[];

const IDENTITY_STRATEGIES: Readonly<Partial<Record<string, MetricIdentityStrategy>>> = {
	'active-zone-minutes': {
		components: [{ kind: 'value', path: ['heartRateZone'] }]
	},
	'activity-level': {
		components: [{ kind: 'value', path: ['activityLevelType'] }]
	},
	'blood-glucose': {
		components: [
			{ kind: 'value', path: ['measurementSource'] },
			{ kind: 'value', path: ['mealType'] },
			{ kind: 'value', path: ['measurementTiming'] },
			{ kind: 'value', path: ['specimen'] }
		]
	},
	'core-body-temperature': {
		components: [
			{ kind: 'value', path: ['id'] },
			{ kind: 'value', path: ['measurementLocation'] }
		],
		stableReferencePath: ['id']
	},
	exercise: {
		components: [{ kind: 'value', path: ['exerciseType'] }]
	},
	'nutrition-log': {
		components: [
			{ kind: 'firstPresent', paths: [['food'], ['foodDisplayName']] },
			{ kind: 'value', path: ['mealType'] }
		]
	},
	sleep: {
		components: [{ kind: 'value', path: ['type'] }]
	},
	'swim-lengths-data': {
		components: [{ kind: 'value', path: ['swimStrokeType'] }]
	},
	'time-in-heart-rate-zone': {
		components: [{ kind: 'value', path: ['heartRateZoneType'] }]
	},
	'vo2-max': {
		components: [{ kind: 'value', path: ['measurementMethod'] }]
	}
};

function direct(path: readonly string[], multiplier = 1): MetricPrimaryValueStrategy {
	return { kind: 'direct', path, multiplier };
}

const PRIMARY_VALUE_STRATEGIES: Readonly<Partial<Record<string, MetricPrimaryValueStrategy>>> = {
	'active-energy-burned': direct(['kcal']),
	'active-minutes': {
		kind: 'sum',
		arrayPath: ['activeMinutesByActivityLevel'],
		valuePath: ['activeMinutes'],
		multiplier: 1
	},
	'active-zone-minutes': direct(['activeZoneMinutes']),
	altitude: direct(['gainMillimeters'], 0.001),
	'basal-energy-burned': direct(['kcal']),
	'blood-glucose': direct(['bloodGlucoseMilligramsPerDeciliter'], 1 / 18.0182),
	'body-fat': direct(['percentage']),
	'core-body-temperature': direct(['temperatureCelsius']),
	'daily-heart-rate-variability': direct(['averageHeartRateVariabilityMilliseconds']),
	'daily-oxygen-saturation': direct(['averagePercentage']),
	'daily-respiratory-rate': direct(['breathsPerMinute']),
	'daily-resting-heart-rate': direct(['beatsPerMinute']),
	'daily-sleep-temperature-derivations': direct(['nightlyTemperatureCelsius']),
	'daily-vo2-max': direct(['vo2Max']),
	distance: direct(['millimeters'], 0.001),
	exercise: {
		kind: 'duration',
		path: ['activeDuration'],
		secondsMultiplier: 1 / 60,
		intervalFallback: true
	},
	floors: direct(['count']),
	'heart-rate': direct(['beatsPerMinute']),
	'heart-rate-variability': direct(['rootMeanSquareOfSuccessiveDifferencesMilliseconds']),
	height: direct(['heightMillimeters'], 0.001),
	'hydration-log': direct(['amountConsumed', 'milliliters']),
	'nutrition-log': direct(['energy', 'kcal']),
	'oxygen-saturation': direct(['percentage']),
	'respiratory-rate-sleep-summary': direct(['fullSleepStats', 'breathsPerMinute']),
	'run-vo2-max': direct(['runVo2Max']),
	sleep: direct(['summary', 'minutesAsleep']),
	steps: direct(['count']),
	'swim-lengths-data': direct(['strokeCount']),
	'total-calories': direct(['kcalSum']),
	'vo2-max': direct(['vo2Max']),
	weight: direct(['weightGrams'], 0.001),
	'calories-in-heart-rate-zone': {
		kind: 'sum',
		arrayPath: ['caloriesInHeartRateZones'],
		valuePath: ['kcal'],
		multiplier: 1
	}
};

function getFilterStrategies(
	dataType: string,
	recordKind: MetricRecordKind
): MetricDefinition['filterStrategies'] {
	const prefix = dataType.replaceAll('-', '_');
	const make = (
		axis: 'physical' | 'civil',
		selector: MetricFilterStrategy['selector'],
		field: string,
		comparison: MetricFilterStrategy['comparison'] = 'closedOpen'
	): MetricFilterStrategy => ({ axis, selector, field, comparison });
	if (recordKind === 'sample') {
		return {
			physical: make('physical', 'sample', `${prefix}.sample_time.physical_time`),
			civil: make('civil', 'sample', `${prefix}.sample_time.civil_time`)
		};
	}
	if (recordKind === 'interval') {
		return {
			physical: make('physical', 'start', `${prefix}.interval.start_time`),
			civil: make('civil', 'start', `${prefix}.interval.civil_start_time`)
		};
	}
	if (recordKind === 'daily') {
		return { civil: make('civil', 'date', `${prefix}.date`) };
	}
	if (recordKind === 'session' && dataType === 'sleep') {
		return {
			physical: make('physical', 'end', 'sleep.interval.end_time'),
			civil: make('civil', 'end', 'sleep.interval.civil_end_time')
		};
	}
	if (recordKind === 'session' && dataType === 'electrocardiogram') {
		return {
			physical: make('physical', 'start', 'electrocardiogram.interval.start_time', 'lowerBoundOnly')
		};
	}
	if (recordKind === 'session') {
		return {
			civil: make('civil', 'start', `${prefix}.interval.civil_start_time`)
		};
	}
	return {};
}

export const METRIC_DEFINITIONS: readonly MetricDefinition[] = definitions.map(
	([
		dataType,
		payloadField,
		recordKind,
		category,
		scopeSuffix,
		readMode,
		webhook,
		aggregation,
		primaryUnit
	]) => {
		const primaryValueStrategy = PRIMARY_VALUE_STRATEGIES[dataType];

		return {
			dataType,
			payloadField,
			recordKind,
			category,
			scope: `${GOOGLE_HEALTH_SCOPE_BASE}${scopeSuffix}.readonly`,
			readMode,
			webhook,
			aggregation,
			primaryUnit,
			identityStrategy: IDENTITY_STRATEGIES[dataType] ?? { components: [] },
			filterStrategies: getFilterStrategies(dataType, recordKind),
			payloadLifecycleTimestamps: dataType === 'exercise' || dataType === 'sleep',
			...(primaryValueStrategy === undefined ? {} : { primaryValueStrategy })
		};
	}
);

const metricDefinitionsByDataType = new Map(
	METRIC_DEFINITIONS.map((definition) => [definition.dataType, definition] as const)
);

export function getMetricDefinition(dataType: string): MetricDefinition | null {
	return metricDefinitionsByDataType.get(dataType) ?? null;
}
