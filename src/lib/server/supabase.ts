import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { createClient } from '@supabase/supabase-js';
import type { Cookies } from '@sveltejs/kit';

// Read env at call time, not module load time — Vercel serverless requires this
const url = () => process.env.PUBLIC_SUPABASE_URL!;
const anonKey = () => process.env.PUBLIC_SUPABASE_ANON_KEY!;
const serviceKey = () => process.env.SUPABASE_SERVICE_ROLE_KEY!;

/**
 * Service-role Supabase client — bypasses RLS.
 * Lazily initialised so module import at build time doesn't crash.
 */
let _admin: ReturnType<typeof createClient> | null = null;

export function getSupabaseAdmin() {
	if (!_admin) {
		_admin = createClient(url(), serviceKey(), {
			auth: { autoRefreshToken: false, persistSession: false }
		});
	}
	return _admin;
}

export const supabaseAdmin = new Proxy({} as ReturnType<typeof createClient>, {
	get(_t, prop) {
		return (getSupabaseAdmin() as unknown as Record<string | symbol, unknown>)[prop];
	}
});

/**
 * Per-request Supabase client that reads/writes auth cookies.
 */
export function createSupabaseServerClient(cookies: Cookies) {
	return createServerClient(url(), anonKey(), {
		cookies: {
			getAll() { return cookies.getAll(); },
			setAll(cookiesToSet: Array<{ name: string; value: string; options: CookieOptions }>) {
				cookiesToSet.forEach(({ name, value, options }) => {
					cookies.set(name, value, { ...options, path: '/' });
				});
			}
		}
	});
}
