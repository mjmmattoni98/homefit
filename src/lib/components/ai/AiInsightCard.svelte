<script lang="ts">
	import { unitLabel } from '#lib/components/goals/labels.js';
	import { formatDate, formatNumber } from '#lib/format.js';
	import * as m from '#lib/paraglide/messages.js';
	import {
		acceptSuggestion,
		dismissSuggestion,
		generateInsight,
		getAiStatus,
		getInsight,
		listWeeklySummaries
	} from '#lib/remote/ai.remote.js';
	import { getGoalDay, getGoalHistory, getGoals } from '#lib/remote/goals.remote.js';
	import type { AiInsightKind, ExerciseInsightContent } from '#lib/server/ai/schemas.js';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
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
		/** Inside another section: a smaller title, one heading level down. */
		compact?: boolean;
	} = $props();

	const uid = $props.id();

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

	/** "82.5 kg × 5"; whichever part the model left out is dropped. */
	const nextSessionTarget = $derived(
		nextSession === null
			? ''
			: [
					nextSession.weightKg === null ? '' : `${formatNumber(nextSession.weightKg, 1)} kg`,
					nextSession.reps === null ? '' : `× ${formatNumber(nextSession.reps)}`
				]
					.join(' ')
					.trim()
	);
	const openSuggestions = $derived(
		goalContent?.suggestions.filter(
			(suggestion) => goalContent.handled[suggestion.id] === undefined
		) ?? []
	);

	let writing = $state(false);
	let failed = $state(false);
	let notEnough = $state(false);
	let limitReached = $state(false);
	let suggestionFailed = $state(false);
	let pendingSuggestion = $state<string | null>(null);

	const atLimit = $derived(limitReached || (status?.remaining ?? 1) <= 0);

	async function write() {
		writing = true;
		failed = false;
		suggestionFailed = false;
		notEnough = false;
		limitReached = false;
		try {
			// The server only refreshes what the page asks for: this answer, the requests left, and
			// the list of weeks.
			await generateInsight({ kind, subject }).updates(
				getInsight({ kind, subject }),
				getAiStatus,
				...(kind === 'weekly' ? [listWeeklySummaries] : [])
			);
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
		suggestionFailed = false;
		try {
			const answer = getInsight({ kind, subject });
			if (accepted) {
				await acceptSuggestion(id).updates(answer, getGoalDay, getGoalHistory, getGoals);
			} else await dismissSuggestion(id).updates(answer);
		} catch {
			// The suggestions stay, so the same one can be tried again.
			suggestionFailed = true;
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

{#snippet note(text: string)}
	<span class="text-sm text-ink-3">{text}</span>
{/snippet}

{#if visible}
	<!-- A ruled section like the rest of the page, not a card. -->
	<section class="min-w-0 border-t border-rule pt-5" aria-labelledby="{uid}-title">
		<div class="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-8">
			<div class="min-w-0">
				<svelte:element
					this={compact ? 'h3' : 'h2'}
					id="{uid}-title"
					class={compact ? 'text-xl' : 'text-2xl'}
				>
					{title}
				</svelte:element>
				<p class="mt-1.5 max-w-[62ch] text-sm text-ink-3">{description}</p>
			</div>
			{#if insight}
				<div class="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2">
					{#if insight.stale}
						{@render note(m.ai_insight_stale())}
					{/if}
					<Button variant="outline" size="sm" disabled={writing || atLimit} onclick={write}>
						{writing ? m.ai_insight_writing() : m.ai_insight_refresh()}
					</Button>
				</div>
			{/if}
		</div>

		<div class="mt-4 flex max-w-[75ch] flex-col gap-4">
			{#if writing}
				<p class="text-sm text-ink-2" role="status">{m.ai_insight_writing_hint()}</p>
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
				<p class="text-lg font-medium text-pretty">{pointContent.headline}</p>
				<ul class="flex list-disc flex-col gap-2 pl-5 text-ink-2">
					{#each pointContent.points as point, index (index)}
						<li>
							{point.text}
							{#if point.confidence === 'low'}
								{@render note(m.ai_low_confidence())}
							{/if}
						</li>
					{/each}
				</ul>
				{#if pointContent.suggestions.length > 0}
					<ul class="flex flex-col gap-2 border-t border-rule pt-4 text-ink-2">
						{#each pointContent.suggestions as suggestion, index (index)}
							<li>{suggestion}</li>
						{/each}
					</ul>
				{/if}
				{#if nextSession}
					<div class="border-t border-rule pt-4">
						<p class="text-sm text-ink-3">{m.ai_next_session()}</p>
						{#if nextSessionTarget}
							<p class="mt-1 text-2xl font-figure">{nextSessionTarget}</p>
						{/if}
						<p class="mt-1 text-ink-2">{nextSession.note}</p>
					</div>
				{/if}
			{:else if goalContent}
				{#if suggestionFailed}
					<Alert.Root variant="destructive">
						<AlertCircleIcon data-slot="icon" />
						<Alert.Title>{m.ai_goals_not_saved()}</Alert.Title>
					</Alert.Root>
				{/if}
				<ul class="border-t border-ink">
					{#each openSuggestions as suggestion (suggestion.id)}
						<li
							class="flex flex-col gap-3 border-b border-rule py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-8"
						>
							<div class="min-w-0">
								<p class="font-medium">
									{suggestion.name}, {formatNumber(suggestion.target)}
									{unitLabel(suggestion.unit)}
								</p>
								<p class="mt-0.5 text-sm text-ink-2">{suggestion.reason}</p>
							</div>
							<div class="flex shrink-0 gap-2">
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
						</li>
					{:else}
						<li class="py-3 text-sm text-ink-3">{m.ai_goals_all_handled()}</li>
					{/each}
				</ul>
			{:else if atLimit}
				<p class="text-sm text-ink-2">{m.ai_insight_limit()}</p>
			{:else}
				<Button variant="outline" class="w-fit" disabled={writing} onclick={write}>{action}</Button>
			{/if}
		</div>

		<p class="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink-3">
			<span>{m.ai_insight_footer()}</span>
			{#if insight}
				<span>{m.ai_insight_written({ date: writtenAt })}</span>
			{/if}
		</p>
	</section>
{/if}
