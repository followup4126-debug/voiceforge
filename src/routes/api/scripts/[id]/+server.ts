import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const PATCH: RequestHandler = async ({ params, request, locals }) => {
	const { session, user } = await locals.safeGetSession();
	if (!session || !user) throw error(401, 'Unauthorized');

	const body = await request.json();
	// Allow updating title and text fields only
	const allowed = ['title', 'english_text', 'hausa_text', 'fulfulde_text'];
	const updates: Record<string, string> = {};
	for (const key of allowed) {
		if (key in body) updates[key] = body[key];
	}

	if (Object.keys(updates).length === 0) {
		throw error(400, 'No valid fields to update');
	}

	const { data, error: dbError } = await locals.supabase
		.from('scripts')
		.update(updates)
		.eq('id', params.id)
		.eq('user_id', user.id)
		.select()
		.single();

	if (dbError) throw error(500, dbError.message);
	return json(data);
};

export const DELETE: RequestHandler = async ({ params, locals }) => {
	const { session, user } = await locals.safeGetSession();
	if (!session || !user) throw error(401, 'Unauthorized');

	const { error: dbError } = await locals.supabase
		.from('scripts')
		.delete()
		.eq('id', params.id)
		.eq('user_id', user.id);

	if (dbError) throw error(500, dbError.message);
	return new Response(null, { status: 204 });
};
