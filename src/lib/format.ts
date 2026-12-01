/**
 * Display formatting helpers shared by the UI components.
 *
 * These wrap the unit math the gpx library exposes so components can stay
 * declarative; nothing about display lives inside `src/lib/gpx/`.
 */

import type { Units } from './gpx';

const M_PER_MI = 1609.344;

/** Distance in display units, fixed to 1dp. */
export function fmtDistance(meters: number, units: Units): string {
	const v = units === 'mi' ? meters / M_PER_MI : meters / 1000;
	return v.toFixed(1);
}

/** Elevation in display units, rounded and locale-formatted. */
export function fmtElev(meters: number, units: Units): string {
	const v = units === 'mi' ? meters / 0.3048 : meters;
	return Math.round(v).toLocaleString();
}

export function distUnit(units: Units): 'mi' | 'km' {
	return units === 'mi' ? 'mi' : 'km';
}

export function elevUnit(units: Units): 'ft' | 'm' {
	return units === 'mi' ? 'ft' : 'm';
}

/** Convert a value expressed in `units` back to meters. */
export function distToMeters(value: number, units: Units): number {
	return units === 'mi' ? value * M_PER_MI : value * 1000;
}

/** Convert an elevation value expressed in `units` back to meters. */
export function elevToMeters(value: number, units: Units): number {
	return units === 'mi' ? value * 0.3048 : value;
}

/** Distance input text for a meter quantity. Integers stay bare, so 50 miles
 *  stays "50", and three decimals is enough for a unit round-trip to return
 *  the same stored meters. */
export function formatDistanceInput(meters: number, units: Units): string {
	const value = units === 'mi' ? meters / M_PER_MI : meters / 1000;
	return trimQuantity(value);
}

/** Elevation input text for a meter quantity. Feet round to the nearest foot,
 *  matching the summary, except a positive target that would display as 0. */
export function formatElevationInput(meters: number, units: Units): string {
	const value = units === 'mi' ? meters / 0.3048 : meters;
	if (units === 'mi') {
		const rounded = Math.round(value);
		if (rounded !== 0 || meters === 0) return String(rounded);
	}
	return trimQuantity(value);
}

function trimQuantity(value: number): string {
	if (!Number.isFinite(value)) return '1';
	const rounded = Math.round(value * 1000) / 1000;
	if (Math.abs(rounded - Math.round(rounded)) < 1e-9) return String(Math.round(rounded));
	return rounded.toFixed(3).replace(/0+$/, '').replace(/\.$/, '');
}

/**
 * Make a filename safe-ish. Same rule as the prototype: keep word chars,
 * dashes, dots, spaces; replace everything else with `_`.
 */
export function safeFilename(name: string): string {
	return name.replace(/[^\w\-. ]/g, '_');
}
