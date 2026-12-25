import { createHash } from 'node:crypto';
import { isCivilDate, utcDate } from './civil-date';
import type { MetricDefinition } from './registry';
import { isPlainObject, type NormalizedHealthPoint, type PlainObject } from './types';

const MAX_PAYLOAD_BYTES = 750 * 1024;
const MAX_JSON_DEPTH = 128;
const MAX_METADATA_LENGTH = 512;
const ALL_SOURCES_FAMILY = 'users/me/dataSourceFamilies/all-sources';
const textEncoder = new TextEncoder();

type RecordIdentity =
	| { kind: 'named'; name: string }
	| { kind: 'sample'; time: string; subtype: string; sourceFamily?: string }
	| { kind: 'interval'; start: string; end: string; subtype: string; sourceFamily?: string }
	| {
			kind: 'daily';
			date: string;
			windowStart?: string;
			windowEnd?: string;
			subtype: string;
			sourceFamily?: string;
	  }
	| { kind: 'session'; start: string; end: string; subtype: string; sourceFamily?: string }
	| { kind: 'reference'; nameOrCanonicalId: string; sourceFamily?: string };

interface CivilDateTime {
	readonly iso: string;
	readonly localDate: string;
	readonly epochMs: number;
	readonly subMillisecondNanos: number;
}

interface Instant {
	readonly identity: string;
	readonly epochMs: number;
	readonly subMillisecondNanos: number;
	readonly localDate: string;
}

interface PhysicalTimestamp {
	readonly identity: string;
	readonly sortKey: string;
	readonly epochMs: number;
	readonly subMillisecondNanos: number;
}

interface NormalizedTime {
	readonly identity: RecordIdentity;
	readonly recordTimestamp: number;
	readonly localDate: string;
	readonly startTime?: number;
	readonly endTime?: number;
}

interface OrderedTime {
	readonly epochMs: number;
	readonly subMillisecondNanos: number;
}

function invalidJson(message: string): Error {
	return new Error(
		`Google Health payload must contain only plain JSON-compatible values: ${message}`
	);
}

function sortKeys(value: unknown, depth: number): unknown {
	if (depth > MAX_JSON_DEPTH) throw invalidJson(`nesting exceeds ${MAX_JSON_DEPTH} levels`);
	// JSON.parse reads 1e999 as Infinity, which JSON.stringify would turn into null.
	if (typeof value === 'number' && !Number.isFinite(value)) {
		throw invalidJson('numbers must be finite');
	}
	if (Array.isArray(value)) return value.map((item) => sortKeys(item, depth + 1));
	if (!isPlainObject(value)) return value;
	// Without a prototype, a key named __proto__ is an ordinary property.
	const result = Object.create(null) as PlainObject;
	for (const key of Object.keys(value).sort()) result[key] = sortKeys(value[key], depth + 1);
	return result;
}

/** Serializes parsed JSON with sorted keys. Stored digests and record keys depend on this text. */
export function canonicalJson(value: unknown): string {
	return JSON.stringify(sortKeys(value, 0));
}

export function sha256Base64Url(value: string): string {
	return createHash('sha256').update(value, 'utf8').digest('base64url');
}

function safeString(value: unknown): string | undefined {
	if (typeof value !== 'string') return undefined;
	const trimmed = value.trim();
	return trimmed.length > 0 && trimmed.length <= MAX_METADATA_LENGTH ? trimmed : undefined;
}

/**
 * The record's Google resource name. Some data types (e.g. respiratory-rate sleep summaries) come
 * back named ".../dataPoints/" with an empty ID; such a name cannot tell records apart.
 */
function resourceName(raw: PlainObject): string | undefined {
	for (const value of [raw.name, raw.dataPointName]) {
		const name = safeString(value);
		if (name !== undefined && !name.endsWith('/')) return name;
	}
	return undefined;
}

