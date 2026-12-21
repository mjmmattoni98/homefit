<script lang="ts">
	import AiChatView from '#lib/components/ai/AiChatView.svelte';
	import * as m from '#lib/paraglide/messages.js';

	let { data } = $props();
</script>

<svelte:head>
	<title>{m.ai_chat_title()}: {m.app_name()}</title>
</svelte:head>

<AiChatView chatId={data.chatId} />
