/**
 * Studio state store using Svelte 5 runes.
 * All reactive state lives here and is shared across studio components.
 */

export interface Script {
	id: string;
	user_id: string;
	title: string;
	english_text: string;
	hausa_text: string;
	fulfulde_text: string;
	english_audio_url: string | null;
	hausa_audio_url: string | null;
	fulfulde_audio_url: string | null;
	updated_at: string;
}

export interface Voice {
	id: string;
	user_id: string;
	name: string;
	sample_storage_path: string;
	sonex_voice_id: string | null;
	created_at: string;
}

class StudioStore {
	/** Currently open/editing script */
	currentScript: Script | null = $state(null);

	/** All scripts for the sidebar */
	scripts: Script[] = $state([]);

	/** All cloned voice profiles */
	voices: Voice[] = $state([]);

	/** ID of the voice selected for English/Hausa generation */
	activeVoiceId: string | null = $state(null);

	/** Whether a translation request is in flight */
	isTranslating: boolean = $state(false);

	/** Which language is currently generating audio (or null) */
	isGenerating: 'english' | 'hausa' | 'fulfulde' | 'all' | null = $state(null);

	/** Which AI provider handled the last translation */
	lastProvider: 'gemini' | 'groq' | null = $state(null);

	/** Whether the sidebar is visible (mobile toggle) */
	sidebarOpen: boolean = $state(true);

	get activeVoice(): Voice | null {
		if (!this.activeVoiceId) return null;
		return this.voices.find((v) => v.id === this.activeVoiceId) ?? null;
	}
}

export const studioStore = new StudioStore();