function pad(value: number, length = 2): string {
	return String(value).padStart(length, '0');
}

function fractionText(nanos: number): string {
	return nanos === 0 ? '' : `.${pad(nanos, 9).replace(/0+$/, '')}`;
}

/** A civil time, or undefined when a part is out of range. Its `iso` is part of record keys. */
function civilFromParts(
	year: number,
	month: number,
	day: number,
	hours: number,
	minutes: number,
	seconds: number,
	nanos: number
): CivilDateTime | undefined {
	const within = (value: number, maximum: number) =>
		Number.isInteger(value) && value >= 0 && value <= maximum;
	if (
		!isCivilDate(year, month, day) ||
		!within(hours, 23) ||
		!within(minutes, 59) ||
		!within(seconds, 59) ||
		!within(nanos, 999_999_999)
	) {
		return undefined;
	}
	const localDate = `${pad(year, 4)}-${pad(month)}-${pad(day)}`;
	const wholeSeconds = `${localDate}T${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
	return {
		iso: `${wholeSeconds}${fractionText(nanos)}`,
		localDate,
		epochMs: Date.parse(`${wholeSeconds}Z`) + Math.floor(nanos / 1_000_000),
		subMillisecondNanos: nanos % 1_000_000
	};
}

function parseTimestamp(value: unknown): PhysicalTimestamp | undefined {
	if (typeof value !== 'string') return undefined;
	const match =
		/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?(Z|[+-]\d{2}:\d{2})$/.exec(
			value
		);
	if (match === null) return undefined;

	const [year, month, day, hours, minutes, seconds] = match.slice(1, 7).map(Number);
	const zone = match[8];
	const local = civilFromParts(year, month, day, hours, minutes, seconds, 0);
	if (local === undefined) return undefined;

	let offsetSeconds = 0;
	if (zone !== 'Z') {
		const offsetHours = Number(zone.slice(1, 3));
		const offsetMinutes = Number(zone.slice(4, 6));
		if (offsetHours > 23 || offsetMinutes > 59) return undefined;
		const direction = zone[0] === '+' ? 1 : -1;
		offsetSeconds = direction * (offsetHours * 60 + offsetMinutes) * 60;
	}

	const nanos = Number((match[7] ?? '').padEnd(9, '0'));
	const wholeSecondEpoch = local.epochMs - offsetSeconds * 1000;
	const utc = new Date(wholeSecondEpoch);
	if (utc.getUTCFullYear() < 1 || utc.getUTCFullYear() > 9999) return undefined;
	const utcSecond = utc.toISOString().slice(0, 19);
	return {
		identity: `${utcSecond}${fractionText(nanos)}Z`,
		sortKey: `${utcSecond}.${pad(nanos, 9)}Z`,
		epochMs: wholeSecondEpoch + Math.floor(nanos / 1_000_000),
		subMillisecondNanos: nanos % 1_000_000
	};
}

function parseCivilString(value: string): CivilDateTime | undefined {
	const match = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?)?$/.exec(
		value
	);
	if (match === null) return undefined;

	const [year, month, day, hours, minutes, seconds] = match
		.slice(1, 7)
		.map((part) => Number(part ?? 0));
	const nanos = Number((match[7] ?? '').padEnd(9, '0'));
	return civilFromParts(year, month, day, hours, minutes, seconds, nanos);
}

/** Whether the text is a date or date-time without a zone, as civil filters expect. */
export function isCivilTime(value: string): boolean {
	return parseCivilString(value) !== undefined;
}

function parseCivilDateTime(value: unknown): CivilDateTime | undefined {
	if (typeof value === 'string') return parseCivilString(value);
	if (!isPlainObject(value)) return undefined;

	const date = value.date;
	if (typeof date === 'string') {
		const parsedDate = parseCivilString(date);
		if (parsedDate === undefined) return undefined;
		if (value.time === undefined) return parsedDate;
	}
	if (!isPlainObject(date)) return undefined;

	const { year, month, day } = date;
	const { time } = value;
	if (
		typeof year !== 'number' ||
		typeof month !== 'number' ||
		typeof day !== 'number' ||
		(time !== undefined && !isPlainObject(time))
	) {
		return undefined;
	}
	const part = (name: string) => (typeof time?.[name] === 'number' ? time[name] : 0);
	return civilFromParts(
		year,
		month,
		day,
		part('hours'),
		part('minutes'),
		part('seconds'),
		part('nanos')
	);
}

function parseDateOnly(value: unknown): CivilDateTime | undefined {
	if (typeof value === 'string') {
		return /^\d{4}-\d{2}-\d{2}$/.test(value) ? parseCivilString(value) : undefined;
	}
	if (!isPlainObject(value)) return undefined;
	return parseCivilDateTime({ date: value });
}

function parseUtcOffset(value: unknown): number | undefined {
	if (typeof value !== 'string') return undefined;
	const match = /^(-?\d+(?:\.\d+)?)s$/.exec(value);
	if (match === null) return undefined;
	const seconds = Number(match[1]);
	return Number.isFinite(seconds) && Math.abs(seconds) <= 86_400 ? seconds : undefined;
}

function normalizeInstant(
	physicalValue: unknown,
	civilValue: unknown,
	offsetValue: unknown
): Instant | undefined {
	const physicalTimestamp = parseTimestamp(physicalValue);
	const civil = parseCivilDateTime(civilValue);
	if (physicalTimestamp !== undefined) {
		return {
			identity: physicalTimestamp.identity,
			epochMs: physicalTimestamp.epochMs,
			subMillisecondNanos: physicalTimestamp.subMillisecondNanos,
			localDate:
				civil?.localDate ??
				utcDate(physicalTimestamp.epochMs + (parseUtcOffset(offsetValue) ?? 0) * 1000)
		};
	}
	if (civil !== undefined) {
		return {
			identity: `civil:${civil.iso}`,
			epochMs: civil.epochMs,
			subMillisecondNanos: civil.subMillisecondNanos,
			localDate: civil.localDate
		};
	}
	return undefined;
}

function valueAtPath(value: unknown, path: readonly string[]): unknown {
	let current = value;
	for (const field of path) {
		if (!isPlainObject(current)) return undefined;
		current = current[field];
	}
	return current;
}

function semanticSubtype(definition: MetricDefinition, payload: PlainObject): string {
	const values = definition.identityStrategy.components.flatMap((component) => {
		const paths = component.kind === 'value' ? [component.path] : component.paths;
		for (const path of paths) {
			const value = valueAtPath(payload, path);
			if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
				return [{ path: path.join('.'), value }];
			}
		}
		return [];
	});
	return values.length === 0 ? '' : canonicalJson(values);
}

function precedes(left: OrderedTime, right: OrderedTime): boolean {
	return (
		left.epochMs < right.epochMs ||
		(left.epochMs === right.epochMs && left.subMillisecondNanos < right.subMillisecondNanos)
	);
}

function withSourceFamily(
	identity: Exclude<RecordIdentity, { kind: 'named' }>,
	sourceFamily: string | undefined
): Exclude<RecordIdentity, { kind: 'named' }> {
	return {
		...identity,
		...(sourceFamily === undefined ? {} : { sourceFamily })
	};
}

function normalizeRecordTime(
	definition: MetricDefinition,
	payload: PlainObject,
	raw: PlainObject,
	sourceFamily: string | undefined
): NormalizedTime {
	const subtype = semanticSubtype(definition, payload);
	if (definition.recordKind === 'sample') {
		const sampleTime = isPlainObject(payload.sampleTime) ? payload.sampleTime : undefined;
		const instant =
			sampleTime === undefined
				? undefined
				: normalizeInstant(sampleTime.physicalTime, sampleTime.civilTime, sampleTime.utcOffset);
		if (instant === undefined) throw new Error('Google Health sample has no usable time');
		return {
			identity: withSourceFamily({ kind: 'sample', time: instant.identity, subtype }, sourceFamily),
			recordTimestamp: instant.epochMs,
			localDate: instant.localDate
		};
	}

	if (definition.recordKind === 'interval' || definition.recordKind === 'session') {
		const interval = isPlainObject(payload.interval)
			? payload.interval
			: isPlainObject(payload.sessionTime)
				? payload.sessionTime
				: undefined;
		const start =
			interval === undefined
				? undefined
				: normalizeInstant(interval.startTime, interval.civilStartTime, interval.startUtcOffset);
		const end =
			interval === undefined
				? undefined
				: normalizeInstant(interval.endTime, interval.civilEndTime, interval.endUtcOffset);
		if (start === undefined || end === undefined) {
			throw new Error(`Google Health ${definition.recordKind} has no usable time interval`);
		}
		if (precedes(end, start)) {
			throw new Error(`Google Health ${definition.recordKind} end precedes start`);
		}
		const kind = definition.recordKind;
		return {
			identity: withSourceFamily(
				{ kind, start: start.identity, end: end.identity, subtype },
				sourceFamily
			),
			recordTimestamp: start.epochMs,
			localDate: start.localDate,
			startTime: start.epochMs,
			endTime: end.epochMs
		};
	}

	if (definition.recordKind === 'daily') {
		const isRollup = definition.readMode === 'dailyRollUp';
		const civilStart =
			parseCivilDateTime(payload.civilStartTime) ?? parseCivilDateTime(raw.civilStartTime);
		const date =
			(isRollup ? civilStart : undefined) ??
			parseDateOnly(payload.date) ??
			parseDateOnly(raw.date) ??
			civilStart;
		if (date === undefined) throw new Error('Google Health daily record has no usable date');
		const end = parseCivilDateTime(payload.civilEndTime) ?? parseCivilDateTime(raw.civilEndTime);
		if (isRollup && end === undefined) {
			throw new Error('Google Health daily rollup has no usable civil end time');
		}
		if (isRollup && end !== undefined && precedes(end, date)) {
			throw new Error('Google Health daily rollup end precedes start');
		}
		return {
			identity: withSourceFamily(
				{
					kind: 'daily',
					date: date.localDate,
					...(isRollup ? { windowStart: date.iso } : {}),
					...(isRollup && end !== undefined ? { windowEnd: end.iso } : {}),
					subtype
				},
				sourceFamily
			),
			recordTimestamp: date.epochMs,
			localDate: date.localDate,
			...(end === undefined ? {} : { startTime: date.epochMs, endTime: end.epochMs })
		};
	}

	const referenceName = resourceName(raw);
	if (referenceName === undefined) {
		throw new Error('Google Health reference record requires a resource name');
	}
	return {
		identity: withSourceFamily(
			{
				kind: 'reference',
				nameOrCanonicalId: referenceName
			},
			sourceFamily
		),
		recordTimestamp: 0,
		localDate: '1970-01-01'
	};
}

function parseNumeric(value: unknown): number | undefined {
	if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
	if (typeof value !== 'string' || !/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?$/.test(value)) {
		return undefined;
	}
	const numeric = Number(value);
	return Number.isFinite(numeric) ? numeric : undefined;
}

function parseDurationSeconds(value: unknown): number | undefined {
	if (typeof value !== 'string') return undefined;
	const match = /^(\d+)(?:\.(\d{1,9}))?s$/.exec(value);
	if (match === null) return undefined;
	const seconds = Number(match[1]);
	const nanos = Number((match[2] ?? '').padEnd(9, '0'));
	const duration = seconds + nanos / 1_000_000_000;
	return Number.isSafeInteger(seconds) && Number.isFinite(duration) ? duration : undefined;
}

function derivePrimaryValue(
	definition: MetricDefinition,
	payload: PlainObject,
	normalizedTime: NormalizedTime
): number | undefined {
	const strategy = definition.primaryValueStrategy;
	if (strategy === undefined) return undefined;
	if (strategy.kind === 'direct') {
		const sourceValue = parseNumeric(valueAtPath(payload, strategy.path));
		if (sourceValue === undefined) return undefined;
		const primaryValue = sourceValue * strategy.multiplier;
		return Number.isFinite(primaryValue) ? primaryValue : undefined;
	}
	if (strategy.kind === 'sum') {
		const values = valueAtPath(payload, strategy.arrayPath);
		if (!Array.isArray(values)) return undefined;
		let found = false;
		let sum = 0;
		for (const item of values) {
			const numeric = parseNumeric(valueAtPath(item, strategy.valuePath));
			if (numeric === undefined) return undefined;
			found = true;
			sum += numeric;
		}
		const primaryValue = sum * strategy.multiplier;
		return found && Number.isFinite(primaryValue) ? primaryValue : undefined;
	}

	const durationSeconds = parseDurationSeconds(valueAtPath(payload, strategy.path));
	if (durationSeconds !== undefined) {
		const primaryValue = durationSeconds * strategy.secondsMultiplier;
		return Number.isFinite(primaryValue) ? primaryValue : undefined;
	}
	if (
		strategy.intervalFallback &&
		normalizedTime.startTime !== undefined &&
		normalizedTime.endTime !== undefined
	) {
		return (
			((normalizedTime.endTime - normalizedTime.startTime) / 1000) * strategy.secondsMultiplier
		);
	}
	return undefined;
}

function sourceMetadata(
	definition: MetricDefinition,
	raw: PlainObject
): Pick<
	NormalizedHealthPoint,
	'sourcePlatform' | 'sourceApplication' | 'sourceDevice' | 'recordingMethod'
> {
	if (definition.readMode !== 'list') return {};
	const dataSource = isPlainObject(raw.dataSource) ? raw.dataSource : undefined;
	if (dataSource === undefined) return {};
	const application = isPlainObject(dataSource.application) ? dataSource.application : undefined;
	const device = isPlainObject(dataSource.device) ? dataSource.device : undefined;
	const sourcePlatform = safeString(dataSource.platform);
	const recordingMethod = safeString(dataSource.recordingMethod);
	const sourceApplication =
		safeString(application?.packageName) ??
		safeString(application?.webClientId) ??
		safeString(application?.googleWebClientId);
	const sourceDevice =
		safeString(device?.displayName) ??
		safeString(device?.manufacturer) ??
		safeString(device?.formFactor);

	return {
		...(sourcePlatform === undefined ? {} : { sourcePlatform }),
		...(sourceApplication === undefined ? {} : { sourceApplication }),
		...(sourceDevice === undefined ? {} : { sourceDevice }),
		...(recordingMethod === undefined ? {} : { recordingMethod })
	};
}

export function canonicalPhysicalCoverageKey(value: string): string | undefined {
	return parseTimestamp(value)?.sortKey;
}

function coverageMetadata(
	definition: MetricDefinition,
	payload: PlainObject,
	raw: PlainObject
): Pick<NormalizedHealthPoint, 'physicalCoverageKey' | 'civilCoverageTime'> {
	const strategies = definition.filterStrategies;
	if (strategies.physical === undefined && strategies.civil === undefined) return {};
	if (definition.recordKind === 'daily') {
		const civil =
			parseDateOnly(payload.date) ??
			parseDateOnly(raw.date) ??
			parseCivilDateTime(payload.civilStartTime) ??
			parseCivilDateTime(raw.civilStartTime);
		return civil === undefined ? {} : { civilCoverageTime: civil.iso };
	}

	const time =
		definition.recordKind === 'sample'
			? isPlainObject(payload.sampleTime)
				? payload.sampleTime
				: undefined
			: isPlainObject(payload.interval)
				? payload.interval
				: isPlainObject(payload.sessionTime)
					? payload.sessionTime
					: undefined;
	if (time === undefined) return {};
	const selector = strategies.physical?.selector ?? strategies.civil?.selector;
	const physicalValue =
		selector === 'end' ? time.endTime : selector === 'sample' ? time.physicalTime : time.startTime;
	const civilValue =
		selector === 'end'
			? time.civilEndTime
			: selector === 'sample'
				? time.civilTime
				: time.civilStartTime;
	const physical = strategies.physical === undefined ? undefined : parseTimestamp(physicalValue);
	const civil = strategies.civil === undefined ? undefined : parseCivilDateTime(civilValue);
	return {
		...(physical === undefined ? {} : { physicalCoverageKey: physical.sortKey }),
		...(civil === undefined ? {} : { civilCoverageTime: civil.iso })
	};
}

export function normalizeGooglePoint(
	definition: MetricDefinition,
	raw: unknown
): NormalizedHealthPoint {
	if (!isPlainObject(raw)) throw new Error('Google Health data point must be a plain object');
	const payload = raw[definition.payloadField];
	if (!isPlainObject(payload)) {
		throw new Error(`Google Health data point is missing plain-object ${definition.payloadField}`);
	}

	const sourceFamily = definition.readMode === 'list' ? undefined : ALL_SOURCES_FAMILY;

	const payloadJson = canonicalJson(raw);
	if (textEncoder.encode(payloadJson).byteLength > MAX_PAYLOAD_BYTES) {
		throw new Error('Google Health payload exceeds the 750 KiB storage limit');
	}
	const payloadDigest = sha256Base64Url(payloadJson);
	const googleDataPointName = resourceName(raw);
	const normalizedTime = normalizeRecordTime(definition, payload, raw, sourceFamily);
	const stablePayloadIdentity =
		definition.identityStrategy.stableReferencePath === undefined
			? undefined
			: safeString(valueAtPath(payload, definition.identityStrategy.stableReferencePath));
	const identity: RecordIdentity =
		googleDataPointName !== undefined
			? { kind: 'named', name: googleDataPointName }
			: stablePayloadIdentity !== undefined
				? withSourceFamily(
						{ kind: 'reference', nameOrCanonicalId: stablePayloadIdentity },
						sourceFamily
					)
				: normalizedTime.identity;
	const primaryValue = derivePrimaryValue(definition, payload, normalizedTime);
	const googleCreateTime = definition.payloadLifecycleTimestamps
		? parseTimestamp(payload.createTime)
		: undefined;
	const googleUpdateTime = definition.payloadLifecycleTimestamps
		? parseTimestamp(payload.updateTime)
		: undefined;

	return {
		recordKey: sha256Base64Url(`${definition.dataType}\n${canonicalJson(identity)}`),
		...(googleDataPointName === undefined ? {} : { googleDataPointName }),
		dataType: definition.dataType,
		category: definition.category,
		recordTimestamp: normalizedTime.recordTimestamp,
		...(normalizedTime.startTime === undefined ? {} : { startTime: normalizedTime.startTime }),
		...(normalizedTime.endTime === undefined ? {} : { endTime: normalizedTime.endTime }),
		localDate: normalizedTime.localDate,
		...coverageMetadata(definition, payload, raw),
		...(primaryValue === undefined ? {} : { primaryValue }),
		primaryUnit: definition.primaryUnit,
		...sourceMetadata(definition, raw),
		...(sourceFamily === undefined ? {} : { sourceFamily }),
		...(googleCreateTime === undefined ? {} : { googleCreateTime: googleCreateTime.epochMs }),
		...(googleUpdateTime === undefined ? {} : { googleUpdateTime: googleUpdateTime.epochMs }),
		payloadDigest,
		payloadJson
	};
}
