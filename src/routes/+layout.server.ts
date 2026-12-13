import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ locals: { safeGetSession } }) => {
	const { session } = await safeGetSession();
	return {
		session,
		// Pass public Supabase config to the client so the browser doesn't need
		// to import env vars (which are unreliable in Vercel serverless bundles)
		supabaseUrl: process.env.PUBLIC_SUPABASE_URL!,
		supabaseAnonKey: process.env.PUBLIC_SUPABASE_ANON_KEY!
	};
};
