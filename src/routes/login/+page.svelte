<script lang="ts">
	import { goto } from '$app/navigation';
	import { PUBLIC_SUPABASE_URL, PUBLIC_SUPABASE_ANON_KEY } from '$env/static/public';
	import { createBrowserClient } from '@supabase/ssr';

	const supabase = createBrowserClient(PUBLIC_SUPABASE_URL, PUBLIC_SUPABASE_ANON_KEY);

	type AuthMode = 'signin' | 'signup' | 'magic';
	let mode: AuthMode = $state('signin');
	let email = $state('');
	let password = $state('');
	let loading = $state(false);
	let errorMsg = $state('');
	let successMsg = $state('');

	async function handleSignIn() {
		loading = true;
		errorMsg = '';
		const { error } = await supabase.auth.signInWithPassword({ email, password });
		loading = false;
		if (error) {
			errorMsg = error.message;
		} else {
			goto('/studio');
		}
	}

	async function handleSignUp() {
		loading = true;
		errorMsg = '';
		const { error } = await supabase.auth.signUp({ email, password });
		loading = false;
		if (error) {
			errorMsg = error.message;
		} else {
			successMsg = 'Check your email to confirm your account.';
		}
	}

	async function handleMagicLink() {
		loading = true;
		errorMsg = '';
		const { error } = await supabase.auth.signInWithOtp({ email });
		loading = false;
		if (error) {
			errorMsg = error.message;
		} else {
			successMsg = 'Magic link sent — check your email.';
		}
	}

	function handleSubmit(e: SubmitEvent) {
		e.preventDefault();
		if (mode === 'signin') handleSignIn();
		else if (mode === 'signup') handleSignUp();
		else handleMagicLink();
	}
</script>

<svelte:head>
	<title>VoiceForge — Sign In</title>
</svelte:head>

<div class="min-h-screen bg-slate-900 flex items-center justify-center px-4">
	<div class="w-full max-w-md">
		<!-- Logo / Title -->
		<div class="text-center mb-8">
			<h1 class="text-3xl font-bold text-white">VoiceForge</h1>
			<p class="text-slate-400 mt-2">Multilingual script translation & voice-over studio</p>
		</div>

		<div class="bg-slate-800 rounded-xl border border-slate-700 p-8 shadow-xl">
			<!-- Mode Tabs -->
			<div class="flex rounded-lg bg-slate-900 p-1 mb-6 gap-1">
				<button
					class="flex-1 py-2 px-3 rounded-md text-sm font-medium transition-colors {mode === 'signin' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'}"
					onclick={() => { mode = 'signin'; errorMsg = ''; successMsg = ''; }}
				>
					Sign In
				</button>
				<button
					class="flex-1 py-2 px-3 rounded-md text-sm font-medium transition-colors {mode === 'signup' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'}"
					onclick={() => { mode = 'signup'; errorMsg = ''; successMsg = ''; }}
				>
					Sign Up
				</button>
				<button
					class="flex-1 py-2 px-3 rounded-md text-sm font-medium transition-colors {mode === 'magic' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'}"
					onclick={() => { mode = 'magic'; errorMsg = ''; successMsg = ''; }}
				>
					Magic Link
				</button>
			</div>

			<form onsubmit={handleSubmit} class="space-y-4">
				<div>
					<label for="email" class="block text-sm font-medium text-slate-300 mb-1">Email</label>
					<input
						id="email"
						type="email"
						bind:value={email}
						required
						placeholder="you@example.com"
						class="w-full bg-slate-900 border border-slate-600 rounded-lg px-3 py-2 text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
					/>
				</div>

				{#if mode !== 'magic'}
					<div>
						<label for="password" class="block text-sm font-medium text-slate-300 mb-1">Password</label>
						<input
							id="password"
							type="password"
							bind:value={password}
							required
							placeholder="••••••••"
							minlength="6"
							class="w-full bg-slate-900 border border-slate-600 rounded-lg px-3 py-2 text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
						/>
					</div>
				{/if}

				{#if errorMsg}
					<div class="bg-red-900/50 border border-red-700 rounded-lg px-3 py-2 text-red-300 text-sm">
						{errorMsg}
					</div>
				{/if}

				{#if successMsg}
					<div class="bg-green-900/50 border border-green-700 rounded-lg px-3 py-2 text-green-300 text-sm">
						{successMsg}
					</div>
				{/if}

				<button
					type="submit"
					disabled={loading}
					class="w-full bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold py-2.5 rounded-lg transition-colors"
				>
					{#if loading}
						<span class="inline-flex items-center gap-2">
							<svg class="animate-spin h-4 w-4" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
								<circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
								<path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
							</svg>
							Working…
						</span>
					{:else if mode === 'signin'}
						Sign In
					{:else if mode === 'signup'}
						Create Account
					{:else}
						Send Magic Link
					{/if}
				</button>
			</form>
		</div>
	</div>
</div>
