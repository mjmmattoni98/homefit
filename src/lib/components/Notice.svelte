<script lang="ts">
	import type { Component, Snippet } from 'svelte';
	import * as Empty from '#lib/components/ui/empty/index.js';
	import { cn } from '#lib/utils.js';
	import DatabaseIcon from '@lucide/svelte/icons/database';

	// Stands in for a page's data when there is none, or when it could not be loaded.
	let {
		title,
		description,
		icon: Icon = DatabaseIcon,
		class: className,
		children
	}: {
		title: string;
		description: string;
		icon?: Component;
		class?: string;
		/** The way forward, such as a link to the import page. */
		children?: Snippet;
	} = $props();
</script>

<Empty.Root class={cn('mt-10 border border-rule', className)}>
	<Empty.Header>
		<Empty.Media variant="icon"><Icon /></Empty.Media>
		<Empty.Title>{title}</Empty.Title>
		<Empty.Description>{description}</Empty.Description>
	</Empty.Header>
	{#if children}
		<Empty.Content>{@render children()}</Empty.Content>
	{/if}
</Empty.Root>
