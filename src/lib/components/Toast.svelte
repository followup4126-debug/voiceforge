<script lang="ts" module>
	export type ToastType = 'success' | 'error' | 'info' | 'warning';

	export interface Toast {
		id: number;
		message: string;
		type: ToastType;
		exiting?: boolean;
	}

	let toasts: Toast[] = $state([]);
	let nextId = 0;

	export function addToast(message: string, type: ToastType = 'info') {
		const id = nextId++;
		toasts.push({ id, message, type, exiting: false });
		setTimeout(() => dismissToast(id), 4000);
	}

	function dismissToast(id: number) {
		const t = toasts.find((x) => x.id === id);
		if (!t) return;
		t.exiting = true;
		setTimeout(() => {
			const index = toasts.findIndex((x) => x.id === id);
			if (index !== -1) toasts.splice(index, 1);
		}, 300);
	}
</script>

<!-- Toast container -->
<div class="fixed top-4 right-4 z-50 flex flex-col gap-2 w-80 pointer-events-none">
	{#each toasts as toast (toast.id)}
		<div
			class="pointer-events-auto flex items-start gap-3 rounded-lg px-4 py-3 shadow-lg text-sm font-medium
				{toast.exiting ? 'animate-slide-out' : 'animate-slide-in'}
				{toast.type === 'success' ? 'bg-green-800 border border-green-600 text-green-100' : ''}
				{toast.type === 'error' ? 'bg-red-800 border border-red-600 text-red-100' : ''}
				{toast.type === 'info' ? 'bg-slate-700 border border-slate-500 text-slate-100' : ''}
				{toast.type === 'warning' ? 'bg-yellow-800 border border-yellow-600 text-yellow-100' : ''}"
		>
			<!-- Icon -->
			<span class="material-icons-outlined mt-0.5 shrink-0 text-base">
				{#if toast.type === 'success'}check_circle{/if}
				{#if toast.type === 'error'}error{/if}
				{#if toast.type === 'info'}info{/if}
				{#if toast.type === 'warning'}warning{/if}
			</span>
			<span class="flex-1">{toast.message}</span>
			<button
				onclick={() => dismissToast(toast.id)}
				class="shrink-0 opacity-70 hover:opacity-100 transition-opacity"
				aria-label="Dismiss"
			><span class="material-icons-outlined text-base">close</span></button>
		</div>
	{/each}
</div>
