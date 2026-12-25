<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { Chat } from '@ai-sdk/svelte';
	import { DefaultChatTransport, type UIMessage } from 'ai';
	import { formatDate } from '#lib/format.js';
	import * as m from '#lib/paraglide/messages.js';
	import { parseChatText, type TextRun } from './chat-text.js';
	import { deleteChat, getAiStatus, getChat, listChats } from '#lib/remote/ai.remote.js';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import { Button, buttonVariants } from '#lib/components/ui/button/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
	import * as Sheet from '#lib/components/ui/sheet/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import AlertCircleIcon from '@lucide/svelte/icons/alert-circle';
	import MenuIcon from '@lucide/svelte/icons/menu';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import SendIcon from '@lucide/svelte/icons/send';
	import SquareIcon from '@lucide/svelte/icons/square';
	import TrashIcon from '@lucide/svelte/icons/trash-2';

	let { chatId = null }: { chatId?: string | null } = $props();

	const statusQuery = getAiStatus();
	const status = $derived(statusQuery.current);
	const visible = $derived(status?.configured === true && status.enabled);
	const chatsQuery = $derived(visible ? listChats() : null);
	const savedQuery = $derived(visible && chatId ? getChat(chatId) : null);
	let activeChatId = $state<string | null>(null);
	let chat = $state.raw<Chat | null>(null);
	let prompt = $state('');
	let deleting = $state<string | null>(null);
	/** The chat the confirmation dialog asks about; the title stays while the dialog closes. */
	let confirming = $state<{ id: string; title: string } | null>(null);
	let confirmOpen = $state(false);
	let menuOpen = $state(false);

	const examples = [
		() => m.ai_chat_example_sleep(),
		() => m.ai_chat_example_training(),
		() => m.ai_chat_example_goals(),
		() => m.ai_chat_example_readiness()
	];

	$effect(() => {
		if (chat !== null || (chatId !== null && savedQuery?.ready !== true)) return;
		activeChatId = chatId;
		const trackedFetch: typeof fetch = Object.assign(
			async (input: RequestInfo | URL, init?: RequestInit) => {
				const response = await fetch(input, init);
				const created = response.headers.get('X-Chat-Id');
				if (created !== null) activeChatId = created;
				return response;
			},
			{ preconnect: fetch.preconnect }
		);
		const messages = (savedQuery?.current?.messages ?? []) as UIMessage[];
		chat = new Chat({
			id: chatId ?? undefined,
			messages,
			transport: new DefaultChatTransport({
				api: '/api/ai/chat',
				fetch: trackedFetch,
				prepareSendMessagesRequest: ({ messages: outgoing }) => ({
					body: { chatId: activeChatId, message: outgoing.at(-1) }
				})
			}),
			onFinish: async ({ isAbort, isError }) => {
				await chatsQuery?.refresh();
				// Only finished answers are saved, so opening the saved chat now would lose this one.
				if (isAbort || isError) return;
				if (chatId === null && activeChatId !== null) {
					await goto(resolve('/dashboard/coach/chat/[id]', { id: activeChatId }), {
						replaceState: true
					});
				}
			}
		});
	});

	async function send(text = prompt) {
		const clean = text.trim();
		if (clean.length === 0 || chat === null) return;
		prompt = '';
		following = true;
		await chat.sendMessage({ text: clean });
	}

	/** Empties the new-chat page; its own link leads to the page already open. */
	function startOver() {
		if (chatId !== null) return;
		void chat?.stop();
		chat = null;
		prompt = '';
		menuOpen = false;
	}

	async function remove(id: string) {
		deleting = id;
		try {
			await deleteChat(id).updates(listChats);
			if (id === chatId) await goto(resolve('/dashboard/coach/chat'));
			else if (id === activeChatId) startOver();
		} finally {
			deleting = null;
		}
	}

	function askToRemove(item: { id: string; title: string }) {
		confirming = { id: item.id, title: item.title };
		confirmOpen = true;
	}

	// The tools of src/lib/server/ai/chat.ts, named in the reader's language.
	const TOOL_LABELS: Partial<Record<string, () => string>> = {
		sleepSummary: m.ai_chat_tool_sleep,
		compareSleep: m.ai_chat_tool_compare_sleep,
		trainingSummary: m.ai_chat_tool_training,
		listExercises: m.ai_chat_tool_exercises,
		exerciseProgress: m.ai_chat_tool_progress,
		healthMetric: m.ai_chat_tool_health,
		goalHistory: m.ai_chat_tool_goals
	};

	type Part = UIMessage['parts'][number];

	/** What a tool call read, or null for any other part. */
	function lookupLabel(part: Part): string | null {
		if (!part.type.startsWith('tool-') && part.type !== 'dynamic-tool') return null;
		const name = 'toolName' in part ? String(part.toolName) : part.type.replace(/^tool-/, '');
		return (TOOL_LABELS[name] ?? m.ai_chat_tool_other)();
	}

	/** Whether this part names data the answer has not named yet; two periods need one line. */
	function isNewLookup(parts: Part[], index: number): boolean {
		const label = lookupLabel(parts[index]);
		return label !== null && !parts.slice(0, index).some((part) => lookupLabel(part) === label);
	}

	// The page itself scrolls. New text keeps its end in view, unless the reader has scrolled up.
	const FOLLOW_WITHIN = 120;
	let following = true;
	let lastScrollY = 0;

	function onscroll() {
		const { scrollHeight } = document.documentElement;
		// Growth alone also moves the end away, so only an upward scroll stops following.
		if (scrollHeight - window.innerHeight - window.scrollY < FOLLOW_WITHIN) following = true;
		else if (window.scrollY < lastScrollY) following = false;
		lastScrollY = window.scrollY;
	}

	function followGrowth(messages: HTMLElement) {
		const observer = new ResizeObserver(() => {
			if (following) window.scrollTo({ top: document.documentElement.scrollHeight });
		});
		observer.observe(messages);
		return () => observer.disconnect();
	}
