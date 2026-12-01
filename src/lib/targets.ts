import { distToMeters, elevUnit, formatElevationInput } from './format';
import { MAX_LAPS, MAX_TRACK_POINTS, type Units } from './gpx';

/** 50 miles, the distance the page opens on. Stored in meters either way. */
export const DEFAULT_DISTANCE_METERS = distToMeters(50, 'mi');

/** A round training climb. Everest stays a hint, not the number in the box. */
export const DEFAULT_CLIMBING_METERS = 1000;

export interface ClimbingTarget {
	meters: number;
	/** Lap count the untouched 1,000 m default would have needed, when that exceeded the cap. */
	loweredFromLaps: number | null;
}

/**
 * The climbing target the page should use. An edited target is kept. The
 * untouched 1,000 m default is lowered to 100 laps when that default would
 * not fit, and left alone when one lap already climbs more than 1,000 m.
 */
export function effectiveClimbingTarget(input: {
	storedMeters: number;
	lapGainMeters: number | null;
	edited: boolean;
}): ClimbingTarget {
	if (input.edited || input.lapGainMeters === null || input.lapGainMeters <= 0) {
		return { meters: input.storedMeters, loweredFromLaps: null };
	}
	const lapsAtDefault = Math.ceil(DEFAULT_CLIMBING_METERS / input.lapGainMeters);
	if (lapsAtDefault <= MAX_LAPS) {
		return { meters: DEFAULT_CLIMBING_METERS, loweredFromLaps: null };
	}
	return {
		meters: input.lapGainMeters * MAX_LAPS,
		loweredFromLaps: lapsAtDefault
	};
}

export function climbingAdjustmentNote(target: ClimbingTarget, units: Units): string | null {
	if (target.loweredFromLaps === null) return null;
	const shown = formatElevationInput(target.meters, units);
	const laps = target.loweredFromLaps.toLocaleString('en-US');
	return `Lowered the climbing target to ${shown} ${elevUnit(units)}, which is 100 laps of this loop. The 1,000 m default would have taken ${laps} laps.`;
}

export function exceedsPointBudget(counts: {
	sourcePoints: number;
	outputPoints: number;
}): boolean {
	return counts.sourcePoints > MAX_TRACK_POINTS || counts.outputPoints > MAX_TRACK_POINTS;
}

/** Copy for a refused file. Names the source count and the stitched count. */
export function describePointBudget(counts: {
	sourcePoints: number;
	outputPoints: number;
}): { title: string; detail: string } | null {
	if (!exceedsPointBudget(counts)) return null;
	const limit = MAX_TRACK_POINTS.toLocaleString('en-US');
	const source = counts.sourcePoints.toLocaleString('en-US');
	const output = counts.outputPoints.toLocaleString('en-US');
	if (counts.sourcePoints > MAX_TRACK_POINTS) {
		return {
			title: 'That track has too many points',
			detail: `This track has ${source} points. Stitching it would make ${output} points. The limit is ${limit}. The line is not shortened to fit. Start from a simpler file.`
		};
	}
	return {
		title: 'That ride would be too many points',
		detail: `This track has ${source} points. Stitching it would make ${output} points, past the limit of ${limit}. Lower the laps or start from a simpler file. The line is not shortened to fit.`
	};
}
