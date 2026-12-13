import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { createClient } from '@supabase/supabase-js';
import { env as privateEnv } from '$env/dynamic/private';
import { env as publicEnv } from '$env/dynamic/public';
import type { Cookies } from '@sveltejs/kit';

/**
 * Service-role Supabase client for server-side storage uploads and admin operations.
 * Bypasses RLS — only use in trusted server contexts.
 *
 * Lazily initialised so the module can be imported at build time without
 * env vars present (Vercel evaluates server modules during route analysis).
 */
let _supabaseAdmin: ReturnType<typeof createClient> | null = null;

export function getSupabaseAdmin() {
	if (!_supabaseAdmin) {
		_supabaseAdmin = createClient(
			publicEnv.PUBLIC_SUPABASE_URL,
			privateEnv.SUPABASE_SERVICE_ROLE_KEY,
			{ auth: { autoRefreshToken: false, persistSession: false } }
		);
	}
	return _supabaseAdmin;
}

// Keep backward-compatible export — routes that import supabaseAdmin directly
// will get the lazily-initialised instance via a Proxy.
export const supabaseAdmin = new Proxy({} as ReturnType<typeof createClient>, {
	get(_target, prop) {
		return (getSupabaseAdmin() as unknown as Record<string | symbol, unknown>)[prop];
	}
});

/**
 * Creates a per-request Supabase client that reads/writes auth cookies.
 * Use this for user-scoped operations that should respect RLS.
 */
export function createSupabaseServerClient(cookies: Cookies) {
	return createServerClient(
		publicEnv.PUBLIC_SUPABASE_URL,
		publicEnv.PUBLIC_SUPABASE_ANON_KEY,
		{
			cookies: {
				getAll() {
					return cookies.getAll();
				},
				setAll(cookiesToSet: Array<{ name: string; value: string; options: CookieOptions }>) {
					cookiesToSet.forEach(({ name, value, options }) => {
						cookies.set(name, value, { ...options, path: '/' });
					});
				}
			}
		}
	);
}
