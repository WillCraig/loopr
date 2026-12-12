<script lang="ts">
	import type { Units } from '$lib/gpx';
	import { handleRadiogroupKeydown } from '$lib/radiogroup';

	interface Props {
		units: Units;
		onChange: (u: Units) => void;
	}
	let { units, onChange }: Props = $props();

	const VALUES: Units[] = ['mi', 'km'];
</script>

<!-- svelte-ignore a11y_interactive_supports_focus -->
<div
	class="units-toggle"
	role="radiogroup"
	aria-label="Units"
	onkeydown={(e) => handleRadiogroupKeydown(e, (i) => onChange(VALUES[i] as Units))}
>
	<button
		type="button"
		data-on={units === 'mi' ? '1' : '0'}
		onclick={() => onChange('mi')}
		role="radio"
		aria-checked={units === 'mi'}
		tabindex={units === 'mi' ? 0 : -1}>mi</button
	>
	<button
		type="button"
		data-on={units === 'km' ? '1' : '0'}
		onclick={() => onChange('km')}
		role="radio"
		aria-checked={units === 'km'}
		tabindex={units === 'km' ? 0 : -1}>km</button
	>
</div>
