/**
 * Sonex Labs TTS API wrapper.
 *
 * Base URL: https://api.sonex.ai
 * NOTE: If Sonex Labs changes their endpoint paths, update BASE_URL and
 * the path strings in cloneVoice() and generateSpeech() below.
 * Check https://docs.sonex.ai for the latest API reference.
 */

const SONEX_API_KEY = () => process.env.SONEX_API_KEY ?? '';

/** Base URL for the Sonex Labs API. Adjust if the endpoint changes. */
const BASE_URL = 'https://api.sonex.ai';

/**
 * Clones a voice from an audio sample.
 *
 * @param audioBuffer - Raw audio bytes (WAV or MP3, 10-15 seconds recommended)
 * @param voiceName - Display name for the cloned voice
 * @returns The Sonex voice_id string to use in subsequent TTS calls
 *
 * NOTE: The multipart field name `audio` and the response key `voice_id`
 * may need updating if Sonex changes their clone endpoint contract.
 */
export async function cloneVoice(audioBuffer: Buffer, voiceName: string): Promise<string> {
	const form = new FormData();
	// Ensure we have a plain ArrayBuffer for Blob compatibility in strict TypeScript
	const arrayBuf = audioBuffer.buffer.slice(audioBuffer.byteOffset, audioBuffer.byteOffset + audioBuffer.byteLength) as ArrayBuffer;
	const blob = new Blob([arrayBuf], { type: 'audio/wav' });
	form.append('audio', blob, 'sample.wav');
	form.append('name', voiceName);

	const response = await fetch(`${BASE_URL}/v1/voices/clone`, {
		method: 'POST',
		headers: {
			Authorization: `Bearer ${SONEX_API_KEY()}`
			// Content-Type is set automatically by fetch when using FormData
		},
		body: form
	});

	if (!response.ok) {
		const errorText = await response.text();
		throw new Error(`Sonex cloneVoice failed (${response.status}): ${errorText}`);
	}

	const data = (await response.json()) as { voice_id?: string; id?: string };
	// NOTE: Adjust the key if Sonex returns a different field name
	const voiceId = data.voice_id ?? data.id;
	if (!voiceId) {
		throw new Error('Sonex cloneVoice: no voice_id in response');
	}
	return voiceId;
}

/**
 * Generates speech audio from text using a cloned voice.
 *
 * @param text - The text to synthesize
 * @param voiceId - Sonex voice_id from cloneVoice()
 * @param languageCode - 'en' for English, 'ha' for Hausa
 * @returns MP3 audio as a Buffer
 *
 * NOTE: The request body keys (`text`, `voice_id`, `language`) and the
 * endpoint path `/v1/tts` may need updating if Sonex changes their API.
 */
export async function generateSpeech(
	text: string,
	voiceId: string,
	languageCode: 'en' | 'ha'
): Promise<Buffer> {
	const response = await fetch(`${BASE_URL}/v1/tts`, {
		method: 'POST',
		headers: {
			Authorization: `Bearer ${SONEX_API_KEY()}`,
			'Content-Type': 'application/json'
		},
		body: JSON.stringify({
			text,
			voice_id: voiceId,
			language: languageCode,
			format: 'mp3'
		})
	});

	if (!response.ok) {
		const errorText = await response.text();
		throw new Error(`Sonex generateSpeech failed (${response.status}): ${errorText}`);
	}

	const arrayBuffer = await response.arrayBuffer();
	return Buffer.from(arrayBuffer);
}
