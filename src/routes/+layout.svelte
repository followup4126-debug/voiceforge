<script lang="ts">
	import '../app.css';
	import { invalidate } from '$app/navigation';
	import { onMount } from 'svelte';
	import { createBrowserClient, isBrowser, createServerClient } from '@supabase/ssr';

	let { data, children } = $props();

	const supabase = $derived(
		isBrowser()
			? createBrowserClient(data.supabaseUrl, data.supabaseAnonKey)
			: createServerClient(data.supabaseUrl, data.supabaseAnonKey, {
					cookies: { getAll: () => [], setAll: () => {} }
				})
	);

	let session = $derived(data.session);

	onMount(() => {
		const { data: { subscription } } = supabase.auth.onAuthStateChange((_, newSession) => {
			if (newSession?.expires_at !== session?.expires_at) {
				invalidate('supabase:auth');
			}
		});
		return () => subscription.unsubscribe();
	});
</script>

{@render children()}
