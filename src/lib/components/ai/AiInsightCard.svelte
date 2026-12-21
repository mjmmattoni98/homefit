<script lang="ts">
	import { formatDate } from '#lib/format.js';
	import * as m from '#lib/paraglide/messages.js';
	import {
		acceptSuggestion,
		dismissSuggestion,
		generateInsight,
		getAiStatus,
		getInsight
	} from '#lib/remote/ai.remote.js';
	import type { AiInsightKind, ExerciseInsightContent } from '#lib/server/ai/schemas.js';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import SparklesIcon from '@lucide/svelte/icons/sparkles';
	import AlertCircleIcon from '@lucide/svelte/icons/alert-circle';

	let {
		kind,
		subject,
		title,
		description,
		action,
		compact = false
	}: {
		kind: AiInsightKind;
		subject: string;
		title: string;
		description: string;
		action: string;
		compact?: boolean;
	} = $props();

	const statusQuery = getAiStatus();
	const status = $derived(statusQuery.current);
	const visible = $derived(status?.configured === true && status.enabled);
	const insightQuery = $derived(visible ? getInsight({ kind, subject }) : null);
	const insight = $derived(insightQuery?.current);
	const pointContent = $derived(
		insight !== null && insight !== undefined && 'points' in insight.content
			? insight.content
			: null
	);
	const goalContent = $derived(
		insight !== null && insight !== undefined && 'handled' in insight.content && kind === 'goals'
			? insight.content
			: null
	);
	const nextSession = $derived(
		pointContent && 'nextSession' in pointContent
			? ((pointContent as ExerciseInsightContent).nextSession ?? null)
			: null
	);

	let writing = $state(false);
	let failed = $state(false);
	let notEnough = $state(false);
	let limitReached = $state(false);
	let pendingSuggestion = $state<string | null>(null);

	const atLimit = $derived(limitReached || (status?.remaining ?? 1) <= 0);

	async function write() {
		writing = true;
		failed = false;
		notEnough = false;
		limitReached = false;
		try {
			await generateInsight({ kind, subject });
		} catch (cause) {
			const code = (cause as { status?: number })?.status;
			if (code === 400) notEnough = true;
			else if (code === 429) limitReached = true;
			else failed = true;
		} finally {
			writing = false;
		}
	}

	async function handleSuggestion(id: string, accepted: boolean) {
		pendingSuggestion = id;
		failed = false;
		try {
			if (accepted) await acceptSuggestion(id);
			else await dismissSuggestion(id);
		} catch {
			failed = true;
		} finally {
			pendingSuggestion = null;
		}
	}

	const writtenAt = $derived(
		insight
			? formatDate(new Date(insight.createdAt).getTime(), {
					day: 'numeric',
					month: 'short',
					year: 'numeric'
				})
			: ''
	);
</script>

{#if visible}
	<Card.Root size={compact ? 'sm' : 'default'} class="border-sun/40">
		<Card.Header>
			<Card.Title class="flex items-center gap-2">
				<SparklesIcon data-icon="inline-start" />
				{title}
			</Card.Title>
			<Card.Description>{description}</Card.Description>
			{#if insight}
				<Card.Action>
					{#if insight.stale}
						<Badge variant="outline">{m.ai_insight_stale()}</Badge>
					{/if}
					<Button variant="outline" size="sm" disabled={writing || atLimit} onclick={write}>
						{writing ? m.ai_insight_writing() : m.ai_insight_refresh()}
					</Button>
				</Card.Action>
			{/if}
		</Card.Header>

		<Card.Content class="flex flex-col gap-4">
			{#if writing}
				<div class="flex flex-col gap-3" aria-busy="true" aria-label={m.ai_insight_writing()}>
					<Skeleton class="h-5 w-2/3" />
					<Skeleton class="h-4 w-full" />
					<Skeleton class="h-4 w-5/6" />
				</div>
			{:else if failed}
				<Alert.Root variant="destructive">
					<AlertCircleIcon data-slot="icon" />
					<Alert.Title>{m.ai_insight_unavailable()}</Alert.Title>
					<Alert.Action>
						<Button variant="outline" size="sm" onclick={write}>{m.ai_insight_try_again()}</Button>
					</Alert.Action>
				</Alert.Root>
			{:else if notEnough}
				<p class="text-sm text-ink-2">{m.ai_insight_not_enough()}</p>
			{:else if insight && pointContent}
				<h3 class="text-xl">{pointContent.headline}</h3>
				<ul class="flex list-disc flex-col gap-2 pl-5 text-ink-2">
					{#each pointContent.points as point, index (index)}
						<li>
							{point.text}
							{#if point.confidence === 'low'}
								<Badge variant="outline" class="ml-2">{m.ai_low_confidence()}</Badge>
							{/if}
						</li>
					{/each}
				</ul>
				{#if pointContent.suggestions.length > 0}
					<ul class="flex flex-col gap-2 border-t border-rule pt-4 text-sm text-ink-2">
						{#each pointContent.suggestions as suggestion, index (index)}
							<li>{suggestion}</li>
						{/each}
					</ul>
				{/if}
				{#if nextSession}
					<div class="border-t border-rule pt-4 text-sm">
						<p class="font-medium">{m.ai_next_session()}</p>
						<p class="mt-1 text-ink-2">
							{nextSession.weightKg ?? '—'} kg
							{#if nextSession.reps !== null}
								× {nextSession.reps}
							{/if}
							— {nextSession.note}
						</p>
					</div>
				{/if}
			{:else if goalContent}
				<div class="flex flex-col gap-3">
					{#each goalContent.suggestions as suggestion (suggestion.id)}
						{#if goalContent.handled[suggestion.id] === undefined}
							<div class="flex flex-col gap-3 border-b border-rule pb-4 last:border-0">
								<div>
									<p class="font-medium">{suggestion.name}</p>
									<p class="mt-1 text-sm text-ink-2">
										{suggestion.target}
										{suggestion.unit} — {suggestion.reason}
									</p>
								</div>
								<div class="flex gap-2">
									<Button
										size="sm"
										disabled={pendingSuggestion !== null}
										onclick={() => handleSuggestion(suggestion.id, true)}
									>
										{m.ai_goals_accept()}
									</Button>
									<Button
										size="sm"
										variant="outline"
										disabled={pendingSuggestion !== null}
										onclick={() => handleSuggestion(suggestion.id, false)}
									>
										{m.ai_goals_ignore()}
									</Button>
								</div>
							</div>
						{/if}
					{/each}
				</div>
			{:else}
				{#if atLimit}
					<p class="text-sm text-ink-2">{m.ai_insight_limit()}</p>
				{:else}
					<Button class="w-fit" disabled={writing} onclick={write}>{action}</Button>
				{/if}
			{/if}
		</Card.Content>

		<Card.Footer class="justify-between gap-4 text-xs text-ink-3">
			<span>{m.ai_insight_footer()}</span>
			{#if insight}
				<span>{m.ai_insight_written({ date: writtenAt })}</span>
			{/if}
		</Card.Footer>
	</Card.Root>
{/if}
