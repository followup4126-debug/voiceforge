import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { supabaseAdmin } from '$lib/server/supabase';
import { cloneVoice } from '$lib/server/tts/sonex';

export const POST: RequestHandler = async ({ request, locals }) => {
	const { session, user } = await locals.safeGetSession();
	if (!session || !user) {
		throw error(401, 'Unauthorized');
	}

	const formData = await request.formData();
	const audioFile = formData.get('audio') as File | null;
	const voiceName = (formData.get('voiceName') as string | null)?.trim();

	if (!audioFile || audioFile.size === 0) {
		throw error(400, 'audio file is required');
	}
	if (!voiceName) {
		throw error(400, 'voiceName is required');
	}

	// Convert File to Buffer
	const arrayBuffer = await audioFile.arrayBuffer();
	const audioBuffer = Buffer.from(arrayBuffer);

	// Upload sample to Supabase Storage
	const storagePath = `${user.id}/${Date.now()}.wav`;
	const { error: uploadError } = await supabaseAdmin.storage
		.from('voice-samples')
		.upload(storagePath, audioBuffer, {
			contentType: audioFile.type || 'audio/wav',
			upsert: false
		});

	if (uploadError) {
		throw error(500, `Storage upload failed: ${uploadError.message}`);
	}

	// Clone voice via Sonex Labs
	let sonexVoiceId: string;
	try {
		sonexVoiceId = await cloneVoice(audioBuffer, voiceName);
	} catch (err) {
		// Clean up uploaded file on clone failure
		await supabaseAdmin.storage.from('voice-samples').remove([storagePath]);
		throw error(502, `Voice cloning failed: ${err instanceof Error ? err.message : String(err)}`);
	}

	// Save to database
	const { data: voiceRow, error: dbError } = await supabaseAdmin
		.from('user_voices')
		.insert({
			user_id: user.id,
			name: voiceName,
			sample_storage_path: storagePath,
			sonex_voice_id: sonexVoiceId
		})
		.select()
		.single();

	if (dbError) {
		throw error(500, `Database insert failed: ${dbError.message}`);
	}

	return json({
		voiceId: voiceRow.id,
		sonexVoiceId,
		storageUrl: storagePath
	});
};
