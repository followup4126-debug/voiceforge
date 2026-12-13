/**
 * Environment variable documentation for VoiceForge.
 * All env vars are imported directly from $env/static/private or
 * $env/static/public in each server file. This file is kept for
 * documentation purposes only and is not imported anywhere.
 *
 * Required server-side (private):
 *   SUPABASE_SERVICE_ROLE_KEY
 *   GEMINI_API_KEY
 *   HF_FULFULDE_SPACE_URL
 *
 * Optional server-side (private):
 *   GROQ_API_KEY       — fallback translator, app works without it
 *   SONEX_API_KEY      — English/Hausa TTS, app works without it
 *   HF_TOKEN           — only needed for private HF Spaces
 *
 * Required public (browser + server):
 *   PUBLIC_SUPABASE_URL
 *   PUBLIC_SUPABASE_ANON_KEY
 */
