import { defineEnvVars } from '@sveltejs/kit/env';

/**
 * Define all environment variables used by the application.
 * - public: true  → importable from $app/env/public  (browser + server)
 * - public: false → importable from $app/env/private (server only)
 * See .env.example for required values.
 */
export const variables = defineEnvVars({
	// ── Server-only (private) ───────────────────────────────────────
	/** Supabase service role key — bypasses RLS, server only */
	SUPABASE_SERVICE_ROLE_KEY: {},

	/** Google Gemini 2.5 Flash API key */
	GEMINI_API_KEY: {},

	/** GroqCloud API key (fallback translator) */
	GROQ_API_KEY: { optional: true },

	/** Sonex Labs API key for voice cloning */
	SONEX_API_KEY: { optional: true },

	/** Hugging Face Space URL for Fulfulde TTS */
	HF_FULFULDE_SPACE_URL: {},

	/** HF access token (optional, for private Spaces) */
	HF_TOKEN: { optional: true },

	// ── Public (exposed to browser) ─────────────────────────────────
	/** Supabase project URL */
	PUBLIC_SUPABASE_URL: { public: true },

	/** Supabase anonymous key */
	PUBLIC_SUPABASE_ANON_KEY: { public: true }
});
