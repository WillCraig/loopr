<script lang="ts">
	import { buildPreview } from '$lib/gpx';
	import type { Gpx, PreviewPin, TrackPoint } from '$lib/gpx';

	interface Props {
		/** The GPX `repeat()` will serialize. */
		ride: Gpx;
		/** One lap of each track, in the same order as `ride.tracks`, before the commute is joined. */
		loops: TrackPoint[][];
		commute: TrackPoint[] | null;
		/** The chosen track before it was thinned, in the same shape as the ride. */
		original?: TrackPoint[] | null;
	}
	let { ride, loops, commute, original = null }: Props = $props();

	const model = $derived(buildPreview(ride, loops, commute, original));
	const pinRadius = $derived(Math.max(model.width, model.height) * 0.012);
	const showLegend = $derived(model.tracks.some((track) => track.out.length > 0));

	function pinTestId(kind: PreviewPin['kind']): string {
		switch (kind) {
			case 'lap':
				return 'preview-pin';
			case 'turnaround':
				return 'preview-turnaround';
			default: {
				const exhaustive: never = kind;
				return exhaustive;
			}
		}
	}
</script>

<div class="ride-preview" data-testid="route-preview">
	<div class="kicker">The line</div>
	<p class="count" data-testid="preview-points">{model.pointCount} points in this file</p>
	<svg
		class="map"
		data-testid="preview-map"
		viewBox="0 0 {model.width} {model.height}"
		role="img"
		aria-labelledby="preview-map-title"
	>
		<title id="preview-map-title">The line that will be downloaded</title>
		{#if model.original}
			<path class="source" data-testid="preview-original" d={model.original} />
		{/if}
		{#each model.tracks as track, index (index)}
			{#if track.out}
				<path class="out" data-testid="preview-out" d={track.out} />
			{/if}
			{#if track.home}
				<path class="home" data-testid="preview-home" d={track.home} pathLength="48" />
			{/if}
			{#if track.laps}
				<path class="laps" data-testid="preview-laps" d={track.laps} />
			{/if}
			{#each track.steep as span, spanIndex (spanIndex)}
				<path class="steep" data-testid="preview-steep" d={span} />
			{/each}
		{/each}
		{#each model.pins as pin, index (index)}
			<circle
				data-testid={pinTestId(pin.kind)}
				cx={pin.x}
				cy={pin.y}
				r={pinRadius}
				class="pin {pin.kind}"
			>
				<title>{pin.name}</title>
			</circle>
		{/each}
	</svg>
	{#if showLegend || model.original}
		<ul class="legend">
			{#if model.original}
				<li><span class="swatch source"></span> Original</li>
				<li><span class="swatch laps"></span> Simplified</li>
			{/if}
			{#if showLegend}
				<li><span class="swatch out"></span> Out</li>
				<li><span class="swatch laps"></span> Laps</li>
				<li><span class="swatch home"></span> Home</li>
			{/if}
		</ul>
	{/if}
	{#if model.profile}
		<svg
			class="profile"
			data-testid="preview-profile"
			viewBox="0 0 1000 160"
			preserveAspectRatio="none"
			role="img"
			aria-label="Elevation of the downloaded line"
		>
			<path class="profile-line" d={model.profile.line} />
			{#each model.profile.steep as span, index (index)}
				<path class="steep" data-testid="preview-profile-steep" d={span} />
			{/each}
		</svg>
	{:else}
		<p class="none" data-testid="preview-no-elevation">No elevation in this file.</p>
	{/if}
</div>

<style>
	.ride-preview {
		margin-top: 28px;
	}
	.kicker {
		font-family: 'Geist Mono', ui-monospace, monospace;
		font-size: 11px;
		font-weight: 500;
		letter-spacing: 0.14em;
		text-transform: uppercase;
		color: var(--ink-3);
	}
	.count {
		margin: 6px 0 12px;
		color: var(--ink-2);
		font-size: 14px;
	}
	.map {
		width: 100%;
		height: 360px;
		display: block;
	}
	.map path,
	.profile path {
		fill: none;
		stroke-linejoin: round;
		stroke-linecap: round;
	}
	.map path {
		vector-effect: non-scaling-stroke;
	}
	.out {
		stroke: var(--ink-2);
		stroke-width: 2;
	}
	.source {
		stroke: var(--ink-3);
		stroke-width: 6;
	}
	.laps {
		stroke: var(--accent);
		stroke-width: 2.5;
	}
	.home {
		stroke: var(--ok);
		stroke-width: 2.5;
		stroke-dasharray: 2 1.4;
	}
	.steep {
		stroke: var(--danger);
		stroke-width: 4;
	}
	.pin {
		fill: var(--surface);
		stroke: var(--ink);
		stroke-width: 1.5;
		vector-effect: non-scaling-stroke;
	}
	.pin.turnaround {
		fill: var(--accent);
		stroke: var(--accent);
	}
	.legend {
		display: flex;
		gap: 16px;
		list-style: none;
		padding: 0;
		margin: 10px 0 0;
		font-size: 13px;
		color: var(--ink-2);
	}
	.legend li {
		display: flex;
		align-items: center;
		gap: 6px;
	}
	.swatch {
		width: 18px;
		height: 0;
		border-top-width: 3px;
		border-top-style: solid;
	}
	.swatch.out {
		border-top-color: var(--ink-2);
	}
	.swatch.source {
		border-top-color: var(--ink-3);
		border-top-width: 6px;
	}
	.swatch.laps {
		border-top-color: var(--accent);
	}
	.swatch.home {
		border-top-color: var(--ok);
		border-top-style: dashed;
	}
	.profile {
		width: 100%;
		height: 120px;
		margin-top: 16px;
		display: block;
	}
	.profile-line {
		stroke: var(--ink-3);
		stroke-width: 2;
		vector-effect: non-scaling-stroke;
	}
	.none {
		margin: 14px 0 0;
		color: var(--ink-2);
		font-size: 14px;
	}
</style>
