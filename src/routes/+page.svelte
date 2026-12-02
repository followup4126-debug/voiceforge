<script lang="ts">
	import { goto } from '$app/navigation';

	let { data } = $props();

	$effect(() => {
		if (data.session) {
			goto('/studio');
		} else {
			goto('/login');
		}
	});
</script>

<div class="min-h-screen bg-slate-900 flex items-center justify-center">
	<div class="text-slate-400">Loading…</div>
</div>
