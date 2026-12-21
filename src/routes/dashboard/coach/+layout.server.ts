import { error } from '@sveltejs/kit';
import { isAiEnabled } from '#lib/server/ai/settings.js';
import { aiConfig } from '#lib/server/config.js';
import { db } from '#lib/server/db/index.js';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ locals }) => {
	if (aiConfig === null) error(404, 'AI is not configured');
	if (locals.user === undefined || !(await isAiEnabled(db, locals.user.id))) {
		error(403, 'AI is turned off for this account');
	}
	return {};
};
