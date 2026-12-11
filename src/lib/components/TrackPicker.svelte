<script lang="ts">
	import { distUnit, elevUnit, fmtDistance, fmtElev } from '$lib/format';
	import type { TrackListing, Units } from '$lib/gpx';

	interface Props {
		tracks: TrackListing[];
		selected: number;
		units: Units;
		onSelect: (index: number) => void;
	}
	let { tracks, selected, units, onSelect }: Props = $props();
</script>

<fieldset class="track-picker" data-testid="track-picker">
	<legend>Choose the track to repeat</legend>
	<p class="commute-hint track-picker-note">The other tracks will not be in the download.</p>
	<div class="track-picker-list">
		{#each tracks as track (track.index)}
			<label class="track-choice">
				<input
					type="radio"
					name="loop-track"
					value={track.index}
					checked={selected === track.index}
					data-testid={'track-choice-' + track.index}
					onchange={() => onSelect(track.index)}
				/>
				<span class="track-choice-name">{track.name}</span>
				<span class="track-choice-meta">
					{#if track.distanceMeters !== null && track.gainMeters !== null}
						{fmtDistance(track.distanceMeters, units)}
						{distUnit(units)} · {fmtElev(track.gainMeters, units)}
						{elevUnit(units)} gain ·
					{/if}
					{track.pointCount.toLocaleString()} points
				</span>
			</label>
		{/each}
	</div>
</fieldset>
