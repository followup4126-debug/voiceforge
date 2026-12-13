import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { createClient } from '@supabase/supabase-js';
import type { Cookies } from '@sveltejs/kit';

// Use process.env directly — $env/dynamic/* is unreliable on Vercel serverless
const SUPABASE_URL = process.env.PUBLIC_SUPABASE_URL!;
const SUPABASE_ANON_KEY = process.env.PUBLIC_SUPABASE_ANON_KEY!;
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY!;

/**
 * Service-role Supabase client — bypasses RLS.
 * Lazily initialised so module import at build time doesn't crash.
 */
let _admin: ReturnType<typeof createClient> | null = null;

export function getSupabaseAdmin() {
	if (!_admin) {
		_admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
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
	return createServerClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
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
