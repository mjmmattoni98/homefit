<script lang="ts">
	import type { ComponentProps } from 'svelte';
	import * as InputGroup from '#lib/components/ui/input-group/index.js';
	import * as m from '#lib/paraglide/messages.js';
	import EyeIcon from '@lucide/svelte/icons/eye';
	import EyeOffIcon from '@lucide/svelte/icons/eye-off';

	type Props = Omit<ComponentProps<typeof InputGroup.Input>, 'type' | 'files'> & {
		autocomplete: 'current-password' | 'new-password';
	};

	let { ...props }: Props = $props();

	// The name stays "Show password"; aria-pressed carries the state.
	let visible = $state(false);
</script>

<InputGroup.Root>
	<InputGroup.Input {...props} type={visible ? 'text' : 'password'} />
	<InputGroup.Addon align="inline-end">
		<InputGroup.Button
			size="icon-xs"
			aria-pressed={visible}
			aria-controls={props.id}
			title={m.auth_show_password()}
			onclick={() => (visible = !visible)}
		>
			{#if visible}<EyeOffIcon aria-hidden="true" />{:else}<EyeIcon aria-hidden="true" />{/if}
			<span class="sr-only">{m.auth_show_password()}</span>
		</InputGroup.Button>
	</InputGroup.Addon>
</InputGroup.Root>
