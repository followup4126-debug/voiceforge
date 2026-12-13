/**
 * Fulfulde TTS via a self-hosted service running facebook/mms-tts-ful
 * (ISO 639-3 "ful" = Fulah/Fulfulde — public model, no HF token required).
 *
 * The Space exposes a Gradio interface. This module supports both:
 *   - Gradio 3.x: POST /api/predict with { data: [text], fn_index: 0 }
 *   - Gradio 4.x: POST /call/synthesize then GET /call/synthesize/{event_id}
 *
 * NOTE: If the Gradio API version or endpoint paths change, update
 * PREDICT_PATH and CALL_PATH below, and adjust the response parsing
 * in callGradio3() and callGradio4().
 */

import { HF_FULFULDE_SPACE_URL } from '$env/static/private';

// HF_TOKEN is optional (only needed for private HF Spaces).
// Read from process.env so the build does not fail when it is unset.
const HF_TOKEN = process.env.HF_TOKEN ?? '';

/** Gradio 3.x predict endpoint */
const PREDICT_PATH = '/api/predict';

/** Gradio 4.x queue/call endpoint */
const CALL_PATH = '/call/synthesize';

const MAX_RETRIES = 3;
const RETRY_DELAY_MS = 5000;

/** Regex to strip [stage directions] before TTS */
const STAGE_DIRECTION_RE = /\[.*?\]/g;

function sleep(ms: number) {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

function buildHeaders(): Record<string, string> {
	const headers: Record<string, string> = { 'Content-Type': 'application/json' };
	if (HF_TOKEN) {
		headers['Authorization'] = `Bearer ${HF_TOKEN}`;
	}
	return headers;
}

/**
 * Gradio 3.x /api/predict approach.
 * Returns the URL of the generated WAV file from the Space.
 */
async function callGradio3(text: string): Promise<string> {
	const url = `${HF_FULFULDE_SPACE_URL}${PREDICT_PATH}`;
	const response = await fetch(url, {
		method: 'POST',
		headers: buildHeaders(),
		body: JSON.stringify({ data: [text], fn_index: 0 })
	});

	if (!response.ok) {
		throw new Error(`Gradio predict failed (${response.status}): ${await response.text()}`);
	}

	// NOTE: Gradio 3.x returns { data: [{ name: "...", url: "..." }] } for Audio outputs
	// Adjust the key path if the Space's Gradio version returns a different shape.
	const json = (await response.json()) as { data?: Array<{ name?: string; url?: string } | string> };
	const item = json.data?.[0];
	if (!item) throw new Error('Gradio predict: empty data array in response');

	if (typeof item === 'string') return item;
	if (typeof item === 'object' && item.url) return item.url;
	if (typeof item === 'object' && item.name) {
		return `${HF_FULFULDE_SPACE_URL}/file=${item.name}`;
	}
	throw new Error('Gradio predict: cannot extract audio URL from response');
}

/**
 * Gradio 4.x /call/synthesize approach (queue-based).
 * Posts the input, then polls the event stream for the result URL.
 */
async function callGradio4(text: string): Promise<string> {
	const submitUrl = `${HF_FULFULDE_SPACE_URL}${CALL_PATH}`;
	const submitResponse = await fetch(submitUrl, {
		method: 'POST',
		headers: buildHeaders(),
		body: JSON.stringify({ data: [text] })
	});

	if (!submitResponse.ok) {
		throw new Error(`Gradio 4.x submit failed (${submitResponse.status}): ${await submitResponse.text()}`);
	}

	const { event_id } = (await submitResponse.json()) as { event_id?: string };
	if (!event_id) throw new Error('Gradio 4.x: no event_id returned');

	// Poll the event stream
	const pollUrl = `${HF_FULFULDE_SPACE_URL}${CALL_PATH}/${event_id}`;
	const pollResponse = await fetch(pollUrl, { headers: buildHeaders() });

	if (!pollResponse.ok) {
		throw new Error(`Gradio 4.x poll failed (${pollResponse.status})`);
	}

	const text_body = await pollResponse.text();
	// Parse SSE: look for "data: " lines containing JSON with output
	const lines = text_body.split('\n');
	for (const line of lines) {
		if (line.startsWith('data: ')) {
			try {
				const payload = JSON.parse(line.slice(6)) as {
					output?: { data?: Array<{ url?: string; name?: string } | string> };
				};
				const item = payload.output?.data?.[0];
				if (!item) continue;
				if (typeof item === 'string') return item;
				if (typeof item === 'object' && item.url) return item.url;
				if (typeof item === 'object' && item.name) {
					return `${HF_FULFULDE_SPACE_URL}/file=${item.name}`;
				}
			} catch {
				// Not a JSON data line, continue
			}
		}
	}
	throw new Error('Gradio 4.x: could not parse audio URL from event stream');
}

/**
 * Synthesizes Fulfulde speech via the Hugging Face Space.
 *
 * Strips [stage directions] before sending to TTS.
 * Retries up to 3 times with 5s delay to handle HF Space cold-starts.
 *
 * @param text - Fulfulde text to synthesize
 * @returns WAV audio as a Buffer
 */
export async function synthesizeFulfulde(text: string): Promise<Buffer> {
	const cleanText = text.replace(STAGE_DIRECTION_RE, '').trim();

	let lastError: Error | null = null;

	for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
		try {
			// Try Gradio 4.x first, fall back to Gradio 3.x
			let audioUrl: string;
			try {
				audioUrl = await callGradio4(cleanText);
			} catch {
				audioUrl = await callGradio3(cleanText);
			}

			// Fetch the audio file and return as Buffer
			const audioResponse = await fetch(audioUrl, { headers: buildHeaders() });
			if (!audioResponse.ok) {
				throw new Error(`Failed to fetch audio file (${audioResponse.status})`);
			}
			const arrayBuffer = await audioResponse.arrayBuffer();
			return Buffer.from(arrayBuffer);
		} catch (err) {
			lastError = err instanceof Error ? err : new Error(String(err));
			console.warn(`synthesizeFulfulde attempt ${attempt}/${MAX_RETRIES} failed: ${lastError.message}`);
			if (attempt < MAX_RETRIES) {
				await sleep(RETRY_DELAY_MS);
			}
		}
	}

	throw new Error(`synthesizeFulfulde failed after ${MAX_RETRIES} attempts: ${lastError?.message}`);
}
