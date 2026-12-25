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

const NO_VALUE = ['', '-', '—'];

/** Whether a field is empty or holds one of the dashes the exports write for "no value". */
export function isBlank(value = ''): boolean {
	return NO_VALUE.includes(value.trim());
}

export function emptyToUndefined(value: string | undefined): string | undefined {
	return value?.trim() || undefined;
}

/** Parses a number, returning undefined for empty/invalid values. */
export function toNumber(value = ''): number | undefined {
	if (isBlank(value)) return undefined;
	// Adding 0 turns -0 into the 0 that the database stores.
	const n = Number(value.trim().replace(',', '.')) + 0;
	return Number.isFinite(n) ? n : undefined;
}

/** Parses a percentage like "81%" into 81. */
export function toPercent(value: string | undefined): number | undefined {
	return toNumber(value?.replace('%', ''));
}

// Temporal would accept a year such as 0026 and read a 60th second as the 59th.
const LOCAL_TIMESTAMP_RE = /^(?!00)\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:[0-5]\d)?$/;

/** Named-zone wall times: choose the earlier overlap instant and shift gaps forward. */
export function toLocalTimestamp(value = '', timeZone = 'UTC'): number | undefined {
	const text = value.trim();
	if (!LOCAL_TIMESTAMP_RE.test(text)) return undefined;
	try {
		return Temporal.PlainDateTime.from(text, { overflow: 'reject' }).toZonedDateTime(timeZone)
			.epochMilliseconds;
	} catch {
		return undefined;
	}
}
