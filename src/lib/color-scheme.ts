export type ColorSchemePreference = 'light' | 'dark' | 'system';
type Scheme = 'light' | 'dark';

/** The content of `<meta name="color-scheme">`: a pinned scheme, or both to follow the system. */
export function colorSchemeContent(
	preference: string | null | undefined
): 'light' | 'dark' | 'light dark' {
	return preference === 'light' || preference === 'dark' ? preference : 'light dark';
}

/** Reads a stored mode-watcher value; anything else means "follow the system". */
export function parseColorSchemePreference(
	value: string | null | undefined
): ColorSchemePreference {
	return value === 'light' || value === 'dark' ? value : 'system';
}

/**
 * The preference after a toggle: the opposite of the scheme on screen. When that opposite is what
 * the system already asks for, the override is cleared instead, so the page follows the system
 * again rather than being pinned to it.
 */
export function toggledColorSchemePreference(
	shown: Scheme | undefined,
	system: Scheme | undefined
): ColorSchemePreference {
	const target: Scheme = shown === 'dark' ? 'light' : 'dark';
	return target === (system ?? 'light') ? 'system' : target;
}
