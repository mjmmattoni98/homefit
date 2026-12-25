<script lang="ts">
	import { LOCALE_NAMES } from '#lib/locale-names.js';
	import * as m from '#lib/paraglide/messages.js';
	import { getLocale, setLocale, locales } from '#lib/paraglide/runtime.js';
	import { cn } from '#lib/utils.js';
</script>

<div
	class="flex items-center gap-1 text-sm shadow-[inset_0_-1px_0_var(--color-rule)]"
	role="group"
	aria-label={m.language_label()}
>
	{#each locales as locale (locale)}
		<button
			type="button"
			onclick={() => setLocale(locale)}
			aria-pressed={getLocale() === locale}
			title={LOCALE_NAMES[locale]}
			lang={locale}
			class={cn(
				'h-8 px-2.5 whitespace-nowrap transition-colors duration-(--dur-micro)',
				getLocale() === locale
					? 'text-foreground shadow-[inset_0_-2px_0_var(--color-sun)]'
					: 'text-ink-3 hover:text-foreground'
			)}
		>
			{locale.toUpperCase()}
		</button>
	{/each}
</div>
