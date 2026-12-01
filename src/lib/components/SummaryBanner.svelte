<script lang="ts">
	import { fmtDistance, fmtElev, distUnit, elevUnit } from '$lib/format';
	import type { Units } from '$lib/gpx';

	/** The denormalised numbers the SummaryBanner needs. Everything is already
	 *  in meters / raw percent so the component owns the unit-conversion calls. */
	export interface SummaryView {
		name: string;
		laps: number;
		/** True when each lap is an out-and-back (A-B-A) conversion. */
		outAndBack?: boolean;
		/** True when the chosen loop is ridden the other way around. */
		reversed?: boolean;
		lapDistanceMeters: number;
		lapGainMeters: number;
		lapLossMeters: number;
		/** Length of each lap with no elevation sample. */
		unknownMeters: number;
		maxGradientPct: number;
		/** The saved file is the commute out and back, with no loop laps. */
		commuteOnly?: boolean;
		/** Max grade was measured on the file that will be saved, commute included. */
		gradeIncludesCommute?: boolean;
		commute?: {
			distanceMeters: number;
			gainMeters: number;
			lossMeters: number;
			unknownMeters: number;
		};
	}

	interface Props {
		view: SummaryView | null;
		units: Units;
	}
	let { view, units }: Props = $props();
</script>

{#if !view}
	<div class="summary-empty">Drop a route above to see your ride</div>
{:else}
	{@const c = view.commute}
	{@const commuteDistance = c ? 2 * c.distanceMeters : 0}
	{@const commuteGain = c ? c.gainMeters + c.lossMeters : 0}
	{@const totalDistanceMeters = view.commuteOnly
		? commuteDistance
		: view.lapDistanceMeters * view.laps + commuteDistance}
	{@const totalGainMeters = view.commuteOnly
		? commuteGain
		: view.lapGainMeters * view.laps + commuteGain}
	{@const totalLossMeters = view.commuteOnly
		? commuteGain
		: view.lapLossMeters * view.laps + commuteGain}
	<div class="summary" data-testid="summary">
		<div class="summary-label">Your ride</div>
		<div class="summary-name" data-testid="summary-name">
			{view.name}
			{#if view.reversed}
				<span class="summary-chip" data-testid="summary-reversed-chip">Reversed</span>
			{/if}
			{#if view.outAndBack}
				<span class="summary-chip" data-testid="summary-oab-chip">Out &amp; back</span>
			{/if}
		</div>
		{#if c}
			<div class="summary-commute" data-testid="summary-commute">
				+ {fmtDistance(c.distanceMeters, units)}
				{distUnit(units)} commute each way ·
				<span data-testid="summary-commute-climb">
					{fmtElev(c.gainMeters, units)}
					{elevUnit(units)} up, {fmtElev(c.lossMeters, units)}
					{elevUnit(units)} down
				</span>
			</div>
		{/if}
		<div class="summary-grid">
			<div class="stat">
				<span class="stat-label">Total distance</span>
				<span class="stat-value" data-testid="summary-total">
					{fmtDistance(totalDistanceMeters, units)}
					<span class="stat-unit">{distUnit(units)}</span>
				</span>
				<span class="stat-sub">
					{#if view.commuteOnly}
						no loop added
					{:else}
						{fmtDistance(view.lapDistanceMeters, units)} {distUnit(units)} / lap
					{/if}
				</span>
			</div>
			<div class="stat">
				<span class="stat-label">Elevation gain</span>
				<span class="stat-value" data-testid="summary-gain">
					{fmtElev(totalGainMeters, units)}
					<span class="stat-unit">{elevUnit(units)}</span>
				</span>
				<span class="stat-sub">
					{#if view.commuteOnly}
						out and back
					{:else}
						{fmtElev(view.lapGainMeters, units)} {elevUnit(units)} / lap
					{/if}
				</span>
			</div>
			<div class="stat">
				<span class="stat-label">Elevation loss</span>
				<span class="stat-value" data-testid="summary-loss">
					{fmtElev(totalLossMeters, units)}
					<span class="stat-unit">{elevUnit(units)}</span>
				</span>
				<span class="stat-sub">
					{#if view.commuteOnly}
						out and back
					{:else}
						{fmtElev(view.lapLossMeters, units)} {elevUnit(units)} / lap
					{/if}
				</span>
			</div>
			<div class="stat">
				<span class="stat-label">Max grade</span>
				<span class="stat-value">
					{view.maxGradientPct.toFixed(1)}
					<span class="stat-unit">%</span>
				</span>
				<span class="stat-sub">{view.gradeIncludesCommute ? 'in the file' : 'per loop'}</span>
			</div>
			<div class="stat">
				<span class="stat-label">Laps</span>
				<span class="stat-value" data-testid="summary-laps">{view.commuteOnly ? 0 : view.laps}</span
				>
				<span class="stat-sub">
					{#if view.commuteOnly}
						commute only
					{:else if view.laps === 1}
						{view.outAndBack ? 'there and back' : 'single loop'}
					{:else}
						repetitions
					{/if}
				</span>
			</div>
		</div>
		{#if !view.commuteOnly && view.unknownMeters > 0}
			<p class="summary-note" data-testid="summary-unknown-elevation">
				{fmtDistance(view.unknownMeters, units)}
				{distUnit(units)} of each lap had no elevation.
			</p>
		{/if}
		{#if c && c.unknownMeters > 0}
			<p class="summary-note" data-testid="summary-commute-unknown-elevation">
				{fmtDistance(c.unknownMeters, units)}
				{distUnit(units)} of the commute had no elevation.
			</p>
		{/if}
	</div>
{/if}
