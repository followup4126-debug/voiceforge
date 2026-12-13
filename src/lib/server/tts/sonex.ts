/**
 * Fish Audio TTS & Voice Cloning API wrapper.
 *
 * Replaces the original Sonex Labs / ElevenLabs integration.
 *
 * Base URL: https://api.fish.audio
 * Docs: https://docs.fish.audio
 * Free tier: s3-pro-free model, 8,000 credits/month, voice cloning included.
 *
 * API key env var: SONEX_API_KEY (kept the same env var name so no
 * Vercel config changes are needed — just update the value to your
 * Fish Audio API key from https://fish.audio/app/developers/get-started/)
 *
 * NOTE: If Fish Audio changes their endpoint paths, update BASE_URL and
 * the path strings in cloneVoice() and generateSpeech() below.
 */

const BASE_URL = 'https://api.fish.audio';

/** Read API key at request time (not module load time) */
const apiKey = () => process.env.SONEX_API_KEY ?? '';

/**
 * Clones a voice from an audio sample using Fish Audio's voice model API.
 *
 * @param audioBuffer - Raw audio bytes (WAV or MP3, 10–15 seconds recommended)
 * @param voiceName   - Display name for the cloned voice
 * @returns The Fish Audio model _id string to use in subsequent TTS calls
 *
 * Endpoint: POST /model (multipart/form-data)
 * Required fields: type=tts, title, train_mode=fast, voices (file)
 * Response key: _id (the voice/model ID)
 */
export async function cloneVoice(audioBuffer: Buffer, voiceName: string): Promise<string> {
	const form = new FormData();
	const arrayBuf = audioBuffer.buffer.slice(
		audioBuffer.byteOffset,
		audioBuffer.byteOffset + audioBuffer.byteLength
	) as ArrayBuffer;
	const blob = new Blob([arrayBuf], { type: 'audio/wav' });

	form.append('type', 'tts');
	form.append('title', voiceName);
	form.append('train_mode', 'fast');
	form.append('visibility', 'private');
	form.append('enhance_audio_quality', 'true');
	// Fish Audio uses `voices` (plural) for audio file uploads
	form.append('voices', blob, 'sample.wav');

	const response = await fetch(`${BASE_URL}/model`, {
		method: 'POST',
		headers: {
			Authorization: `Bearer ${apiKey()}`
			// Content-Type set automatically by fetch for FormData
		},
		body: form
	});

	if (!response.ok) {
		const errorText = await response.text();
		throw new Error(`Fish Audio cloneVoice failed (${response.status}): ${errorText}`);
	}

	const data = (await response.json()) as { _id?: string; state?: string };
	if (!data._id) {
		throw new Error('Fish Audio cloneVoice: no _id in response');
	}
	return data._id;
}

/**
 * Generates speech audio from text using a cloned Fish Audio voice.
 *
 * @param text         - The text to synthesize
 * @param voiceId      - Fish Audio model _id from cloneVoice()
 * @param languageCode - 'en' for English, 'ha' for Hausa (passed for future use;
 *                       Fish Audio's s3-pro-free model is multilingual)
 * @returns MP3 audio as a Buffer
 *
 * Endpoint: POST /v1/tts
 * Uses s3-pro-free model (free tier). Switch to s3-pro for paid tier.
 * The model header controls which model is used.
 *
 * NOTE: languageCode is accepted for API compatibility but Fish Audio
 * auto-detects language from text. If explicit language control is
 * needed in future, add a "language" field to the JSON body.
 */
export async function generateSpeech(
	text: string,
	voiceId: string,
	languageCode: 'en' | 'ha'
): Promise<Buffer> {
	// languageCode accepted for interface compatibility; Fish Audio auto-detects
	void languageCode;

	const response = await fetch(`${BASE_URL}/v1/tts`, {
		method: 'POST',
		headers: {
			Authorization: `Bearer ${apiKey()}`,
			'Content-Type': 'application/json',
			model: 's3-pro-free' // switch to 's3-pro' for paid tier
		},
		body: JSON.stringify({
			text,
			reference_id: voiceId,
			format: 'mp3',
			mp3_bitrate: 128
		})
	});

	if (!response.ok) {
		const errorText = await response.text();
		throw new Error(`Fish Audio generateSpeech failed (${response.status}): ${errorText}`);
	}

	const arrayBuffer = await response.arrayBuffer();
	return Buffer.from(arrayBuffer);
}
