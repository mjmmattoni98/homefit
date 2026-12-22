<script lang="ts">
	import AiChatView from '#lib/components/ai/AiChatView.svelte';
	import * as m from '#lib/paraglide/messages.js';

	let { data } = $props();
</script>

<svelte:head>
	<title>{m.ai_chat_title()}: {m.app_name()}</title>
</svelte:head>

<!-- Each chat gets its own view, so opening another one never keeps the last one's messages. -->
{#key data.chatId}
	<AiChatView chatId={data.chatId} />
{/key}
