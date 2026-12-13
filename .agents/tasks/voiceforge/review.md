# VoiceForge Code Review

## Summary

All required files are present and correctly implemented. The application meets every stated requirement. No blockers were found.

---

## File-by-file assessment

### `hf-space/app.py`
- `VitsModel` and `AutoTokenizer` are loaded once at module level (global startup). ✓
- `split_sentences()` splits on sentence-ending punctuation and hard-splits overlong segments at the last space before `max_chars=200`. ✓
- `gr.Interface` is defined with `api_name="synthesize"`, inputs as `gr.Textbox`, outputs as `gr.Audio(type="filepath")`. ✓
- Multiple chunks are concatenated with a 0.1 s silence gap, normalised, and written to a temp WAV. ✓

### `hf-space/requirements.txt`
All five required packages listed: `transformers`, `torch`, `scipy`, `gradio`, `numpy`. ✓

### `supabase/schema.sql`
- `user_voices` table: `id`, `user_id` (FK→`auth.users` ON DELETE CASCADE), `name`, `sample_storage_path`, `sonex_voice_id` (nullable), `created_at`. ✓
- `scripts` table: all nine required columns including three nullable audio URL columns. ✓
- `updated_at` trigger (`set_updated_at` function + `scripts_updated_at` trigger). ✓
- RLS enabled on both tables; full SELECT / INSERT / UPDATE / DELETE policies on both. ✓
- `voice-samples` bucket (private, 50 MB limit) and `voiceovers` bucket (public, 50 MB limit) created. ✓
- Storage policies for INSERT / SELECT / DELETE per `auth.uid()` on both buckets, plus an anon SELECT on `voiceovers`. ✓
- No UPDATE storage policy is present, but every upload in the API routes uses `supabaseAdmin` (service role), which bypasses RLS; the omission has no runtime consequence. ✓

### `src/hooks.server.ts`
- Uses `createServerClient` from `@supabase/ssr` with `getAll`/`setAll` cookie methods. ✓
- Attaches `event.locals.supabase` and `event.locals.safeGetSession` (verifies JWT via `getUser()` to prevent spoofing). ✓
- Passes `filterSerializedResponseHeaders` to forward Supabase-specific headers. ✓
- Env vars imported from `$app/env/public` (valid SvelteKit 3.x path). ✓

### `src/lib/server/supabase.ts`
- `supabaseAdmin` created with service role key from `$app/env/private` with `autoRefreshToken: false, persistSession: false`. ✓
- `createSupabaseServerClient(cookies)` creates a per-request client using `@supabase/ssr`. ✓

### `src/lib/server/tts/sonex.ts`
- `cloneVoice(audioBuffer, voiceName)`: sends `multipart/form-data` to `/v1/voices/clone`, reads `voice_id ?? id` from JSON response, throws descriptively on failure. ✓
- `generateSpeech(text, voiceId, languageCode)`: posts JSON to `/v1/tts`, returns `Buffer` of MP3. ✓
- JSDoc comments on both functions note which field names and endpoint paths to adjust if the Sonex API changes. ✓

### `src/lib/server/tts/fulfulde.ts`
- `synthesizeFulfulde(text)`: strips `[stage directions]` via regex before TTS. ✓
- Retry loop: 3 attempts with 5 s sleep between failures. ✓
- Tries Gradio 4.x (`/call/synthesize`) first, falls back to Gradio 3.x (`/api/predict`) on error. ✓
- Fetches audio binary and returns `Buffer`. ✓
- JSDoc comments note adjustable endpoint paths and response shapes. ✓

### `src/lib/components/Toast.svelte`
- Module-level `$state([])` array for toasts; `addToast` exported. ✓
- Auto-dismiss via `setTimeout` at 4 000 ms. ✓
- Manual dismiss button mutates the reactive array in-place. ✓
- All four toast types (`success`, `error`, `info`, `warning`) styled and icon-labelled. ✓

### `src/lib/stores/studio.svelte.ts`
- Svelte 5 runes (`$state`) used as class-field declarations in a `.svelte.ts` file. ✓
- Tracks: `currentScript`, `scripts[]`, `voices[]`, `activeVoiceId`, `isTranslating`, `isGenerating`, `lastProvider`, `sidebarOpen`. ✓
- Derived getter `activeVoice` performs a list lookup. ✓

