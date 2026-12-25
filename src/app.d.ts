import type { User } from 'better-auth';

// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
declare global {
	namespace App {
		interface Locals {
			user?: User;
		}
		interface PageData {
			user: { name: string; email: string } | null;
			signupEnabled: boolean;
			googleHealthEnabled: boolean;
			timeZoneKnown: boolean;
		}
	}
}

export {};
