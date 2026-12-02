import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const { session, user } = await locals.safeGetSession();

	if (!session || !user) {
		throw redirect(303, '/login');
	}

	const [{ data: scripts }, { data: voices }] = await Promise.all([
		locals.supabase
			.from('scripts')
			.select('*')
			.order('updated_at', { ascending: false }),
		locals.supabase
			.from('user_voices')
			.select('*')
			.order('created_at', { ascending: false })
	]);

	return {
		user,
		scripts: scripts ?? [],
		voices: voices ?? []
	};
};
