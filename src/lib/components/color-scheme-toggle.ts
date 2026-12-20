import { mode, systemPrefersMode, userPrefersMode } from 'mode-watcher';
import { toggledColorSchemePreference } from '#lib/color-scheme.js';

/** Switches to the scheme opposite the one on screen; see toggledColorSchemePreference. */
export function toggleColorScheme(): void {
	userPrefersMode.current = toggledColorSchemePreference(mode.current, systemPrefersMode.current);
}
