/**
 * Shared APG radio-group keyboard handling for the button-based
 * radiogroups (units, lap mode, out-and-back).
 *
 * Arrow keys move focus to the next/previous radio (wrapping at the
 * ends) and select it immediately — automatic activation, matching
 * native `<input type="radio">` groups and the existing click behavior.
 * Home/End jump to the first/last radio. The selected radio carries
 * `tabindex="0"` and the rest `tabindex="-1"` (roving tabindex), so the
 * group is a single tab stop.
 *
 * Attach via `onkeydown={(e) => handleRadiogroupKeydown(e, (i) => ...)}`
 * on the `role="radiogroup"` container; `select` receives the index of
 * the radio to activate.
 */
export function handleRadiogroupKeydown(
	event: KeyboardEvent,
	select: (index: number) => void
): void {
	const container = event.currentTarget as HTMLElement | null;
	if (!container) return;

	const radios = Array.from(container.querySelectorAll<HTMLElement>('[role="radio"]'));
	if (radios.length === 0) return;

	const active = document.activeElement;
	let current = radios.indexOf(active as HTMLElement);
	if (current === -1) {
		current = radios.indexOf(event.target as HTMLElement);
	}
	if (current === -1) current = 0;

	let next: number;
	switch (event.key) {
		case 'ArrowRight':
		case 'ArrowDown':
			next = (current + 1) % radios.length;
			break;
		case 'ArrowLeft':
		case 'ArrowUp':
			next = (current - 1 + radios.length) % radios.length;
			break;
		case 'Home':
			next = 0;
			break;
		case 'End':
			next = radios.length - 1;
			break;
		default:
			return;
	}

	event.preventDefault();
	select(next);
	radios[next]?.focus();
}
