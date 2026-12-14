<script lang="ts">
	import { goto } from '$app/navigation';
	import { createBrowserClient } from '@supabase/ssr';
	import Toast, { addToast } from '$lib/components/Toast.svelte';
	import { studioStore } from '$lib/stores/studio.svelte';
	import type { Script, Voice } from '$lib/stores/studio.svelte';

	let { data } = $props();

	const supabase = createBrowserClient(data.supabaseUrl, data.supabaseAnonKey);

	// Initialize store from server-loaded data
	$effect.pre(() => {
		studioStore.scripts = data.scripts as Script[];
		studioStore.voices = data.voices as Voice[];
		if (data.scripts.length > 0 && !studioStore.currentScript) {
			studioStore.currentScript = data.scripts[0] as Script;
		}
		if (data.voices.length > 0 && !studioStore.activeVoiceId) {
			studioStore.activeVoiceId = data.voices[0].id;
		}
	});

	// ───────────────────────── Auto-save ─────────────────────────
	let saveTimer: ReturnType<typeof setTimeout> | null = null;

	function scheduleSave() {
		if (saveTimer) clearTimeout(saveTimer);
		// Sync title to sidebar list immediately so it reflects live
		const s = studioStore.currentScript;
		if (s) {
			const idx = studioStore.scripts.findIndex((x) => x.id === s.id);
			if (idx !== -1) studioStore.scripts[idx].title = s.title;
		}
		saveTimer = setTimeout(() => saveCurrentScript(), 1000);
	}

	async function saveCurrentScript() {
		const s = studioStore.currentScript;
		if (!s) return;
		const res = await fetch(`/api/scripts/${s.id}`, {
			method: 'PATCH',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({
				title: s.title,
				english_text: s.english_text,
				hausa_text: s.hausa_text,
				fulfulde_text: s.fulfulde_text
			})
		});
		if (!res.ok) {
			addToast('Auto-save failed.', 'error');
		}
	}

	// ───────────────────────── New script ─────────────────────────
	async function createNewScript() {
		const res = await fetch('/api/scripts', { method: 'POST' });
		if (!res.ok) {
			addToast('Failed to create script.', 'error');
			return;
		}
		const newScript = (await res.json()) as Script;
		studioStore.scripts.unshift(newScript);
		studioStore.currentScript = newScript;
	}

	// ───────────────────────── Delete script ─────────────────────────
	async function deleteScript(id: string) {
		const res = await fetch(`/api/scripts/${id}`, { method: 'DELETE' });
		if (!res.ok) {
			addToast('Failed to delete script.', 'error');
			return;
		}
		const index = studioStore.scripts.findIndex((s) => s.id === id);
		if (index !== -1) studioStore.scripts.splice(index, 1);
		if (studioStore.currentScript?.id === id) {
			studioStore.currentScript = studioStore.scripts[0] ?? null;
		}
		addToast('Script deleted.', 'info');
	}

	// ───────────────────────── Duplicate script ─────────────────────────
	async function duplicateScript(source: Script) {
		// Step 1: create a blank script
		const createRes = await fetch('/api/scripts', { method: 'POST' });
		if (!createRes.ok) {
			addToast('Failed to duplicate script.', 'error');
			return;
		}
		const newScript = (await createRes.json()) as Script;

		// Step 2: patch it with the source content
		const patchRes = await fetch(`/api/scripts/${newScript.id}`, {
			method: 'PATCH',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({
				title: `Copy of ${source.title || 'Untitled Script'}`,
				english_text: source.english_text,
				hausa_text: source.hausa_text,
				fulfulde_text: source.fulfulde_text
			})
		});
		if (!patchRes.ok) {
			addToast('Failed to copy script content.', 'error');
			return;
		}
		const patchedScript = (await patchRes.json()) as Script;

		// Step 3 & 4: add to top of list and select
		studioStore.scripts.unshift(patchedScript);
		studioStore.currentScript = patchedScript;
		addToast('Script duplicated.', 'success');
	}

	// ───────────────────────── Translate ─────────────────────────
	async function translateScript() {
		const s = studioStore.currentScript;
		if (!s?.english_text?.trim()) {
			addToast('Enter some English text first.', 'warning');
			return;
		}
		studioStore.isTranslating = true;
		studioStore.lastProvider = null;
		try {
			const res = await fetch('/api/translate', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ scriptText: s.english_text })
			});
			if (!res.ok) {
				const err = await res.json().catch(() => ({ message: 'Translation failed.' }));
				throw new Error(err.message ?? 'Translation failed.');
			}
			const result = await res.json() as { hausa: string; fulfulde: string; provider: 'gemini' | 'groq' };
			studioStore.currentScript!.hausa_text = result.hausa;
			studioStore.currentScript!.fulfulde_text = result.fulfulde;
			studioStore.lastProvider = result.provider;
			addToast(
				`Translated via ${result.provider === 'groq' ? 'Groq (fallback)' : 'Gemini'}.`,
				'success'
			);
			scheduleSave();
		} catch (err) {
			addToast(err instanceof Error ? err.message : 'Translation failed.', 'error');
		} finally {
			studioStore.isTranslating = false;
		}
	}

	// ───────────────────────── Generate audio ─────────────────────────
	async function generateVoice(language: 'english' | 'hausa' | 'fulfulde') {
		const s = studioStore.currentScript;
		if (!s) return;

		const textMap = {
			english: s.english_text,
			hausa: s.hausa_text,
			fulfulde: s.fulfulde_text
		};
		const text = textMap[language];
		if (!text?.trim()) {
			addToast(`No ${language} text to generate.`, 'warning');
			return;
		}

		const activeVoice = studioStore.activeVoice;
		if ((language === 'english' || language === 'hausa') && !activeVoice?.sonex_voice_id) {
			addToast('Clone a voice first before generating English or Hausa audio.', 'warning');
			return;
		}

		if (language === 'fulfulde') {
			addToast('Generating Fulfulde audio — Space may need 30s to warm up…', 'info');
		}

		studioStore.isGenerating = language;
		try {
			const res = await fetch('/api/voice/generate', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					scriptId: s.id,
					language,
					text,
					sonexVoiceId: activeVoice?.sonex_voice_id ?? undefined
				})
			});
			if (!res.ok) {
				const err = await res.json().catch(() => ({ message: 'Generation failed.' }));
				throw new Error(err.message ?? 'Generation failed.');
			}
			const { audioUrl } = await res.json() as { audioUrl: string };
			const key = `${language}_audio_url` as keyof Script;
			// Use unknown cast to bypass the strict index signature check
			(studioStore.currentScript as unknown as Record<string, string | null>)[key] = audioUrl;
			// Sync to scripts list
			const idx = studioStore.scripts.findIndex((x) => x.id === s.id);
			if (idx !== -1) {
				(studioStore.scripts[idx] as unknown as Record<string, string | null>)[key] = audioUrl;
			}
			addToast(`${language.charAt(0).toUpperCase() + language.slice(1)} voice generated!`, 'success');
		} catch (err) {
			addToast(err instanceof Error ? err.message : 'Voice generation failed.', 'error');
		} finally {
			studioStore.isGenerating = null;
		}
	}

	async function generateAll() {
		studioStore.isGenerating = 'all';
		for (const lang of ['english', 'hausa', 'fulfulde'] as const) {
			await generateVoice(lang);
		}
		studioStore.isGenerating = null;
	}

	// ───────────────────────── Voice cloning ─────────────────────────
	let voiceName = $state('');
	let voiceFile: File | null = $state(null);
	let isCloning = $state(false);
	let isRecording = $state(false);
	let recordingSeconds = $state(0);
	let mediaRecorder: MediaRecorder | null = null;
	let recordedChunks: Blob[] = [];
	let recordTimer: ReturnType<typeof setInterval> | null = null;

	async function startRecording() {
		try {
			const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
			mediaRecorder = new MediaRecorder(stream);
			recordedChunks = [];
			recordingSeconds = 0;
			mediaRecorder.ondataavailable = (e) => {
				if (e.data.size > 0) recordedChunks.push(e.data);
			};
			mediaRecorder.onstop = () => {
				const blob = new Blob(recordedChunks, { type: 'audio/wav' });
				voiceFile = new File([blob], 'recording.wav', { type: 'audio/wav' });
				stream.getTracks().forEach((t) => t.stop());
			};
			mediaRecorder.start();
			isRecording = true;
			recordTimer = setInterval(() => {
				recordingSeconds++;
				if (recordingSeconds >= 15) stopRecording();
			}, 1000);
		} catch {
			addToast('Microphone access denied.', 'error');
		}
	}

	function stopRecording() {
		if (mediaRecorder?.state === 'recording') mediaRecorder.stop();
		if (recordTimer) clearInterval(recordTimer);
		isRecording = false;
	}

	async function cloneVoice() {
		if (!voiceFile) {
			addToast('Record or upload a voice sample first.', 'warning');
			return;
		}
		if (!voiceName.trim()) {
			addToast('Enter a name for this voice.', 'warning');
			return;
		}
		isCloning = true;
		try {
			const form = new FormData();
			form.append('audio', voiceFile);
			form.append('voiceName', voiceName.trim());
			const res = await fetch('/api/voice/clone', { method: 'POST', body: form });
			if (!res.ok) {
				const err = await res.json().catch(() => ({ message: 'Clone failed.' }));
				throw new Error(err.message ?? 'Clone failed.');
			}
			const { voiceId, sonexVoiceId } = await res.json() as { voiceId: string; sonexVoiceId: string; storageUrl: string };
			// Reload voices from server
			const vRes = await supabase.from('user_voices').select('*').order('created_at', { ascending: false });
			if (vRes.data) studioStore.voices = vRes.data as Voice[];
			studioStore.activeVoiceId = voiceId;
			voiceName = '';
			voiceFile = null;
			addToast(`Voice cloned! ID: ${sonexVoiceId.slice(0, 8)}…`, 'success');
		} catch (err) {
			addToast(err instanceof Error ? err.message : 'Clone failed.', 'error');
		} finally {
			isCloning = false;
		}
	}

	// ───────────────────────── Voice sample preview ─────────────────────────
	let voiceSampleUrl: string | null = $state(null);

	$effect(() => {
		const voice = studioStore.activeVoice;
		if (!voice?.sample_storage_path) {
			voiceSampleUrl = null;
			return;
		}
		const storagePath = voice.sample_storage_path;
		supabase.storage
			.from('voice-samples')
			.createSignedUrl(storagePath, 3600)
			.then(({ data }) => {
				voiceSampleUrl = data?.signedUrl ?? null;
			});
	});

	// ───────────────────────── Sign out ─────────────────────────
	async function signOut() {
		await supabase.auth.signOut();
		goto('/login');
	}

	// ───────────────────────── Copy to clipboard ─────────────────────────
	let copiedColumn = $state<string | null>(null);

	async function copyToClipboard(text: string, language: 'english' | 'hausa' | 'fulfulde') {
		if (!text?.trim()) {
			addToast('Nothing to copy.', 'info');
			return;
		}
		try {
			await navigator.clipboard.writeText(text);
			copiedColumn = language;
			setTimeout(() => {
				copiedColumn = null;
			}, 2000);
		} catch {
			addToast('Copy failed.', 'error');
		}
	}

	// ───────────────────────── Helpers ─────────────────────────
	const script = $derived(studioStore.currentScript);

	async function downloadAudio(url: string, filename: string) {
		try {
			const res = await fetch(url);
			const blob = await res.blob();
			const objectUrl = URL.createObjectURL(blob);
			const a = document.createElement('a');
			a.href = objectUrl;
			a.download = filename;
			a.click();
			URL.revokeObjectURL(objectUrl);
		} catch {
			addToast('Download failed.', 'error');
		}
	}
