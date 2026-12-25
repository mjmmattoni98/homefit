import { createHash } from 'node:crypto';
import { canonicalJson } from '../../google-health/normalize';

/** Saved with each insight: digests must hash alike across releases or every insight looks stale. */
export function fingerprint(value: unknown): string {
	return createHash('sha256').update(canonicalJson(value)).digest('hex');
}
