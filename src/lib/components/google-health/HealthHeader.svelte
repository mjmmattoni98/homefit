<script lang="ts">
	import { resolve } from '$app/paths';
	import { getCategories } from '#lib/remote/health.remote.js';
	import { categoryLabel } from '#lib/google-health/labels.js';
	import type { HealthCategory } from '#lib/google-health/view.js';
	import * as m from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';

	let {
		title,
		description,
		current
	}: {
		title: string;
		description?: string;
		/** The tab to underline; null for none. */
		current: 'overview' | 'metrics' | HealthCategory | null;
	} = $props();

	const categories = getCategories();
</script>

{#snippet tab(href: string, label: string, active: boolean, count?: number)}
	<li>
		<a
			{href}
			aria-current={active ? 'page' : undefined}
			class={cn(
				'flex h-10 items-center px-3 text-[0.9375rem] font-medium whitespace-nowrap text-ink-3 transition-colors duration-(--dur-micro) hover:text-foreground focus-visible:-outline-offset-2',
				active && 'text-foreground shadow-[inset_0_-2px_0_var(--color-sun)]'
			)}
		>
			{label}
			{#if count !== undefined}
				<span class="ml-1.5 text-sm font-normal text-ink-3">{count}</span>
			{/if}
		</a>
	</li>
{/snippet}

<!-- The title of a Health page and the tabs that lead to the others. -->
<div
	class="flex flex-col gap-4 border-b border-rule pt-7 pb-3 lg:flex-row lg:items-end lg:justify-between"
>
	<div class="min-w-0">
		<h1 class="text-4xl">{title}</h1>
		{#if description !== undefined}
			<p class="mt-1.5 text-sm text-ink-3">{description}</p>
		{/if}
	</div>
	<nav aria-label={m.nav_health()} class="-mx-4 min-w-0 overflow-x-auto px-4 md:mx-0 md:px-0">
		<ul class="flex w-max shadow-[inset_0_-1px_0_var(--color-rule)]">
			{@render tab(resolve('/dashboard/health'), m.nav_overview(), current === 'overview')}
			{#each categories.current ?? [] as { category, count } (category)}
				{@render tab(
					resolve('/dashboard/health/[category]', { category }),
					categoryLabel(category),
					current === category,
					// Only the overview says how many metrics each category holds.
					current === 'overview' ? count : undefined
				)}
			{/each}
			{@render tab(
				resolve('/dashboard/health/metrics'),
				m.nav_all_metrics(),
				current === 'metrics'
			)}
		</ul>
	</nav>
</div>
