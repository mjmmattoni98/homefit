<script lang="ts">
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import * as m from '#lib/paraglide/messages.js';

	// Asks for an exact phrase before deleting imported data.
	let {
		open = $bindable(false),
		title,
		description,
		phrase,
		hint,
		pending,
		onconfirm
	}: {
		open?: boolean;
		title: string;
		description: string;
		phrase: string;
		hint: string;
		pending: boolean;
		onconfirm: () => void;
	} = $props();

	const id = $props.id();
	// Empty again whenever the dialog opens or closes, however it was closed.
	let typed = $derived.by(() => {
		void open;
		return '';
	});
</script>

<AlertDialog.Root bind:open>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{title}</AlertDialog.Title>
			<AlertDialog.Description>{description}</AlertDialog.Description>
		</AlertDialog.Header>
		<Field.FieldGroup>
			<Field.Field>
				<Field.FieldLabel for={id}>{m.google_health_delete_confirmation_label()}</Field.FieldLabel>
				<Input {id} bind:value={typed} autocomplete="off" aria-describedby="{id}-hint" />
				<Field.FieldDescription id="{id}-hint">{hint}</Field.FieldDescription>
			</Field.Field>
		</Field.FieldGroup>
		<AlertDialog.Footer>
			<AlertDialog.Cancel disabled={pending}>{m.cancel()}</AlertDialog.Cancel>
			<AlertDialog.Action
				variant="destructive"
				disabled={pending || typed !== phrase}
				onclick={onconfirm}
			>
				{#if pending}<Spinner data-icon="inline-start" stroke="currentColor" />{/if}
				{m.import_delete()}
			</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
