<script lang="ts" module>
	export type ToastType = 'success' | 'error' | 'info' | 'warning';

	export interface Toast {
		id: number;
		message: string;
		type: ToastType;
	}

	let toasts: Toast[] = $state([]);
	let nextId = 0;

	export function addToast(message: string, type: ToastType = 'info') {
		const id = nextId++;
		toasts.push({ id, message, type });
		setTimeout(() => {
			const index = toasts.findIndex((t) => t.id === id);
			if (index !== -1) toasts.splice(index, 1);
		}, 4000);
	}
</script>

<!-- Toast container -->
<div class="fixed top-4 right-4 z-50 flex flex-col gap-2 w-80 pointer-events-none">
	{#each toasts as toast (toast.id)}
		<div
			class="pointer-events-auto flex items-start gap-3 rounded-lg px-4 py-3 shadow-lg text-sm font-medium transition-all
				{toast.type === 'success' ? 'bg-green-800 border border-green-600 text-green-100' : ''}
				{toast.type === 'error' ? 'bg-red-800 border border-red-600 text-red-100' : ''}
				{toast.type === 'info' ? 'bg-slate-700 border border-slate-500 text-slate-100' : ''}
				{toast.type === 'warning' ? 'bg-yellow-800 border border-yellow-600 text-yellow-100' : ''}"
		>
			<!-- Icon -->
			<span class="mt-0.5 shrink-0">
				{#if toast.type === 'success'}✓{/if}
				{#if toast.type === 'error'}✕{/if}
				{#if toast.type === 'info'}ℹ{/if}
				{#if toast.type === 'warning'}⚠{/if}
			</span>
			<span class="flex-1">{toast.message}</span>
			<button
				onclick={() => {
					const index = toasts.findIndex((t) => t.id === toast.id);
					if (index !== -1) toasts.splice(index, 1);
				}}
				class="shrink-0 opacity-70 hover:opacity-100 transition-opacity"
				aria-label="Dismiss"
			>✕</button>
		</div>
	{/each}
</div>
