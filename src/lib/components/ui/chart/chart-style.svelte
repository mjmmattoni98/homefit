<script lang="ts">
	import type { ChartConfig } from './chart-utils.js';

	let { id, config }: { id: string; config: ChartConfig } = $props();

	const colorConfig = $derived(
		config ? Object.entries(config).filter(([, config]) => config.theme || config.color) : null
	);

	const themeContents = $derived.by(() => {
		if (!colorConfig || !colorConfig.length) return;

		// light-dark() follows the page's color-scheme, so one rule serves both themes.
		const colors = colorConfig.map(([key, itemConfig]) => {
			const color = itemConfig.theme
				? `light-dark(${itemConfig.theme.light}, ${itemConfig.theme.dark})`
				: itemConfig.color;
			return color ? `\t--color-${key}: ${color};` : null;
		});

		return `[data-chart=${id}] {\n${colors.filter(Boolean).join('\n')}\n}`;
	});
</script>

{#if themeContents}
	{#key id}
		<svelte:element this={"style"}>
			{themeContents}
		</svelte:element>
	{/key}
{/if}