</script>

<svelte:window {onscroll} />

{#snippet runs(items: TextRun[])}
	{#each items as run, index (index)}{#if run.bold}<strong class="font-medium">{run.text}</strong
			>{:else}{run.text}{/if}{/each}
{/snippet}

{#snippet answerText(text: string)}
	{#each parseChatText(text) as block, index (index)}
		{#if block.kind === 'list'}
			<ul class="my-2 flex list-disc flex-col gap-1 pl-5 text-sm leading-6">
				{#each block.items as item, position (position)}
					<li>{@render runs(item)}</li>
				{/each}
			</ul>
		{:else}
			<p class="my-2 text-sm leading-6 whitespace-pre-line first:mt-0 last:mb-0">
				{@render runs(block.runs)}
			</p>
		{/if}
	{/each}
{/snippet}

{#snippet chatList()}
	<div class="flex min-h-0 w-full min-w-0 flex-col gap-3">
		<div class="flex items-center justify-between gap-2">
			<h2 class="text-lg">{m.ai_chat_sidebar()}</h2>
			<a
				href={resolve('/dashboard/coach/chat')}
				class={buttonVariants({ size: 'icon-sm', variant: 'outline' })}
				aria-label={m.ai_chat_new()}
				onclick={startOver}
			>
				<PlusIcon />
			</a>
		</div>
		<div class="flex min-h-0 flex-col gap-1 overflow-y-auto">
			{#each chatsQuery?.current ?? [] as item (item.id)}
				{@const active = item.id === chatId}
				<div
					class="group flex items-start gap-1 border-l-2 border-transparent pr-1 pl-2 data-[active=true]:border-sun"
					data-active={active}
				>
					<a
						href={resolve('/dashboard/coach/chat/[id]', { id: item.id })}
						aria-current={active ? 'page' : undefined}
						class="min-w-0 flex-1 py-2 text-left"
					>
						<span class="block truncate text-sm">{item.title}</span>
						<span class="mt-1 block text-xs text-ink-3">
							{formatDate(new Date(item.updatedAt).getTime(), { day: 'numeric', month: 'short' })}
						</span>
					</a>
					<Button
						variant="ghost"
						size="icon-sm"
						disabled={deleting !== null}
						aria-label={m.ai_chat_delete()}
						onclick={() => askToRemove(item)}
					>
						<TrashIcon />
					</Button>
				</div>
			{:else}
				<p class="py-3 text-sm text-ink-3">{m.ai_chat_no_history()}</p>
			{/each}
		</div>
	</div>
{/snippet}

<div class="flex flex-col gap-4 pt-7 lg:flex-row lg:items-start">
	<aside
		class="hidden w-64 shrink-0 border-r border-rule pr-6 lg:sticky lg:top-[calc(var(--bar-height)+2rem)] lg:flex lg:max-h-[calc(100svh-var(--bar-height)-4rem)]"
	>
		{@render chatList()}
	</aside>

	<section class="min-w-0 flex-1" aria-labelledby="ai-chat-title">
		<div class="flex items-end justify-between gap-3 border-b border-rule pb-3">
			<div>
				<h1 id="ai-chat-title" class="text-4xl">{m.ai_chat_title()}</h1>
				<p class="mt-1.5 text-sm text-ink-3">{m.ai_chat_description()}</p>
			</div>
			<div class="flex gap-2 lg:hidden">
				<Sheet.Root bind:open={menuOpen}>
					<Sheet.Trigger>
						{#snippet child({ props })}
							<Button {...props} variant="outline" size="icon" aria-label={m.ai_chat_sidebar()}>
								<MenuIcon />
							</Button>
						{/snippet}
					</Sheet.Trigger>
					<Sheet.Content side="left" class="bg-day">
						<Sheet.Header>
							<Sheet.Title>{m.ai_chat_sidebar()}</Sheet.Title>
						</Sheet.Header>
						{@render chatList()}
					</Sheet.Content>
				</Sheet.Root>
			</div>
		</div>

		{#if statusQuery.error !== undefined || (status !== undefined && !visible)}
			<Alert.Root class="mt-8">
				<AlertCircleIcon data-slot="icon" />
				<Alert.Title>{m.ai_insight_unavailable()}</Alert.Title>
			</Alert.Root>
		{:else if chat === null && savedQuery?.error !== undefined}
			<Alert.Root class="mt-8">
				<AlertCircleIcon data-slot="icon" />
				<Alert.Title>{m.ai_chat_not_opened()}</Alert.Title>
				<Alert.Action>
					<a
						href={resolve('/dashboard/coach/chat')}
						class={buttonVariants({ size: 'sm', variant: 'outline' })}
					>
						{m.ai_chat_new()}
					</a>
				</Alert.Action>
			</Alert.Root>
		{:else if status === undefined || chat === null}
			<div class="mt-8 flex flex-col gap-4" aria-busy="true">
				<Skeleton class="h-16 w-2/3" />
				<Skeleton class="ml-auto h-16 w-2/3" />
			</div>
		{:else}
			<div class="flex min-h-[32rem] flex-col">
				<div class="flex-1 py-7" aria-live="polite">
					{#if chat.messages.length === 0}
						<div class="mx-auto flex max-w-xl flex-col items-center gap-5 py-12 text-center">
							<p class="text-sm text-ink-3">{m.ai_chat_empty()}</p>
							<div class="grid w-full gap-2 sm:grid-cols-2">
								{#each examples as example, index (index)}
									<Button
										variant="outline"
										class="h-auto min-h-11 whitespace-normal"
										onclick={() => send(example())}
									>
										{example()}
									</Button>
								{/each}
							</div>
						</div>
					{:else}
						<div class="flex flex-col gap-5" {@attach followGrowth}>
							{#each chat.messages as message (message.id)}
								<div
									class={message.role === 'user'
										? 'ml-auto max-w-[85%] bg-day-2 px-4 py-3'
										: 'max-w-[85%] border-b border-rule pb-5'}
								>
									{#each message.parts as part, index (index)}
										{#if part.type === 'text'}
											{#if message.role === 'user'}
												<p class="text-sm leading-6 whitespace-pre-wrap">{part.text}</p>
											{:else}
												{@render answerText(part.text)}
											{/if}
										{:else if isNewLookup(message.parts, index)}
											<p class="mt-1 text-xs text-ink-3">
												{m.ai_chat_looked_up({ tool: lookupLabel(part) ?? '' })}
											</p>
										{/if}
									{/each}
								</div>
							{/each}
						</div>
					{/if}
					{#if chat.status === 'submitted' || chat.status === 'streaming'}
						<Skeleton class="mt-5 h-5 w-1/3" />
					{/if}
				</div>

				{#if chat.error}
					<Alert.Root variant="destructive" class="mb-3">
						<AlertCircleIcon data-slot="icon" />
						<Alert.Title>{m.ai_chat_error()}</Alert.Title>
					</Alert.Root>
				{/if}

				<form
					class="sticky bottom-4 flex items-end gap-2 border border-rule-2 bg-day p-3"
					onsubmit={(event) => {
						event.preventDefault();
						void send();
					}}
				>
					<Textarea
						bind:value={prompt}
						aria-label={m.ai_chat_placeholder()}
						placeholder={m.ai_chat_placeholder()}
						maxlength={4000}
						disabled={chat.status === 'submitted' || chat.status === 'streaming'}
						class="min-h-11 border-0 bg-transparent shadow-none"
					/>
					{#if chat.status === 'submitted' || chat.status === 'streaming'}
						<Button type="button" variant="outline" onclick={() => chat?.stop()}>
							<SquareIcon data-icon="inline-start" />
							{m.ai_chat_stop()}
						</Button>
					{:else}
						<Button type="submit" disabled={prompt.trim().length === 0}>
							<SendIcon data-icon="inline-start" />
							{m.ai_chat_send()}
						</Button>
					{/if}
				</form>
			</div>
		{/if}
	</section>
</div>

<AlertDialog.Root bind:open={confirmOpen}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>
				{m.ai_chat_delete_title({ title: confirming?.title ?? '' })}
			</AlertDialog.Title>
			<AlertDialog.Description>{m.ai_chat_delete_description()}</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>{m.cancel()}</AlertDialog.Cancel>
			<AlertDialog.Action
				variant="destructive"
				onclick={() => {
					confirmOpen = false;
					if (confirming) void remove(confirming.id);
				}}
			>
				{m.ai_chat_delete()}
			</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
