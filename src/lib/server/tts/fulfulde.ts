/**
 * Fulfulde TTS via a self-hosted Render service running facebook/mms-tts-ful
 * (ISO 639-3 "ful" = Fulah/Fulfulde — public model, no HF token required).
 *
 * The service runs Gradio 5.x which uses the /gradio_api/call/<api_name>
 * queue-based API. The endpoint name is "synthesize" (set via api_name in app.py).
 *
 * API shape confirmed from /gradio_api/info:
 *   POST /gradio_api/call/synthesize  { data: [text] }  → { event_id }
 *   GET  /gradio_api/call/synthesize/<event_id>          → SSE stream
 *   SSE "complete" event data contains [{ path, url }]
 *
 * NOTE: If the Gradio API version or endpoint paths change, update
 * CALL_PATH below and adjust parseSSE() to match the new response shape.
 */

const HF_FULFULDE_SPACE_URL = () => process.env.HF_FULFULDE_SPACE_URL ?? '';
const HF_TOKEN = () => process.env.HF_TOKEN ?? '';

/** Gradio 5.x queue/call endpoint */
const CALL_PATH = '/gradio_api/call/synthesize';

const MAX_RETRIES = 3;
const RETRY_DELAY_MS = 5000;

/** Regex to strip [stage directions] before TTS */
const STAGE_DIRECTION_RE = /\[.*?\]/g;

function sleep(ms: number) {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

function buildHeaders(): Record<string, string> {
	const headers: Record<string, string> = { 'Content-Type': 'application/json' };
	const token = HF_TOKEN();
	if (token) headers['Authorization'] = `Bearer ${token}`;
	return headers;
}

/**
 * Parse a Gradio 5.x SSE stream body and extract the audio file URL.
 * The stream emits events like:
 *   event: generating
 *   data: null
 *
 *   event: complete
 *   data: [{"path":"...","url":"https://...","mime_type":"audio/wav",...}]
 */
function parseSSEForAudioUrl(sseBody: string, baseUrl: string): string {
	const lines = sseBody.split('\n');
	let currentEvent = '';

	for (let i = 0; i < lines.length; i++) {
		const line = lines[i].trim();
		if (line.startsWith('event:')) {
			currentEvent = line.slice(6).trim();
		} else if (line.startsWith('data:') && currentEvent === 'complete') {
			const raw = line.slice(5).trim();
			try {
				const payload = JSON.parse(raw) as Array<{
					path?: string;
					url?: string;
					mime_type?: string;
				}>;
				const item = payload[0];
				if (!item) continue;
				// Prefer the full URL if present, otherwise build from path
				if (item.url) return item.url;
				if (item.path) return `${baseUrl}/gradio_api/file=${item.path}`;
			} catch {
				// Not valid JSON, skip
			}
		} else if (line.startsWith('data:') && currentEvent === 'error') {
			throw new Error(`Gradio returned error: ${line.slice(5).trim()}`);
		}
	}
	throw new Error('Gradio SSE: could not find complete event with audio URL');
}

/**
 * Call the Gradio 5.x /gradio_api/call/synthesize endpoint.
 * Returns the URL of the generated WAV file.
 */
async function callGradio5(text: string): Promise<string> {
	const baseUrl = HF_FULFULDE_SPACE_URL();

	// Step 1: submit the job
	const submitResponse = await fetch(`${baseUrl}${CALL_PATH}`, {
		method: 'POST',
		headers: buildHeaders(),
		body: JSON.stringify({ data: [text] })
	});

	if (!submitResponse.ok) {
		throw new Error(`Gradio submit failed (${submitResponse.status}): ${await submitResponse.text()}`);
	}

	const { event_id } = (await submitResponse.json()) as { event_id?: string };
	if (!event_id) throw new Error('Gradio: no event_id returned from submit');

	// Step 2: poll the SSE stream for the result
	const pollResponse = await fetch(`${baseUrl}${CALL_PATH}/${event_id}`, {
		headers: buildHeaders()
	});

	if (!pollResponse.ok) {
		throw new Error(`Gradio poll failed (${pollResponse.status}): ${await pollResponse.text()}`);
	}

	const sseBody = await pollResponse.text();
	return parseSSEForAudioUrl(sseBody, baseUrl);
}

/**
 * Synthesizes Fulfulde speech via the Render-hosted Gradio service.
 *
 * Strips [stage directions] before sending to TTS.
 * Retries up to 3 times with 5s delay to handle service cold-starts.
 *
 * @param text - Fulfulde text to synthesize
 * @returns WAV audio as a Buffer
 */
export async function synthesizeFulfulde(text: string): Promise<Buffer> {
	const cleanText = text.replace(STAGE_DIRECTION_RE, '').trim();

	let lastError: Error | null = null;

	for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
		try {
			const audioUrl = await callGradio5(cleanText);

			// Fetch the audio file and return as Buffer
			const headers = buildHeaders();
			// Remove Content-Type for the file fetch (it's a GET)
			delete headers['Content-Type'];
			const audioResponse = await fetch(audioUrl, { headers });
			if (!audioResponse.ok) {
				throw new Error(`Failed to fetch audio file (${audioResponse.status})`);
			}
			const arrayBuffer = await audioResponse.arrayBuffer();
			return Buffer.from(arrayBuffer);
		} catch (err) {
			lastError = err instanceof Error ? err : new Error(String(err));
			console.warn(`synthesizeFulfulde attempt ${attempt}/${MAX_RETRIES} failed: ${lastError.message}`);
			if (attempt < MAX_RETRIES) await sleep(RETRY_DELAY_MS);
		}
	}

	throw new Error(`synthesizeFulfulde failed after ${MAX_RETRIES} attempts: ${lastError?.message}`);
}
