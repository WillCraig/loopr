import { haversine } from './geo';

/** Shortest distance, in meters, that counts as a grade window. */
export const GRADE_WINDOW_M = 100;

/** One steepest-grade window. `end` is the index of the window's last point. */
export interface GradeWindow {
	start: number;
	end: number;
	gradePct: number;
}

function windowHasElevation(pts: { ele?: number }[], start: number, end: number): boolean {
	for (let k = start; k <= end; k++) {
		if (pts[k]?.ele === undefined) return false;
	}
	return true;
}

/**
 * Steepest absolute grade, in percent, across any span of at least
 * {@link GRADE_WINDOW_M}. The window slides one point at a time and the first
 * span to reach the maximum wins. A line too short to fill the window returns
 * null, which callers show as 0%. A span that touches a point with no
 * elevation is skipped: the missing sample is not read as sea level.
 */
export function steepestWindow(
	pts: { lat: number; lon: number; ele?: number }[]
): GradeWindow | null {
	let best: GradeWindow | null = null;
	let i = 0;
	while (i < pts.length - 1) {
		let dist = 0;
		let j = i + 1;
		while (j < pts.length && dist < GRADE_WINDOW_M) {
			dist += haversine(pts[j - 1].lat, pts[j - 1].lon, pts[j].lat, pts[j].lon);
			j++;
		}
		const end = j - 1;
		const startEle = pts[i]?.ele;
		const endEle = pts[end]?.ele;
		if (
			dist >= GRADE_WINDOW_M &&
			startEle !== undefined &&
			endEle !== undefined &&
			windowHasElevation(pts, i, end)
		) {
			const gradePct = Math.abs((endEle - startEle) / dist) * 100;
			if (!best || gradePct > best.gradePct) {
				best = { start: i, end, gradePct };
			}
		}
		i++;
	}
	return best;
}
