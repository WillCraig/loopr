<script lang="ts">
	import { distUnit, fmtDistance } from '$lib/format';
	import type { CommuteJoin, Units } from '$lib/gpx';

	interface Props {
		join: Exclude<CommuteJoin, { kind: 'meets' }>;
		units: Units;
		flipped: boolean;
		confirmed: boolean;
		onFlip: (flipped: boolean) => void;
		onConfirm: (confirmed: boolean) => void;
	}
	let { join, units, flipped, confirmed, onFlip, onConfirm }: Props = $props();

	const view = $derived.by(() => {
		switch (join.kind) {
			case 'flip':
				return { kind: 'flip' as const };
			case 'gap':
				return { kind: 'gap' as const, gapMeters: join.gapMeters };
			default: {
				const exhaustive: never = join;
				return exhaustive;
			}
		}
	});
</script>

{#if view.kind === 'flip'}
	<label class="check" data-testid="commute-flip">
		<input
			type="checkbox"
			checked={flipped}
			data-testid="commute-flip-check"
			onchange={(e) => onFlip((e.currentTarget as HTMLInputElement).checked)}
		/>
		<span class="box"></span>
		<span class="check-body">
			<span class="check-label">Flip the commute</span>
			<span class="check-help">
				It starts on the loop and ends away from it. Flipping leaves from the far end and returns
				home, and swaps the climb out with the climb back.
			</span>
		</span>
	</label>
{:else}
	<div data-testid="commute-gap">
		<p class="commute-hint">
			This commute ends {fmtDistance(view.gapMeters, units)}
			{distUnit(units)} from the loop. The file will include that jump.
		</p>
		<label class="check">
			<input
				type="checkbox"
				checked={confirmed}
				data-testid="commute-gap-check"
				onchange={(e) => onConfirm((e.currentTarget as HTMLInputElement).checked)}
			/>
			<span class="box"></span>
			<span class="check-body">
				<span class="check-label">Include that jump</span>
			</span>
		</label>
	</div>
{/if}
