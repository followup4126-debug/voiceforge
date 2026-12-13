# VoiceForge Deployment Investigation Report

## Summary Answers

| Question | Answer |
|---|---|
| SvelteKit adapter | `@sveltejs/adapter-auto` v9 — auto-detects the deployment platform |
| Hardcoded URLs / placeholders in TTS wrappers | `sonex.ts` hardcodes `https://api.sonex.ai`; `fulfulde.ts` reads `HF_FULFULDE_SPACE_URL` from env (correct). Both files have a **broken import path** (`$app/env/private` instead of `$env/static/private`) that will cause build failure. |
| Supabase storage bucket names | `voice-samples` (private, 50 MB limit) and `voiceovers` (public, 50 MB limit) |
| Gradio api_name | `"synthesize"` |
| Build scripts and status | `npm run build` (`vite build`) is defined. The build **will fail** due to incorrect `$app/env/private` / `$app/env/public` import specifiers in four server files, and an incorrect `tsconfig.json` extends path. |
| Svelte version | **Svelte 5** (`^5.57.1`). The store (`studio.svelte.ts`) uses runes-based syntax. |
| Node.js version required | **Node.js 20+** (stated explicitly in README.md) |

---

## Evidence by File

### `package.json`

- **SvelteKit:** `@sveltejs/kit: ^3.0.0`
- **Svelte:** `^5.57.1` (Svelte 5)
- **Adapter:** `@sveltejs/adapter-auto: ^9.0.0`
- **Vite:** `^8.0.0`
- **TypeScript:** `^6.0.0`
- **Tailwind CSS:** `^4.0.0` (using `@tailwindcss/vite` plugin — the new Vite-first integration)
- **Scripts:**
  - `dev` → `vite dev`
  - `build` → `vite build`
  - `preview` → `vite preview`
  - `check` → `svelte-kit sync && svelte-check --tsconfig ./tsconfig.json`
  - `check:watch` → same, with `--watch`

### `vite.config.ts`

```ts
import adapter from '@sveltejs/adapter-auto';
// ...
sveltekit({ adapter: adapter() })
```

**Adapter-auto** is confirmed. It detects the platform at build time — Vercel, Netlify, Cloudflare Pages, Node, etc. If deploying to a plain Node server (VPS/Docker), `adapter-auto` will not select a node adapter unless `@sveltejs/adapter-node` is also installed. See recommendations below.

> **Note:** The adapter import in `vite.config.ts` (`import adapter from '@sveltejs/adapter-auto'`) is unusual — adapter configuration is conventionally placed in `svelte.config.js`, not `vite.config.ts`. There is **no `svelte.config.js`** in the project. SvelteKit will use defaults but the `vite.config.ts` adapter import has no effect without a `svelte.config.js` to wire it in. This means **no adapter is actually applied** and the build produces only a Vite-bundled output without a SvelteKit server entry point.

### `.env.example`

All eight required variables:

```
PUBLIC_SUPABASE_URL=
PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=
GEMINI_API_KEY=
GROQ_API_KEY=
SONEX_API_KEY=
HF_FULFULDE_SPACE_URL=
HF_TOKEN=
```

`HF_TOKEN` is optional (private HF Spaces only). All others are required for full functionality.

### `supabase/schema.sql`

**Tables:**

| Table | Key columns |
|---|---|
| `public.user_voices` | `id` (uuid PK), `user_id` (FK → auth.users), `name`, `sample_storage_path`, `sonex_voice_id` (nullable), `created_at` |
| `public.scripts` | `id` (uuid PK), `user_id` (FK → auth.users), `title`, `english_text`, `hausa_text`, `fulfulde_text`, `english_audio_url`, `hausa_audio_url`, `fulfulde_audio_url`, `updated_at` |

RLS is enabled on both tables. An `updated_at` trigger (`set_updated_at()`) fires before each update on `scripts`.

**Storage Buckets:**

| Bucket id | Public | File size limit |
|---|---|---|
| `voice-samples` | `false` (private) | 50 MB |
| `voiceovers` | `true` (public) | 50 MB |

