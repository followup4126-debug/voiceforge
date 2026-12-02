# VoiceForge

A full-stack multilingual script translation and voice-over studio. Users paste an English script, translate it into **Standard Nigerian Hausa** and **Nigerian Fulfulde (ISO fuv)**, upload a 10–15 second voice sample, and generate downloadable audio in all three languages.

- **English & Hausa:** voice-cloned from your reference audio via [Sonex Labs](https://sonex.ai)
- **Fulfulde:** synthesized via Meta's `facebook/mms-tts-fuv` model running on a free Hugging Face Space

---

## Prerequisites

- Node.js 20+
- A [Supabase](https://supabase.com) project (free tier works)
- API keys — see below

---

## 1. HF Space deployment (Fulfulde TTS)

1. Create a free account at [huggingface.co](https://huggingface.co).
2. Go to **Spaces → Create new Space**.
   - Owner: your username
   - Space name: e.g. `mms-tts-fuv`
   - SDK: **Gradio**
   - Hardware: CPU Basic (free)
3. Upload the two files from `hf-space/`:
   - `app.py`
   - `requirements.txt`
4. Wait for the Space to build (a few minutes on first run; it downloads ~1 GB model weights).
5. Copy the Space URL — it looks like `https://<username>-mms-tts-fuv.hf.space`.
   Set it as `HF_FULFULDE_SPACE_URL` in your `.env`.
6. If you make the Space private, generate a token at **Settings → Access Tokens** and set it as `HF_TOKEN`.

---

## 2. Supabase setup

1. Create a new project at [app.supabase.com](https://app.supabase.com).
2. Go to **SQL Editor → New query**, paste the contents of `supabase/schema.sql`, and run it.
   This creates the `user_voices` and `scripts` tables, enables RLS, creates the two storage buckets, and sets all policies.
3. Copy your project credentials from **Settings → API**:
   - `Project URL` → `PUBLIC_SUPABASE_URL`
   - `anon public` key → `PUBLIC_SUPABASE_ANON_KEY`
   - `service_role` key → `SUPABASE_SERVICE_ROLE_KEY` (keep this secret — server-side only)

---

## 3. API key acquisition

| Variable | Where to get it |
|---|---|
| `GEMINI_API_KEY` | [Google AI Studio](https://aistudio.google.com/app/apikey) — free tier available |
| `GROQ_API_KEY` | [console.groq.com](https://console.groq.com) — free tier available |
| `SONEX_API_KEY` | [sonex.ai](https://sonex.ai) — sign up for API access |
| `HF_FULFULDE_SPACE_URL` | Your HF Space URL from step 1 |
| `HF_TOKEN` | [huggingface.co/settings/tokens](https://huggingface.co/settings/tokens) — only needed for private Spaces |

---

## 4. Local development

```bash
# Clone the repository
git clone <your-repo-url>
cd translator

# Copy env template and fill in your keys
cp .env.example .env
# Edit .env with your actual keys

# Install dependencies
npm install

# Start the dev server
npm run dev
```

Open [http://localhost:5173](http://localhost:5173).

---

## 5. Architecture overview

```
src/
├── hooks.server.ts              # Supabase SSR session handling
├── lib/
│   ├── server/
│   │   ├── supabase.ts          # Admin + per-request Supabase clients
│   │   └── tts/
│   │       ├── sonex.ts         # Sonex Labs voice clone + TTS
│   │       └── fulfulde.ts      # HF Space Gradio API caller
│   ├── components/
│   │   └── Toast.svelte         # Toast notification component
│   └── stores/
│       └── studio.svelte.ts     # Svelte 5 runes-based studio state
└── routes/
    ├── +layout.svelte/server.ts # Auth-aware root layout
    ├── +page.svelte             # Redirect to /studio or /login
    ├── login/+page.svelte       # Auth page (sign in / sign up / magic link)
    ├── studio/
    │   ├── +page.svelte         # Main 3-column studio UI
    │   └── +page.server.ts      # Load scripts + voices server-side
    └── api/
        ├── translate/           # Gemini → Groq translation
        ├── scripts/             # CRUD for scripts
        ├── scripts/[id]/        # PATCH / DELETE single script
        └── voice/
            ├── clone/           # Upload sample + clone via Sonex
            └── generate/        # TTS → Storage → DB update
```

---

## 6. Notes

- The Fulfulde TTS HF Space may take 20–60 seconds on first request (cold start). The client shows a toast and the backend retries up to 3 times with 5s delay.
- The `service_role` Supabase key bypasses RLS. It is only used server-side in API routes for storage uploads. Never expose it to the client.
- Stage directions (`[like this]`) are stripped before sending text to any TTS engine.
- Scripts auto-save 1 second after the last keystroke.
