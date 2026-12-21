import { Temporal } from '@js-temporal/polyfill';

/**
 * Minimal RFC-4180-style parser for delimited text (CSV/semicolon-CSV).
 * Handles quoted fields, escaped quotes ("") and CRLF line endings.
 */
export function parseDelimited(text: string, delimiter: string): string[][] {
	const rows: string[][] = [];
	let row: string[] = [];
	let field = '';
	let inQuotes = false;
	let i = 0;

	while (i < text.length) {
		const c = text[i];

		if (inQuotes) {
			if (c === '"') {
				if (text[i + 1] === '"') {
					field += '"';
					i += 2;
					continue;
				}
				inQuotes = false;
				i++;
				continue;
			}
			field += c;
			i++;
			continue;
		}

		if (c === '"') {
			inQuotes = true;
			i++;
			continue;
		}
		if (c === delimiter) {
			row.push(field);
			field = '';
			i++;
			continue;
		}
		if (c === '\n' || c === '\r') {
			if (c === '\r' && text[i + 1] === '\n') i++;
			row.push(field);
			field = '';
			// Skip completely empty lines
			if (row.length > 1 || row[0].trim() !== '') rows.push(row);
			row = [];
			i++;
			continue;
		}
		field += c;
		i++;
	}
	if (field !== '' || row.length > 0) {
		row.push(field);
		if (row.length > 1 || row[0].trim() !== '') rows.push(row);
	}
	return rows;
}

/** Parses a number, returning undefined for empty/invalid values. */
export function toNumber(value: string | undefined): number | undefined {
	if (value == null) return undefined;
	const cleaned = value.trim().replace(',', '.');
	if (cleaned === '' || cleaned === '—' || cleaned === '-') return undefined;
	const n = Number(cleaned);
	return Number.isFinite(n) ? n : undefined;
}

/** Parses a percentage like "81%" into 81. */
export function toPercent(value: string | undefined): number | undefined {
	if (value == null) return undefined;
	return toNumber(value.replace('%', ''));
}

const LOCAL_TIMESTAMP_RE = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/;
const HOUR_MS = 3_600_000;
const MAX_DAY_OFFSET_CACHE = 4_096;

// Cached per time zone (null means invalid zone).
const wallTimeFormatters = new Map<string, Intl.DateTimeFormat | null>();
// Cached constant UTC offset (ms) for a (timeZone, YYYY-MM-DD) day; null on DST transition days.
const dayOffsetCache = new Map<string, number | null>();

function wallTimeFormatter(timeZone: string): Intl.DateTimeFormat | null {
	let formatter = wallTimeFormatters.get(timeZone);
	if (formatter === undefined) {
		try {
			formatter = new Intl.DateTimeFormat('en-CA', {
				timeZone,
				year: 'numeric',
				month: '2-digit',
				day: '2-digit',
				hour: '2-digit',
				minute: '2-digit',
				second: '2-digit',
				hourCycle: 'h23'
			});
		} catch {
			formatter = null;
		}
		if (wallTimeFormatters.size < 1_000) wallTimeFormatters.set(timeZone, formatter);
	}
	return formatter;
}

function zoneOffsetMs(epochMs: number, formatter: Intl.DateTimeFormat): number {
	const parts = formatter.formatToParts(epochMs);
	let year = 0;
	let month = 0;
	let day = 0;
	let hour = 0;
	let minute = 0;
	let second = 0;
	for (const part of parts) {
		if (part.type === 'year') year = Number(part.value);
		else if (part.type === 'month') month = Number(part.value);
		else if (part.type === 'day') day = Number(part.value);
		else if (part.type === 'hour') hour = Number(part.value) % 24;
		else if (part.type === 'minute') minute = Number(part.value);
		else if (part.type === 'second') second = Number(part.value);
	}
	return Date.UTC(year, month - 1, day, hour, minute, second) - epochMs;
}

/**
 * Constant UTC offset for every wall time on `(year, month, day)` in `timeZone`, or `null` when
 * the zone transitions during that calendar day (handled by Temporal for exact DST rules).
 */
function constantDayOffsetMs(
	timeZone: string,
	year: number,
	month: number,
	day: number,
	formatter: Intl.DateTimeFormat
): number | null {
	const key = `${timeZone}|${year}-${month}-${day}`;
	const cached = dayOffsetCache.get(key);
	if (cached !== undefined) return cached;
	const dayStartUtc = Date.UTC(year, month - 1, day);
	// Covers local 00:00..23:59:59 across all IANA offsets (UTC-12 to UTC+14) with 1h margin.
	const early = zoneOffsetMs(dayStartUtc - 15 * HOUR_MS, formatter);
	const late = zoneOffsetMs(dayStartUtc + 39 * HOUR_MS, formatter);
	const constant = early === late ? early : null;
	if (dayOffsetCache.size >= MAX_DAY_OFFSET_CACHE) dayOffsetCache.clear();
	dayOffsetCache.set(key, constant);
	return constant;
}

/** Named-zone wall times: choose the earlier overlap instant and shift gaps forward. */
export function toLocalTimestamp(value: string | undefined, timeZone = 'UTC'): number | undefined {
	if (!value) return undefined;
	const trimmed = value.trim();
	const match = LOCAL_TIMESTAMP_RE.exec(trimmed);
	if (match === null) return undefined;

	const year = Number(match[1]);
	const month = Number(match[2]);
	const day = Number(match[3]);
	const hour = Number(match[4]);
	const minute = Number(match[5]);
	const second = match[6] === undefined ? 0 : Number(match[6]);
	if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) {
		return undefined;
	}
	const utc = Date.UTC(year, month - 1, day, hour, minute, second);
	const check = new Date(utc);
	if (
		check.getUTCFullYear() !== year ||
		check.getUTCMonth() !== month - 1 ||
		check.getUTCDate() !== day
	) {
		return undefined;
	}
	if (timeZone === 'UTC') return utc;

	const formatter = wallTimeFormatter(timeZone);
	if (formatter === null) return undefined;
	const offset = constantDayOffsetMs(timeZone, year, month, day, formatter);
	if (offset !== null) return utc - offset;

	try {
		return Temporal.PlainDateTime.from(trimmed.replace(' ', 'T'), {
			overflow: 'reject'
		}).toZonedDateTime(timeZone, { disambiguation: 'compatible' }).epochMilliseconds;
	} catch {
		return undefined;
	}
}
