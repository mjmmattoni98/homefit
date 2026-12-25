<script lang="ts">
	import type { Snippet } from 'svelte';
	import Measure from '#lib/components/Measure.svelte';
	import { cn } from '#lib/utils.js';

	// One lead figure: its label, the figure in the condensed cut, then what it refers to. No box
	// and no icon. It renders a term and its details, so place several inside one `<dl>`.
	let {
		title,
		value,
		subtitle,
		size = 'lg',
		night = false,
		children
	}: {
		title: string;
		value: string;
		subtitle?: string | null;
		size?: 'sm' | 'md' | 'lg';
		/** True on the night field. */
		night?: boolean;
		/** Further details between the figure and the subtitle, as `<dd>`s. */
		children?: Snippet;
	} = $props();

	const SIZES = {
		sm: 'text-3xl font-figure sm:text-4xl',
		md: 'text-4xl font-figure',
		lg: 'text-4xl font-figure sm:text-5xl'
	};
	const muted = $derived(night ? 'text-moon-2' : 'text-ink-3');
</script>

<div class="flex min-w-0 flex-col gap-1">
	<dt class="text-sm {muted}">{title}</dt>
	<dd>
		<Measure {value} class={SIZES[size]} unitClass="ml-[0.2em] text-[0.45em] font-medium {muted}" />
	</dd>
	{@render children?.()}
	{#if subtitle}
		<dd class={cn('text-sm', size === 'lg' && 'truncate', muted)}>{subtitle}</dd>
	{/if}
</div>
