import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals }) => {
	const { session } = await locals.safeGetSession();
	if (!session) throw error(401, 'Unauthorized');

	const { data, error: dbError } = await locals.supabase
		.from('scripts')
		.select('*')
		.order('updated_at', { ascending: false });

	if (dbError) throw error(500, dbError.message);
	return json(data ?? []);
};

export const POST: RequestHandler = async ({ locals }) => {
	const { session, user } = await locals.safeGetSession();
	if (!session || !user) throw error(401, 'Unauthorized');

	const { data, error: dbError } = await locals.supabase
		.from('scripts')
		.insert({ user_id: user.id })
		.select()
		.single();

	if (dbError) throw error(500, dbError.message);
	return json(data, { status: 201 });
};
