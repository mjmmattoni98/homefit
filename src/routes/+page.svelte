<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { buttonVariants } from '#lib/components/ui/button/index.js';
	import * as m from '#lib/paraglide/messages.js';
	import SiteHeader from '#lib/components/SiteHeader.svelte';
	import SleepTrainingChart from '#lib/components/dashboard/SleepTrainingChart.svelte';
	import { sampleAverage, samplePoints } from '#lib/landing-sample.js';

	// The title breaks after its comma ("Your sleep and training, / in one dashboard"), in every
	// language that has one, so no line ends on a stub.
	const titleLines = $derived(m.landing_title().split(/(?<=,)\s+/));

	const features = $derived([
		{ title: m.landing_feature_training_title(), description: m.landing_feature_training_desc() },
		{ title: m.landing_feature_sleep_title(), description: m.landing_feature_sleep_desc() },
		{
			title: m.landing_feature_correlations_title(),
			description: m.landing_feature_correlations_desc()
		}
	]);
</script>

<svelte:head>
	<title>{m.app_name()}: {m.landing_title()}</title>
	<meta name="description" content={m.landing_subtitle()} />
</svelte:head>

<SiteHeader />

<!-- The page is one day: the claim and the way in on the day ground, then the product's own chart
     across the horizon, and what HomeFit reads set in moonlight below it. -->
<main class="page-grid">
	<section
		class="grid gap-8 pt-10 pb-8 md:pt-14 lg:grid-cols-[minmax(0,8fr)_minmax(0,4fr)] lg:items-end lg:gap-16"
		aria-labelledby="landing-title"
	>
		<!-- Set solid at 1, not tighter: any less and the descenders touch the line below. -->
		<h1
			id="landing-title"
			class="text-[clamp(3rem,7vw,6.25rem)] leading-none font-figure tracking-[-0.01em]"
		>
			{#each titleLines as line, index (index)}
				<span class="block">{line}</span>
			{/each}
		</h1>
		<div class="flex flex-col gap-6">
			<p class="max-w-[44ch] text-lg text-ink-2">{m.landing_subtitle()}</p>
			<!-- Signed-in visitors are sent to the dashboard by the page's server load. -->
			<div class="flex flex-wrap gap-3">
				<a href={resolve('sign-in')} class={buttonVariants({ size: 'lg' })}>
					{m.landing_signin()}
				</a>
				{#if page.data.signupEnabled}
					<a href={resolve('sign-up')} class={buttonVariants({ size: 'lg', variant: 'outline' })}>
						{m.sign_up()}
					</a>
				{/if}
			</div>
		</div>
	</section>

	<div class="bleed">
		<div class="flex flex-wrap items-center gap-x-6 gap-y-1 pb-3 text-sm text-ink-2">
			<span class="flex items-center gap-2">
				<span class="size-2.5 bg-sun" aria-hidden="true"></span>
				{m.chart_volume()}
			</span>
			<span class="ml-auto text-ink-3">{m.landing_sample()}</span>
		</div>
		<SleepTrainingChart points={samplePoints} granularity="day" average={sampleAverage} />
	</div>

	<div class="bleed bg-night text-moon">
		<div class="pt-4 pb-16 md:pb-24">
			<ul class="flex flex-wrap gap-x-6 gap-y-2 text-sm text-moon-2">
				<li class="flex items-center gap-2">
					<span class="size-2.5 bg-sleep" aria-hidden="true"></span>
					{m.chart_quality_day()}
				</li>
				<li class="flex items-center gap-2">
					<span class="h-[3px] w-4 bg-moon" aria-hidden="true"></span>
					{m.chart_trend({ days: 7 })}
				</li>
				<li class="flex items-center gap-2">
					<span class="h-px w-4 bg-moon" aria-hidden="true"></span>
					{m.chart_period_average_value({ value: Math.round(sampleAverage ?? 0) })}
				</li>
			</ul>
			<div class="mt-12 grid gap-10 md:grid-cols-3 md:gap-12">
				{#each features as feature (feature.title)}
					<div class="border-t border-night-rule pt-6">
						<h2 class="text-2xl">{feature.title}</h2>
						<p class="mt-3 max-w-[38ch] text-moon-2">{feature.description}</p>
					</div>
				{/each}
			</div>
		</div>
	</div>
</main>
