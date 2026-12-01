<script lang="ts">
	import { base, resolve } from '$app/paths';
	import { currentAnalytics, currentHead } from '$lib/public-config';
	import { privacyAnalyticsCopy } from '$lib/site';
	import SiteFooter from '$lib/components/SiteFooter.svelte';
	import Wordmark from '$lib/components/Wordmark.svelte';

	const privacyUrl = `${currentHead(base).root}privacy`;
	const analyticsCopy = privacyAnalyticsCopy(currentAnalytics());
</script>

<svelte:head>
	<title>Privacy — loopr</title>
	<meta name="description" content={analyticsCopy.description} />
	<link rel="canonical" href={privacyUrl} />
</svelte:head>

<div class="page">
	<header class="site-header container">
		<Wordmark size={30} />
	</header>

	<main id="main" tabindex="-1">
		<section class="hero container">
			<div class="eyebrow eyebrow-accent">Privacy</div>
			<h1>Your GPX never leaves your <em>browser</em>.</h1>
			<p class="hero-sub">
				loopr is a free tool that repeats a GPX loop into a longer ride. This page explains what
				happens to your files and what the site records about visits.
			</p>
		</section>

		<section class="section container">
			<div class="section-head">
				<span class="section-num">01 — Files</span>
				<h2 class="section-title">Processed only in your browser.</h2>
			</div>
			<div class="section-body">
				<p>
					When you drop a GPX file into loopr, it is read, repeated, and turned into a download
					entirely inside your browser. The file is not uploaded, sent to a server, or stored by
					loopr. Closing or reloading the tab clears it.
				</p>
			</div>
		</section>

		<section class="section container">
			<div class="section-head">
				<span class="section-num">02 — Analytics</span>
				<h2 class="section-title">Aggregate page counts, no cookies.</h2>
			</div>
			<div class="section-body">
				{#each analyticsCopy.paragraphs as paragraph (paragraph)}
					<p>{paragraph}</p>
				{/each}
			</div>
		</section>

		<section class="section container">
			<div class="section-body section-foot">
				<p class="updated">Last updated 1 December 2026.</p>
				<a class="btn-primary" href={resolve('/')}>Back to loopr</a>
			</div>
		</section>
	</main>

	<SiteFooter />
</div>

<style>
	.section-body {
		max-width: 60ch;
		margin-left: 152px;
		font-size: 17px;
		line-height: 1.55;
		color: var(--ink-2);
	}
	.section-body p {
		margin: 0 0 16px;
	}
	.section-foot {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 24px;
	}
	.section-foot p {
		margin: 0;
		font-family: 'Geist Mono', ui-monospace, monospace;
		font-size: 12px;
		letter-spacing: 0.05em;
		color: var(--ink-3);
	}
	a.btn-primary {
		text-decoration: none;
	}

	@media (max-width: 680px) {
		.section-body {
			margin-left: 0;
		}
	}
</style>