</script>

<svelte:head>
	<title>VoiceForge Studio</title>
</svelte:head>

<Toast />

<div class="min-h-screen bg-slate-900 flex flex-col">
	<!-- Top Nav -->
	<header class="bg-slate-800 border-b border-slate-700 px-4 py-3 flex items-center justify-between shrink-0">
		<div class="flex items-center gap-3">
			<button
				class="lg:hidden text-slate-400 hover:text-white"
				onclick={() => studioStore.sidebarOpen = !studioStore.sidebarOpen}
				aria-label="Toggle sidebar"
			>
				<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
					<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 6h16M4 12h16M4 18h16"/>
				</svg>
			</button>
			<h1 class="text-lg font-bold text-white">VoiceForge</h1>
		</div>
		<div class="flex items-center gap-3">
			<span class="text-slate-400 text-sm hidden sm:block">{data.user.email}</span>
			<button
				onclick={signOut}
				class="text-sm text-slate-400 hover:text-white bg-slate-700 hover:bg-slate-600 px-3 py-1.5 rounded-lg transition-colors"
			>
				Sign out
			</button>
		</div>
	</header>

	<div class="flex flex-1 overflow-hidden">
		{#if studioStore.sidebarOpen}
		  <div
		    class="fixed inset-0 bg-black/50 z-20 lg:hidden"
		    role="presentation"
		    onclick={() => studioStore.sidebarOpen = false}
		  ></div>
		{/if}
		<!-- Sidebar -->
		<aside
			class="bg-slate-800 border-r border-slate-700 w-64 flex flex-col shrink-0 overflow-y-auto
				{studioStore.sidebarOpen ? 'fixed inset-y-0 left-0 z-30 flex' : 'hidden'} lg:relative lg:inset-auto lg:z-auto lg:flex"
		>
			<!-- Scripts section -->
			<div class="p-3 border-b border-slate-700">
				<button
					onclick={createNewScript}
					class="w-full bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium py-2 px-3 rounded-lg transition-colors flex items-center justify-center gap-2"
				>
					<span class="material-icons-outlined text-base">add</span> New Script
				</button>
			</div>

			<div class="flex-1 overflow-y-auto p-2">
				{#each studioStore.scripts as s (s.id)}
					<div
						class="group flex items-center gap-2 px-2 py-2 rounded-lg cursor-pointer transition-colors
							{studioStore.currentScript?.id === s.id ? 'bg-slate-700 text-white' : 'text-slate-400 hover:bg-slate-700/50 hover:text-white'}"
					>
						<button
							class="flex-1 text-left text-sm truncate"
							onclick={() => studioStore.currentScript = s}
						>
							{s.title || 'Untitled Script'}
						</button>
						<button
							onclick={() => duplicateScript(s)}
							class="opacity-0 group-hover:opacity-100 text-slate-500 hover:text-indigo-400 transition-opacity shrink-0"
							aria-label="Duplicate script"
						>
							<span class="material-icons-outlined" style="font-size:1rem;">content_copy</span>
						</button>
						<button
							onclick={() => deleteScript(s.id)}
							class="opacity-0 group-hover:opacity-100 text-slate-500 hover:text-red-400 transition-opacity shrink-0"
							aria-label="Delete script"
						>
							<svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
								<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/>
							</svg>
						</button>
					</div>
				{:else}
					<p class="text-slate-500 text-xs px-2 py-4 text-center">No scripts yet.<br/>Click "+ New Script" to start.</p>
				{/each}
			</div>

			<!-- Voice Setup section -->
			<div class="border-t border-slate-700 p-3 space-y-3">
				<h3 class="text-xs font-semibold text-slate-400 uppercase tracking-wider">Voice Setup</h3>

				<!-- Active voice selector -->
				{#if studioStore.voices.length > 0}
					<select
						bind:value={studioStore.activeVoiceId}
						class="w-full bg-slate-900 border border-slate-600 rounded-lg px-2 py-1.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
					>
						{#each studioStore.voices as v (v.id)}
							<option value={v.id}>{v.name}</option>
						{/each}
					</select>

					{#if voiceSampleUrl}
						<div class="bg-slate-900 rounded-lg p-2 space-y-1">
							<p class="text-xs text-slate-400">Your voice sample:</p>
							<audio controls src={voiceSampleUrl} class="w-full h-8"></audio>
						</div>
					{/if}
				{/if}

				<!-- Record or upload -->
				<div class="space-y-2">
					<input
						type="text"
						bind:value={voiceName}
						placeholder="Voice name"
						class="w-full bg-slate-900 border border-slate-600 rounded-lg px-2 py-1.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
					/>

					<div class="flex gap-2">
						{#if !isRecording}
							<button
								onclick={startRecording}
								class="flex-1 bg-slate-700 hover:bg-slate-600 text-slate-200 text-xs py-1.5 rounded-lg transition-colors flex items-center justify-center gap-1"
							>
							<span class="material-icons-outlined text-sm">mic</span> Record
							</button>
						{:else}
							<button
								onclick={stopRecording}
								class="flex-1 bg-red-700 hover:bg-red-600 text-white text-xs py-1.5 rounded-lg transition-colors animate-pulse animate-pulse-ring flex items-center justify-center gap-1"
							>
								<span class="material-icons-outlined text-sm">stop_circle</span> Stop ({recordingSeconds}s)
							</button>
						{/if}
						<label class="flex-1 bg-slate-700 hover:bg-slate-600 text-slate-200 text-xs py-1.5 rounded-lg transition-colors flex items-center justify-center gap-1 cursor-pointer">
							<span class="material-icons-outlined text-sm">upload_file</span> Upload
							<input
								type="file"
								accept=".wav,.mp3"
								class="hidden"
								onchange={(e) => {
									const files = (e.currentTarget as HTMLInputElement).files;
									if (files?.[0]) voiceFile = files[0];
								}}
							/>
						</label>
					</div>

					{#if voiceFile}
						<p class="text-xs text-green-400 truncate flex items-center gap-1"><span class="material-icons-outlined text-sm">check_circle</span> {voiceFile.name}</p>
					{/if}

					<button
						onclick={cloneVoice}
						disabled={isCloning || !voiceFile}
						class="w-full bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm py-1.5 rounded-lg transition-colors flex items-center justify-center gap-1 transition-all duration-200 active:scale-95"
					>
						{#if !isCloning}<span class="material-icons-outlined text-sm">content_cut</span>{/if}
						{isCloning ? 'Cloning…' : 'Clone Voice'}
					</button>
				</div>
			</div>
		</aside>

		<!-- Main content -->
		<main class="flex-1 overflow-y-auto p-4 lg:p-6">
			{#if !script}
				<div class="flex items-center justify-center h-full text-slate-500">
					<div class="text-center">
						<p class="text-lg">No script selected.</p>
						<p class="text-sm mt-1">Create a new script from the sidebar.</p>
					</div>
				</div>
			{:else}
				<!-- Script title -->
				<div class="mb-4">
					<input
						type="text"
						bind:value={studioStore.currentScript!.title}
						oninput={scheduleSave}
						placeholder="Script title…"
						class="w-full bg-transparent text-2xl font-bold text-white placeholder-slate-600 focus:outline-none border-b border-transparent focus:border-slate-600 pb-1 transition-colors"
					/>
				</div>

				<!-- Action bar -->
				<div class="flex flex-wrap items-center gap-3 mb-6">
					<button
						onclick={translateScript}
						disabled={studioStore.isTranslating}
						class="bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-medium px-4 py-2 rounded-lg transition-colors transition-all duration-200 active:scale-95 flex items-center gap-2"
					>
						{#if studioStore.isTranslating}
							<svg class="animate-spin h-4 w-4" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
								<circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
								<path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
							</svg>
							Translating…
						{:else}
							<span class="material-icons-outlined text-sm">translate</span> Translate Script
						{/if}
					</button>

					<button
						onclick={generateAll}
						disabled={studioStore.isGenerating !== null}
						class="bg-slate-700 hover:bg-slate-600 disabled:opacity-50 disabled:cursor-not-allowed text-white font-medium px-4 py-2 rounded-lg transition-colors flex items-center gap-2 transition-all duration-200 active:scale-95"
					>
						{#if studioStore.isGenerating !== 'all'}<span class="material-icons-outlined text-sm">graphic_eq</span>{/if}
						{studioStore.isGenerating === 'all' ? 'Generating…' : 'Generate All 3 Voices'}
					</button>

					{#if studioStore.lastProvider}
						<span
							class="text-xs px-2 py-1 rounded-full {studioStore.lastProvider === 'groq' ? 'bg-yellow-900/60 text-yellow-300 border border-yellow-700' : 'bg-indigo-900/60 text-indigo-300 border border-indigo-700'}"
						>
							via {studioStore.lastProvider === 'groq' ? 'Groq (fallback)' : 'Gemini'}
						</span>
					{/if}
				</div>

				<!-- 3-column studio -->
				<div class="grid grid-cols-1 lg:grid-cols-3 gap-4">
					<!-- English column -->
					<div class="bg-slate-800 rounded-xl border border-slate-700 flex flex-col animate-fade-in" style="animation-delay:0ms">
						<div class="px-4 py-3 border-b border-slate-700 flex items-center justify-between">
							<h2 class="text-sm font-semibold text-white">English (Original)</h2>
							<button
								onclick={() => copyToClipboard(studioStore.currentScript!.english_text ?? '', 'english')}
								class="text-slate-500 hover:text-slate-300 transition-colors"
								aria-label="Copy English text"
							>
								<span class="material-icons-outlined text-base">{copiedColumn === 'english' ? 'check' : 'content_copy'}</span>
							</button>
						</div>
						<div class="p-4 flex-1 flex flex-col gap-3">
							<textarea
								bind:value={studioStore.currentScript!.english_text}
								oninput={scheduleSave}
								placeholder="Paste or type your English script here…"
								class="flex-1 min-h-48 lg:min-h-64 w-full bg-slate-900 border border-slate-600 rounded-lg px-3 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none"
							></textarea>

							<button
								onclick={() => generateVoice('english')}
								disabled={studioStore.isGenerating !== null}
								class="w-full bg-slate-700 hover:bg-slate-600 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm py-2 rounded-lg transition-colors flex items-center justify-center gap-2 transition-all duration-200 active:scale-95"
							>
								{#if studioStore.isGenerating !== 'english'}<span class="material-icons-outlined text-sm">record_voice_over</span>{/if}{studioStore.isGenerating === 'english' ? 'Generating…' : 'Generate English Voice'}
							</button>

							{#if script.english_audio_url}
								<audio controls src={script.english_audio_url} class="w-full h-10"></audio>
								<button
									onclick={() => downloadAudio(script.english_audio_url!, `english_voiceover.mp3`)}
									class="text-center text-xs text-indigo-400 hover:text-indigo-300 flex items-center justify-center gap-1 w-full"
								><span class="material-icons-outlined text-sm align-middle">download</span> Download</button>
							{/if}
						</div>
					</div>

					<!-- Hausa column -->
					<div class="bg-slate-800 rounded-xl border border-slate-700 flex flex-col animate-fade-in" style="animation-delay:100ms">
						<div class="px-4 py-3 border-b border-slate-700 flex items-center justify-between">
							<h2 class="text-sm font-semibold text-white">Hausa</h2>
							<button
								onclick={() => copyToClipboard(studioStore.currentScript!.hausa_text ?? '', 'hausa')}
								class="text-slate-500 hover:text-slate-300 transition-colors"
								aria-label="Copy Hausa text"
							>
								<span class="material-icons-outlined text-base">{copiedColumn === 'hausa' ? 'check' : 'content_copy'}</span>
							</button>
						</div>
						<div class="p-4 flex-1 flex flex-col gap-3">
							<textarea
								bind:value={studioStore.currentScript!.hausa_text}
								oninput={scheduleSave}
								placeholder="Hausa translation will appear here…"
								class="flex-1 min-h-48 lg:min-h-64 w-full bg-slate-900 border border-slate-600 rounded-lg px-3 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none"
							></textarea>

							<button
								onclick={() => generateVoice('hausa')}
								disabled={studioStore.isGenerating !== null}
								class="w-full bg-slate-700 hover:bg-slate-600 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm py-2 rounded-lg transition-colors flex items-center justify-center gap-2 transition-all duration-200 active:scale-95"
							>
								{#if studioStore.isGenerating !== 'hausa'}<span class="material-icons-outlined text-sm">record_voice_over</span>{/if}{studioStore.isGenerating === 'hausa' ? 'Generating…' : 'Generate Hausa Voice'}
							</button>

							{#if script.hausa_audio_url}
								<audio controls src={script.hausa_audio_url} class="w-full h-10"></audio>
								<button
									onclick={() => downloadAudio(script.hausa_audio_url!, `hausa_voiceover.mp3`)}
									class="text-center text-xs text-indigo-400 hover:text-indigo-300 flex items-center justify-center gap-1 w-full"
								><span class="material-icons-outlined text-sm align-middle">download</span> Download</button>
							{/if}
						</div>
					</div>

					<!-- Fulfulde column -->
					<div class="bg-slate-800 rounded-xl border border-slate-700 flex flex-col animate-fade-in" style="animation-delay:200ms">
						<div class="px-4 py-3 border-b border-slate-700 flex items-center justify-between">
							<h2 class="text-sm font-semibold text-white">Nigerian Fulfulde (fuv)</h2>
							<div class="flex items-center gap-2">
								<button
									onclick={() => copyToClipboard(studioStore.currentScript!.fulfulde_text ?? '', 'fulfulde')}
									class="text-slate-500 hover:text-slate-300 transition-colors"
									aria-label="Copy Fulfulde text"
								>
									<span class="material-icons-outlined text-base">{copiedColumn === 'fulfulde' ? 'check' : 'content_copy'}</span>
								</button>
								<div class="relative group">
									<span class="material-icons-outlined text-base text-slate-500 hover:text-blue-400 cursor-default transition-colors">info</span>
									<div class="absolute right-0 top-6 z-50 w-56 hidden group-hover:block bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-300 shadow-xl">
										Fulfulde uses a dedicated Nigerian speech model (mms-tts-ful). Your cloned voice is not used for this language.
									</div>
								</div>
							</div>
						</div>
						<div class="p-4 flex-1 flex flex-col gap-3">
							<textarea
								bind:value={studioStore.currentScript!.fulfulde_text}
								oninput={scheduleSave}
								placeholder="Fulfulde translation will appear here…"
								class="flex-1 min-h-48 lg:min-h-64 w-full bg-slate-900 border border-slate-600 rounded-lg px-3 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none"
							></textarea>

							<button
								onclick={() => generateVoice('fulfulde')}
								disabled={studioStore.isGenerating !== null}
								class="w-full bg-slate-700 hover:bg-slate-600 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm py-2 rounded-lg transition-colors flex items-center justify-center gap-2 transition-all duration-200 active:scale-95"
							>
								{#if studioStore.isGenerating !== 'fulfulde'}<span class="material-icons-outlined text-sm">record_voice_over</span>{/if}{studioStore.isGenerating === 'fulfulde' ? 'Generating…' : 'Generate Fulfulde Voice'}
							</button>

							{#if script.fulfulde_audio_url}
								<audio controls src={script.fulfulde_audio_url} class="w-full h-10"></audio>
								<button
									onclick={() => downloadAudio(script.fulfulde_audio_url!, `fulfulde_voiceover.wav`)}
									class="text-center text-xs text-indigo-400 hover:text-indigo-300 flex items-center justify-center gap-1 w-full"
								><span class="material-icons-outlined text-sm align-middle">download</span> Download</button>
							{/if}
						</div>
					</div>
				</div>
			{/if}
		</main>
	</div>
</div>
