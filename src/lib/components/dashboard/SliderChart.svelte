<script lang="ts" generics="T">
	import type { Snippet } from 'svelte';
	import type { ChartCursor } from '#lib/chart-cursor.svelte.js';
	import { cn } from '#lib/utils.js';

	let {
		cursor,
		label,
		valueText,
		height,
		class: className,
		children,
		readout
	}: {
		cursor: ChartCursor<T>;
		label: string;
		/** What a screen reader announces for the inspected point. */
		valueText: string;
		height: number;
		class?: string;
		/** The SVG contents, drawn once the width is known. */
		children: Snippet;
		readout: Snippet<[T]>;
	} = $props();
</script>

<!-- A slider over the points, so keyboard and screen reader users can inspect them too. -->
<div
	class={cn(
		'relative focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-focus',
		className
	)}
	bind:clientWidth={cursor.width}
	role="slider"
	aria-label={label}
	aria-valuemin={0}
	aria-valuemax={Math.max(0, cursor.last)}
	aria-valuenow={cursor.active ?? cursor.last}
	aria-valuetext={valueText}
	tabindex="0"
	onkeydown={cursor.onkeydown}
	onfocus={cursor.onfocus}
	onblur={cursor.onblur}
>
	<svg
		width={cursor.width || undefined}
		{height}
		class="block w-full touch-pan-y select-none"
		aria-hidden="true"
		onpointermove={cursor.onpointer}
		onpointerdown={cursor.onpointer}
		onpointerleave={cursor.onpointerleave}
	>
		{#if cursor.width > 0}
			{@render children()}
		{/if}
	</svg>

	{#if cursor.activePoint !== null}
		{@render readout(cursor.activePoint)}
	{/if}
</div>