Storage policies:
- `voice-samples`: authenticated users can INSERT / SELECT / DELETE files under their own `{user_id}/` prefix.
- `voiceovers`: authenticated users can INSERT / SELECT / DELETE under `{user_id}/`; anonymous users can SELECT (public read — needed for `<audio>` players without auth tokens).

### `hf-space/app.py`

- **Model:** `facebook/mms-tts-fuv` loaded via `VitsModel` + `AutoTokenizer` at startup.
- **Gradio interface** (`gr.Interface`):
  - Input: `gr.Textbox` (text string)
  - Output: `gr.Audio(type="filepath")`
  - **`api_name="synthesize"`**
- Sentence chunking: splits on `.?!`, hard-splits segments > 200 chars at word boundaries.
- 0.1s silence gap between audio chunks, normalized to int16 PCM WAV.
- Writes output to a `tempfile` (`.wav`).
- Entry: `iface.launch()` (no `server_name` / `server_port` override — Hugging Face injects those).

### `hf-space/requirements.txt`

```
transformers
torch
scipy
gradio
numpy
```

No version pins. This may cause non-reproducible builds on HF Spaces. Recommended to pin at least `transformers`, `torch`, and `gradio`.

### `src/lib/server/tts/sonex.ts`

- **Base URL:** `https://api.sonex.ai` (hardcoded constant `BASE_URL`)
- **Clone endpoint:** `POST ${BASE_URL}/v1/voices/clone` (multipart, fields: `audio`, `name`)
- **TTS endpoint:** `POST ${BASE_URL}/v1/tts` (JSON body: `text`, `voice_id`, `language`, `format: 'mp3'`)
- Response key flexibility: accepts `voice_id` or `id` from clone response.
- **CRITICAL BUG:** imports from `'$app/env/private'` — this module does not exist in SvelteKit. The correct specifier is `'$env/static/private'`. This will cause a build error.

### `src/lib/server/tts/fulfulde.ts`

- **Space URL:** reads `HF_FULFULDE_SPACE_URL` from env (correct pattern — no hardcoded URL).
- **Gradio 3.x path:** `POST {HF_FULFULDE_SPACE_URL}/api/predict` with `{ data: [text], fn_index: 0 }`
- **Gradio 4.x path:** `POST {HF_FULFULDE_SPACE_URL}/call/synthesize` → GET `{.../call/synthesize/{event_id}}`
- Tries Gradio 4.x first, falls back to 3.x automatically.
- Strips `[stage directions]` via regex before sending.
- Retries 3× with 5s delay (HF Space cold-start handling).
- **CRITICAL BUG:** imports from `'$app/env/private'` — same wrong specifier as sonex.ts.

### `src/lib/server/supabase.ts`

- **CRITICAL BUG:** imports from `'$app/env/private'` and `'$app/env/public'`.
  - Correct specifiers: `'$env/static/private'` and `'$env/static/public'`.

### `src/routes/api/translate/+server.ts`

- Uses `gemini-2.5-flash` via REST (`generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent`).
- Falls back to Groq `llama-3.3-70b-versatile` on HTTP 429 or 5xx.
- Chunks scripts at 3000 chars, splitting on double newlines.
- **CRITICAL BUG:** imports from `'$app/env/private'`.

### `tsconfig.json`

- **BUG:** `"extends": "$app/tsconfig"` — this path does not exist. The correct value is `"./.svelte-kit/tsconfig.json"` (the auto-generated file created by `svelte-kit sync`).

### `README.md`

- States **Node.js 20+** requirement.
- Documents all deployment steps: HF Space → Supabase → API keys → local dev.
- Architecture overview maps all routes and server modules.

---

## Critical Bugs That Must Be Fixed Before Deployment

### Bug 1: Wrong SvelteKit env import specifier (build-breaking)

**Affects:** `src/lib/server/tts/sonex.ts`, `src/lib/server/tts/fulfulde.ts`, `src/lib/server/supabase.ts`, `src/routes/api/translate/+server.ts`

