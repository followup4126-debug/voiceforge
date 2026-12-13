import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { supabaseAdmin } from '$lib/server/supabase';
import { generateSpeech } from '$lib/server/tts/sonex';
import { synthesizeFulfulde } from '$lib/server/tts/fulfulde';

/** Regex to strip [stage directions] before TTS */
const STAGE_DIRECTION_RE = /\[.*?\]/g;

export const POST: RequestHandler = async ({ request, locals }) => {
	const { session, user } = await locals.safeGetSession();
	if (!session || !user) {
		throw error(401, 'Unauthorized');
	}

	const body = (await request.json()) as {
		scriptId?: string;
		language?: 'english' | 'hausa' | 'fulfulde';
		text?: string;
		sonexVoiceId?: string;
	};

	if (!body.scriptId?.trim()) throw error(400, 'scriptId is required');
	if (!body.language) throw error(400, 'language is required');
	if (!body.text?.trim()) throw error(400, 'text is required');

	// Strip stage directions before sending to TTS
	const cleanText = body.text.replace(STAGE_DIRECTION_RE, '').trim();

	let audioBuffer: Buffer;
	let ext: 'mp3' | 'wav';

	try {
		if (body.language === 'english' || body.language === 'hausa') {
			if (!body.sonexVoiceId?.trim()) {
				throw error(400, 'sonexVoiceId is required for English and Hausa voice generation');
			}
			const langCode = body.language === 'english' ? 'en' : 'ha';
			audioBuffer = await generateSpeech(cleanText, body.sonexVoiceId, langCode);
			ext = 'mp3';
		} else {
			// fulfulde
			audioBuffer = await synthesizeFulfulde(cleanText);
			ext = 'wav';
		}
	} catch (err) {
		const msg = err instanceof Error ? err.message : String(err);
		console.error(`Voice generation failed for ${body.language}:`, msg);
		throw error(502, msg);
	}

	// Upload to Supabase Storage
	const storagePath = `${user.id}/${body.scriptId}_${body.language}.${ext}`;
	const contentType = ext === 'mp3' ? 'audio/mpeg' : 'audio/wav';

	const { error: uploadError } = await supabaseAdmin.storage
		.from('voiceovers')
		.upload(storagePath, audioBuffer, {
			contentType,
			upsert: true
		});

	if (uploadError) {
		throw error(500, `Storage upload failed: ${uploadError.message}`);
	}

	// Get the public URL
	const { data: urlData } = supabaseAdmin.storage.from('voiceovers').getPublicUrl(storagePath);
	const audioUrl = urlData.publicUrl;

	// Update the scripts table
	const audioUrlColumn = `${body.language}_audio_url`;
	const { error: dbError } = await supabaseAdmin
		.from('scripts')
		.update({ [audioUrlColumn]: audioUrl })
		.eq('id', body.scriptId)
		.eq('user_id', user.id);

	if (dbError) {
		throw error(500, `Database update failed: ${dbError.message}`);
	}

	return json({ audioUrl });
};
