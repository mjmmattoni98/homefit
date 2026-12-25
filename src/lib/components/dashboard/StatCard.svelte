<script lang="ts">
	import Measure from '#lib/components/Measure.svelte';

	// One lead figure: its label, the figure in the condensed cut, then what it refers to. No box
	// and no icon. It renders a term and its details, so place several inside one `<dl>`.
	let { title, value, subtitle }: { title: string; value: string; subtitle?: string } = $props();
</script>

<div class="flex min-w-0 flex-col gap-1">
	<dt class="text-sm text-ink-3">{title}</dt>
	<dd>
		<Measure
			{value}
			class="text-4xl font-figure sm:text-5xl"
			unitClass="ml-[0.2em] text-[0.45em] font-medium text-ink-3"
		/>
	</dd>
	{#if subtitle}
		<dd class="truncate text-sm text-ink-3">{subtitle}</dd>
	{/if}
</div>