All four files import environment variables from `'$app/env/private'` and `'$app/env/public'`. These module IDs do not exist in SvelteKit. The build will fail with a module resolution error.

**Fix:** Replace every occurrence:

| Wrong | Correct |
|---|---|
| `from '$app/env/private'` | `from '$env/static/private'` |
| `from '$app/env/public'` | `from '$env/static/public'` |

### Bug 2: Missing `svelte.config.js` / adapter not wired in

The project has no `svelte.config.js`. The adapter import in `vite.config.ts` has no effect — SvelteKit reads adapter configuration only from `svelte.config.js`. Without it, `vite build` produces an output with no server entry point for adapter-auto to process.

**Fix:** Create `svelte.config.js`:

```js
import adapter from '@sveltejs/adapter-auto';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

/** @type {import('@sveltejs/kit').Config} */
const config = {
  preprocess: vitePreprocess(),
  kit: {
    adapter: adapter()
  }
};

export default config;
```

Then remove the adapter import from `vite.config.ts`, keeping only the `sveltekit()` plugin call (no arguments needed once `svelte.config.js` exists).

### Bug 3: Wrong `tsconfig.json` extends path

`"extends": "$app/tsconfig"` is not a valid path. TypeScript cannot resolve it.

**Fix:** Change to `"./.svelte-kit/tsconfig.json"`. Run `npm run check` (which calls `svelte-kit sync` first) to generate that file.

### Bug 4: `vite.config.ts` passes adapter to `sveltekit()` plugin (not valid API)

`sveltekit({ adapter: adapter() })` — the `sveltekit()` Vite plugin does not accept an `adapter` option. Adapters are configured in `svelte.config.js` only.

**Fix:** Change the plugin call to `sveltekit()` with no arguments, and configure the adapter in `svelte.config.js` (see Bug 2 fix).

---

## Deployment Recommendations

### For Vercel / Netlify / Cloudflare Pages

`adapter-auto` works without changes once `svelte.config.js` exists and the platform is detected. Install the platform-specific adapter alongside `adapter-auto` if needed (e.g., `@sveltejs/adapter-vercel`).

### For a plain Node.js server (VPS / Docker)

Replace `@sveltejs/adapter-auto` with `@sveltejs/adapter-node`:

```bash
npm install -D @sveltejs/adapter-node
```

Update `svelte.config.js`:

```js
import adapter from '@sveltejs/adapter-node';
```

Build with `npm run build`, then run with `node build/index.js`. Set `PORT` env var if needed.

### HF Space (`hf-space/`)

Consider pinning versions in `requirements.txt` for reproducible builds:

```
transformers>=4.40.0,<5
torch>=2.2.0,<3
scipy>=1.12.0,<2
gradio>=4.0.0,<5
numpy>=1.26.0,<2
```

### Environment variables for production

All variables in `.env.example` are required except `HF_TOKEN` (only needed for private HF Spaces). On hosting platforms, set them as secret environment variables — never commit a `.env` file with real values.

`SUPABASE_SERVICE_ROLE_KEY` bypasses all RLS. Confirm it is only accessible to server-side code (SvelteKit API routes), never to the browser bundle.

### Sonex Labs API

The base URL `https://api.sonex.ai` and endpoint paths `/v1/voices/clone` and `/v1/tts` are hardcoded in `sonex.ts`. Verify these against the current [Sonex Labs API documentation](https://docs.sonex.ai) before going live — the JSDoc comments in the file note where to update if paths change.

---

## Conclusions

The application architecture is complete and coherent. The four critical bugs above are all in import specifiers and configuration wiring — none require logic changes. Fixing them (estimated: under 30 minutes of edits across 6 files) is the only blocker between the current codebase and a successful `npm run build`.

Once the bugs are fixed the deployment sequence is:

1. Deploy `hf-space/` to a Hugging Face Space (CPU Basic, Gradio SDK). Note the Space URL.
2. Run `supabase/schema.sql` in the Supabase SQL editor.
3. Fill in all `.env` variables.
4. Fix the four bugs described above.
5. Run `npm run check` to verify TypeScript, then `npm run build`.
6. Deploy the built output to the target platform.