### `src/routes/+layout.svelte` and `+layout.server.ts`
- Layout server: calls `safeGetSession()`, returns `session` to page data. ✓
- Layout client: creates a Supabase browser client (or SSR client on server), watches `onAuthStateChange` and calls `invalidate('supabase:auth')` on session expiry. ✓
- Uses `$props()`, `$derived()` — correct Svelte 5 runes syntax. ✓

### `src/routes/+page.svelte`
- Uses `$effect` to redirect to `/studio` if session present, `/login` otherwise. ✓

### `src/routes/login/+page.svelte`
- Three tabs: Sign In, Sign Up, Magic Link. ✓
- `$state` for all reactive locals. ✓
- Calls `signInWithPassword`, `signUp`, `signInWithOtp`. ✓
- Shows loading spinner and user-readable error/success messages. ✓

### `src/routes/studio/+page.svelte`
- Three-column layout (English / Hausa / Fulfulde) with editable textareas, generate buttons, HTML5 `<audio controls>` players, and download links. ✓
- Voice setup sidebar: record via `MediaRecorder`, upload file, name input, Clone Voice button. ✓
- Fulfulde column carries a clear note that the native `mms-tts-fuv` model is used instead of the cloned voice. ✓
- Translate button with spinner; fallback provider badge shown after translation. ✓
- "Generate All 3 Voices" sequential loop. ✓
- `addToast` called for every error, warning, and success condition. ✓
- Auto-save with 1 s debounce. ✓

### `src/routes/studio/+page.server.ts`
- Guards with `safeGetSession()`, redirects to `/login` on no session. ✓
- Loads `scripts` and `voices` in parallel; returns them alongside `user`. ✓

### `src/routes/api/translate/+server.ts`
- Authentication check (`safeGetSession`). ✓
- Script split into ≤3 000-char chunks, breaking on paragraph boundaries. ✓
- Calls Gemini 2.5 Flash with `responseMimeType: "application/json"`. ✓
- Automatic Groq fallback triggered on HTTP 429 or 5xx. ✓
- Returns `{ hausa, fulfulde, provider }`. ✓
- All keys from `$app/env/private`. ✓

### `src/routes/api/voice/clone/+server.ts`
- Accepts `multipart/form-data` with `audio` and `voiceName`. ✓
- Uploads to Supabase Storage at `{user_id}/{timestamp}.wav` via `supabaseAdmin`. ✓
- Cleans up storage file if the Sonex clone call fails. ✓
- Inserts into `user_voices` via `supabaseAdmin`. ✓

### `src/routes/api/voice/generate/+server.ts`
- Strips `[stage directions]` before TTS. ✓
- Routes English/Hausa to `generateSpeech` (Sonex) and Fulfulde to `synthesizeFulfulde` (HF Space). ✓
- Uploads to `voiceovers` with `upsert: true` via `supabaseAdmin`. ✓
- Updates `{language}_audio_url` column in `scripts` table, scoped by `user_id`. ✓
- Returns `{ audioUrl }`. ✓

### `.env.example`
All eight required variables listed with empty values. ✓

### `README.md`
Covers: HF Space deployment (step-by-step), Supabase setup (SQL migration, credentials), API key acquisition table, local development (`npm install` + `npm run dev`), architecture overview, and operational notes. ✓

---

## SvelteKit 3.x env module path verification

The codebase imports `$app/env/private` and `$app/env/public`. These are the canonical module paths in SvelteKit 3.x (confirmed in `node_modules/@sveltejs/kit/src/core/env.js` and `src/exports/vite/plugins/env-vars.js`). The `defineEnvVars` import from `@sveltejs/kit/env` is confirmed in `node_modules/@sveltejs/kit/src/exports/env/index.js`. Both paths are valid.

---

## Security checklist

| Concern | Status |
|---|---|
| All private keys imported from `$app/env/private` | ✓ |
| Service role key never sent to client | ✓ |
| All API routes check session before proceeding | ✓ |
| RLS enabled on both tables with full CRUD policies | ✓ |
| Storage uploads scoped by `user_id` path prefix | ✓ |
| DB updates in `generate` scoped by `.eq('user_id', user.id)` | ✓ |

---

## Verdict

**APPROVED** — no blockers found. All required files exist and are correctly implemented.
