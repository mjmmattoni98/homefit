import type { PageLoad } from './$types';

export const load: PageLoad = ({ params }) => ({ chatId: params.id });
