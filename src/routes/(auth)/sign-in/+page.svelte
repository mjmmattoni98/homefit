<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import PasswordInput from '#lib/components/PasswordInput.svelte';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import * as m from '#lib/paraglide/messages.js';
	import AlertCircleIcon from '@lucide/svelte/icons/alert-circle';

	let { form } = $props();

	let submitting = $state(false);
</script>

<svelte:head>
	<title>{m.sign_in()}: {m.app_name()}</title>
</svelte:head>

<Card.Root class="shadow-lift">
	<Card.Header>
		<Card.Title class="text-xl"><h1>{m.auth_sign_in_title()}</h1></Card.Title>
		<Card.Description>{m.auth_sign_in_description()}</Card.Description>
	</Card.Header>
	<Card.Content>
		<form
			method="POST"
			use:enhance={() => {
				submitting = true;
				return async ({ update }) => {
					await update({ reset: false });
					submitting = false;
				};
			}}
		>
			<Field.Group>
				{#if form?.message}
					<Alert.Root variant="destructive">
						<AlertCircleIcon aria-hidden="true" />
						<Alert.Description>{form.message}</Alert.Description>
					</Alert.Root>
				{/if}
				<Field.Field>
					<Field.Label for="email">{m.auth_email()}</Field.Label>
					<Input
						id="email"
						name="email"
						type="email"
						autocomplete="username"
						spellcheck="false"
						required
						value={form?.email ?? ''}
					/>
				</Field.Field>
				<Field.Field>
					<Field.Label for="password">{m.auth_password()}</Field.Label>
					<PasswordInput id="password" name="password" autocomplete="current-password" required />
				</Field.Field>
				<Button type="submit" disabled={submitting} class="w-full">
					{#if submitting}<Spinner data-icon="inline-start" />{/if}
					{m.sign_in()}
				</Button>
			</Field.Group>
		</form>
	</Card.Content>
	{#if page.data.signupEnabled}
		<Card.Footer class="justify-center gap-1 text-sm text-muted-foreground">
			{m.auth_no_account()}
			<a
				href={resolve('sign-up')}
				class="font-medium text-foreground underline decoration-rule-2 underline-offset-4 hover:decoration-sun"
			>
				{m.sign_up()}
			</a>
		</Card.Footer>
	{/if}
</Card.Root>
