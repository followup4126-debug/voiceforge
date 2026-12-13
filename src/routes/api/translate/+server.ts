import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

const GEMINI_API_KEY = () => process.env.GEMINI_API_KEY ?? '';
const GROQ_API_KEY = () => process.env.GROQ_API_KEY ?? '';

const GEMINI_URL =
	'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent';
const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
const GROQ_MODEL = 'openai/gpt-oss-20b';

/** Maximum chars per chunk sent to the LLM */
const CHUNK_SIZE = 3000;

/** Split a script into chunks of at most CHUNK_SIZE chars, breaking on double newlines */
function chunkScript(text: string): string[] {
	const paragraphs = text.split(/\n\n+/);
	const chunks: string[] = [];
	let current = '';

	for (const para of paragraphs) {
		const candidate = current ? `${current}\n\n${para}` : para;
		if (candidate.length <= CHUNK_SIZE) {
			current = candidate;
		} else {
			if (current) chunks.push(current);
			// If a single paragraph exceeds the limit, split it hard
			if (para.length > CHUNK_SIZE) {
				const sub = para.match(/.{1,3000}/gs) ?? [para];
				for (const s of sub) chunks.push(s);
				current = '';
			} else {
				current = para;
			}
		}
	}
	if (current) chunks.push(current);
	return chunks;
}

function buildPrompt(text: string): string {
	return `You are a professional translator specializing in Nigerian languages.

Translate the following English script into:
1. Standard Nigerian Hausa (spoken, natural, appropriate for broadcast)
2. Nigerian Fulfulde (Adamawa/Sokoto-Gombe variety, ISO code fuv, Latin script)

Rules:
- Keep character cues (e.g. "AMINA:", "NARRATOR:") exactly as they appear — do NOT translate them.
- Keep [stage directions] in square brackets exactly as they appear — do NOT translate them.
- Do NOT add commentary or explanations.
- Return ONLY valid JSON with exactly two keys: "hausa" and "fulfulde".

Script to translate:
${text}`;
}

interface TranslationResult {
	hausa: string;
	fulfulde: string;
}

async function callGemini(text: string): Promise<TranslationResult> {
	// Retry once on 503 (temporary unavailability)
	for (let attempt = 1; attempt <= 2; attempt++) {
		const response = await fetch(`${GEMINI_URL}?key=${GEMINI_API_KEY()}`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({
				contents: [{ parts: [{ text: buildPrompt(text) }] }],
				generationConfig: { responseMimeType: 'application/json' }
			})
		});

		if (response.status === 503 && attempt === 1) {
			await new Promise(r => setTimeout(r, 2000));
			continue;
		}
		if (response.status === 429 || response.status >= 500) {
			throw new Error(`gemini_${response.status}`);
		}
		if (!response.ok) {
			throw new Error(`Gemini error ${response.status}: ${await response.text()}`);
		}

		const data = (await response.json()) as {
			candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
		};
		const raw = data.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
		return JSON.parse(raw) as TranslationResult;
	}
	throw new Error('gemini_503');
}

async function callGroq(text: string): Promise<TranslationResult> {
	const response = await fetch(GROQ_URL, {
		method: 'POST',
		headers: {
			'Content-Type': 'application/json',
			Authorization: `Bearer ${GROQ_API_KEY()}`
		},
		body: JSON.stringify({
			model: GROQ_MODEL,
			messages: [{ role: 'user', content: buildPrompt(text) }],
			response_format: { type: 'json_object' }
		})
	});

	if (!response.ok) {
		throw new Error(`Groq error ${response.status}: ${await response.text()}`);
	}

	const data = (await response.json()) as {
		choices?: Array<{ message?: { content?: string } }>;
	};
	const raw = data.choices?.[0]?.message?.content ?? '';
	return JSON.parse(raw) as TranslationResult;
}

async function translateChunk(
	text: string
): Promise<{ result: TranslationResult; provider: 'gemini' | 'groq' }> {
	let geminiError = '';
	try {
		const result = await callGemini(text);
		return { result, provider: 'gemini' };
	} catch (err) {
		geminiError = err instanceof Error ? err.message : String(err);
		console.error('Gemini failed, trying Groq fallback:', geminiError);
	}
	try {
		const result = await callGroq(text);
		return { result, provider: 'groq' };
	} catch (err) {
		const groqError = err instanceof Error ? err.message : String(err);
		throw new Error(`Both providers failed. Gemini: ${geminiError} | Groq: ${groqError}`);
	}
}

export const POST: RequestHandler = async ({ request, locals }) => {
	const { session } = await locals.safeGetSession();
	if (!session) {
		throw error(401, 'Unauthorized');
	}

	const body = (await request.json()) as { scriptText?: string };
	if (!body.scriptText?.trim()) {
		throw error(400, 'scriptText is required');
	}

	const chunks = chunkScript(body.scriptText);
	const hausaParts: string[] = [];
	const fulfuldeParts: string[] = [];
	let provider: 'gemini' | 'groq' = 'gemini';

	try {
		for (const chunk of chunks) {
			const { result, provider: p } = await translateChunk(chunk);
			hausaParts.push(result.hausa);
			fulfuldeParts.push(result.fulfulde);
			if (p === 'groq') provider = 'groq';
		}
	} catch (err) {
		const msg = err instanceof Error ? err.message : String(err);
		console.error('Translation failed:', msg);
		throw error(500, msg);
	}

	return json({
		hausa: hausaParts.join('\n\n'),
		fulfulde: fulfuldeParts.join('\n\n'),
		provider
	});
};
