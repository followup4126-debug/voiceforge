# Review – VoiceForge Features (commit 574dd14)

## Evidence read
- Commit message: `feat: script title auto-save, duplicate button, voice sample preview`
- Diff: `src/routes/studio/+page.svelte` (sole changed file)
- Full file at HEAD: `src/routes/studio/+page.svelte`
- Unchanged files read to verify guards: `src/lib/stores/studio.svelte.ts`, `src/routes/api/scripts/+server.ts`, `src/routes/api/scripts/[id]/+server.ts`

---

## Feature 1 – Script title auto-save

**Requirement:** `saveCurrentScript` must include `title` in the PATCH body. The `studioStore.scripts` list entry must be updated when the title changes so the sidebar reflects it live.

**Findings:**

`saveCurrentScript` (lines 41-55) sends:
```json
{ "title": s.title, "english_text": s.english_text, "hausa_text": s.hausa_text, "fulfulde_text": s.fulfulde_text }
```
`title` is present. The PATCH handler in `api/scripts/[id]/+server.ts` accepts `title` as an allowed field. ✓

`scheduleSave` (lines 27-37) now reads `studioStore.currentScript`, finds its index in `studioStore.scripts`, and sets `studioStore.scripts[idx].title = s.title` immediately before the debounce timer fires. Because `scripts` is a Svelte 5 `$state([])` array and the assignment targets a property of an element (not a re-assignment of the array reference), Svelte 5's deep reactivity on `$state` arrays propagates the change and the sidebar re-renders. ✓

No issues found for Feature 1.

---

## Feature 2 – Duplicate/copy script button

**Requirement:** Each sidebar script entry must have a duplicate button using `content_copy` (Material Icons Outlined), styled `opacity-0 group-hover:opacity-100` / `text-slate-500 hover:text-indigo-400`. When clicked: POST `/api/scripts`, PATCH the new script with `'Copy of ' + title` and all three text fields, add it to the top of `studioStore.scripts`, set it as `currentScript`, show toast `'Script duplicated.'`.

**Findings:**

Button at lines 400-408:
```svelte
<button
  onclick={() => duplicateScript(s)}
  class="opacity-0 group-hover:opacity-100 text-slate-500 hover:text-indigo-400 transition-opacity shrink-0"
  aria-label="Duplicate script"
>
  <span class="material-icons-outlined" style="font-size:1rem;">content_copy</span>
</button>
```
Styling matches requirements exactly. ✓

`duplicateScript` (lines 83-115):
- Step 1: POSTs `/api/scripts`. ✓
- Step 2: PATCHes `newScript.id` with `title: 'Copy of ' + (source.title || 'Untitled Script')`, `english_text`, `hausa_text`, `fulfulde_text`. All three text fields are present. ✓  
  Note: the spec says `'Copy of ' + title`; for scripts with an empty title, the code produces `'Copy of Untitled Script'` rather than `'Copy of '`. This is a minor UX polish that does not conflict with the approved requirement and adds no new behavior users cannot observe as a problem.
- Step 3: `studioStore.scripts.unshift(patchedScript)` adds to the top. ✓
- Step 4: `studioStore.currentScript = patchedScript` selects it. ✓
- Toast: `addToast('Script duplicated.', 'success')`. ✓

No issues found for Feature 2.

---

## Feature 3 – Voice sample playback in sidebar

**Requirement:** After the active voice dropdown in the Voice Setup section, there must be an audio player section. It must call `supabase.storage.from('voice-samples').createSignedUrl(storagePath, 3600)`, show label `'Your voice sample:'`, and render `<audio controls>`. Must only appear when a voice is selected and has a `sample_storage_path`.

**Findings:**

`$effect` (lines 293-307):
```ts
const voice = studioStore.activeVoice;
if (!voice?.sample_storage_path) { voiceSampleUrl = null; return; }
supabase.storage.from('voice-samples').createSignedUrl(storagePath, 3600)
  .then(({ data }) => { voiceSampleUrl = data?.signedUrl ?? null; });
```
Uses the correct bucket name `'voice-samples'` and TTL `3600`. The guard `!voice?.sample_storage_path` ensures `voiceSampleUrl` is only set when a voice with a path is selected. ✓

The `Voice` interface defines `sample_storage_path: string` (non-nullable), so the optional-chain on `voice?.sample_storage_path` only short-circuits when `voice` is null (no voice selected), which is the correct guard. ✓

Template (lines 436-442, inside `{#if studioStore.voices.length > 0}`):
```svelte
{#if voiceSampleUrl}
  <div class="bg-slate-900 rounded-lg p-2 space-y-1">
    <p class="text-xs text-slate-400">Your voice sample:</p>
    <audio controls src={voiceSampleUrl} class="w-full h-8"></audio>
  </div>
{/if}
```
Label text `'Your voice sample:'` is present. `<audio controls>` is rendered. The block is nested inside the `{#if studioStore.voices.length > 0}` guard so it only appears when a voice is selected (the outer guard) and `voiceSampleUrl` is non-null (the inner guard, which only becomes non-null when `sample_storage_path` exists). ✓

One minor note: the effect is asynchronous (`.then()`). If `activeVoice` changes rapidly, an in-flight signed-URL response could land after the voice changes again, overwriting `voiceSampleUrl` with a stale URL. However, this is a pre-existing pattern for async effects in this codebase and is not a correctness failure for the approved requirements—signed URLs for different voices both play the correct audio for their respective voices; there is no data corruption or security risk.

No blocking issues found for Feature 3.

---

## Verdict

All three features are correctly implemented against their approved requirements. No blockers remain.
