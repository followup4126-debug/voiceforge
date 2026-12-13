import { createServerClient, type CookieOptions } from '@supabase/ssr';
import type { RequestEvent } from '@sveltejs/kit';

// Read at request time, not module load time
const supabaseUrl = () => process.env.PUBLIC_SUPABASE_URL!;
const supabaseAnonKey = () => process.env.PUBLIC_SUPABASE_ANON_KEY!;

export async function handle({ event, resolve }: {
	event: RequestEvent;
	resolve: (event: RequestEvent, opts?: {
		filterSerializedResponseHeaders?: (name: string) => boolean;
		transformPageChunk?: (input: { html: string; done: boolean }) => string | undefined
	}) => Promise<Response>;
}) {
	event.locals.supabase = createServerClient(supabaseUrl(), supabaseAnonKey(), {
		cookies: {
			getAll() {
				return event.cookies.getAll();
			},
			setAll(cookiesToSet: Array<{ name: string; value: string; options: CookieOptions }>) {
				cookiesToSet.forEach(({ name, value, options }) => {
					event.cookies.set(name, value, { ...options, path: '/' });
				});
			}
		}
	});

	event.locals.safeGetSession = async () => {
		const { data: { session } } = await event.locals.supabase.auth.getSession();
		if (!session) return { session: null, user: null };

		const { data: { user }, error } = await event.locals.supabase.auth.getUser();
		if (error) return { session: null, user: null };

		return { session, user };
	};

	return resolve(event, {
		filterSerializedResponseHeaders(name: string) {
			return name === 'content-range' || name === 'x-supabase-api-version';
		}
	});
}
