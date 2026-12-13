/**
 * ElevenLabs TTS & Voice Cloning API wrapper.
 *
 * Replaces the original Sonex Labs integration.
 *
 * Base URL: https://api.elevenlabs.io
 * Docs: https://elevenlabs.io/docs/api-reference
 *
 * NOTE: If ElevenLabs changes their endpoint paths, update BASE_URL and
 * the path strings in cloneVoice() and generateSpeech() below.
 *
 * API key env var: SONEX_API_KEY (kept the same env var name so no
 * Vercel config changes are needed — just update the value to your
 * ElevenLabs API key from https://elevenlabs.io/app/settings/api-keys)
 */

const BASE_URL = 'https://api.elevenlabs.io';

/** Read API key at request time (not module load time) */
const apiKey = () => process.env.SONEX_API_KEY ?? '';

/**
 * Clones a voice from an audio sample using ElevenLabs Instant Voice Cloning.
 *
 * @param audioBuffer - Raw audio bytes (WAV or MP3, 10–15 seconds recommended)
 * @param voiceName   - Display name for the cloned voice
 * @returns The ElevenLabs voice_id string to use in subsequent TTS calls
 *
 * Endpoint: POST /v1/voices/add
 * Field name for audio files is `files` (not `audio` as in Sonex).
 * Response key is `voice_id`.
 */
export async function cloneVoice(audioBuffer: Buffer, voiceName: string): Promise<string> {
	const form = new FormData();
	const arrayBuf = audioBuffer.buffer.slice(
		audioBuffer.byteOffset,
		audioBuffer.byteOffset + audioBuffer.byteLength
	) as ArrayBuffer;
	const blob = new Blob([arrayBuf], { type: 'audio/wav' });

	// ElevenLabs uses `files` (plural) and `name` for IVC
	form.append('files', blob, 'sample.wav');
	form.append('name', voiceName);
	form.append('remove_background_noise', 'false');

	const response = await fetch(`${BASE_URL}/v1/voices/add`, {
		method: 'POST',
		headers: {
			'xi-api-key': apiKey()
			// Content-Type set automatically by fetch for FormData
		},
		body: form
	});

	if (!response.ok) {
		const errorText = await response.text();
		throw new Error(`ElevenLabs cloneVoice failed (${response.status}): ${errorText}`);
	}

	const data = (await response.json()) as { voice_id?: string };
	if (!data.voice_id) {
		throw new Error('ElevenLabs cloneVoice: no voice_id in response');
	}
	return data.voice_id;
}

/**
 * Generates speech audio from text using a cloned ElevenLabs voice.
 *
 * @param text         - The text to synthesize
 * @param voiceId      - ElevenLabs voice_id from cloneVoice()
 * @param languageCode - 'en' for English, 'ha' for Hausa
 * @returns MP3 audio as a Buffer
 *
 * Endpoint: POST /v1/text-to-speech/{voice_id}
 * Uses eleven_multilingual_v2 model which supports both English and Hausa.
 * Output format: mp3_44100_128 (default, works on free tier).
 *
 * NOTE: language_code is passed as ISO 639-1 ('en' or 'ha').
 * If ElevenLabs adds stricter language enforcement, adjust model_id here.
 */
export async function generateSpeech(
	text: string,
	voiceId: string,
	languageCode: 'en' | 'ha'
): Promise<Buffer> {
	const response = await fetch(`${BASE_URL}/v1/text-to-speech/${voiceId}?output_format=mp3_44100_128`, {
		method: 'POST',
		headers: {
			'xi-api-key': apiKey(),
			'Content-Type': 'application/json'
		},
		body: JSON.stringify({
			text,
			model_id: 'eleven_multilingual_v2',
			language_code: languageCode
		})
	});

	if (!response.ok) {
		const errorText = await response.text();
		throw new Error(`ElevenLabs generateSpeech failed (${response.status}): ${errorText}`);
	}

	const arrayBuffer = await response.arrayBuffer();
	return Buffer.from(arrayBuffer);
}
