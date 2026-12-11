import { haversine } from './geo';

/** Shortest distance, in meters, that counts as a grade window. */
export const GRADE_WINDOW_M = 100;

/** One steepest-grade window. `end` is the index of the window's last point. */
export interface GradeWindow {
	start: number;
	end: number;
	gradePct: number;
}

/**
 * Steepest absolute grade, in percent, across any span of at least
 * {@link GRADE_WINDOW_M}. The window slides one point at a time and the first
 * span to reach the maximum wins. A line too short to fill the window returns
 * null, which callers show as 0%. A span that touches a point with no
 * elevation is skipped: the missing sample is not read as sea level.
 *
 * Runs in O(n): prefix sums of step distances give each window's length as a
 * difference, a prefix count of missing elevations answers "does this window
 * miss a sample?" in O(1), and the end pointer only moves forward because a
 * later start never needs an earlier end.
 */
export function steepestWindow(
	pts: { lat: number; lon: number; ele?: number }[]
): GradeWindow | null {
	if (pts.length < 2) return null;

	// prefixDist[k] is the distance from pts[0] to pts[k] along the line, and
	// missingPrefix[k] counts the points up to and including k with no elevation.
	const prefixDist = new Array<number>(pts.length).fill(0);
	const missingPrefix = new Array<number>(pts.length).fill(0);
	for (let k = 1; k < pts.length; k++) {
		prefixDist[k] =
			prefixDist[k - 1] + haversine(pts[k - 1].lat, pts[k - 1].lon, pts[k].lat, pts[k].lon);
	}
	for (let k = 0; k < pts.length; k++) {
		missingPrefix[k] = (k > 0 ? missingPrefix[k - 1] : 0) + (pts[k]?.ele === undefined ? 1 : 0);
	}

	let best: GradeWindow | null = null;
	let end = 1;
	for (let start = 0; start < pts.length - 1; start++) {
		if (end < start + 1) end = start + 1;
		while (end < pts.length && prefixDist[end] - prefixDist[start] < GRADE_WINDOW_M) {
			end++;
		}
		// No later start can reach 100 m either: the line only gets shorter.
		if (end >= pts.length) break;

		const dist = prefixDist[end] - prefixDist[start];
		const startEle = pts[start]?.ele;
		const endEle = pts[end]?.ele;
		const missingBefore = start > 0 ? missingPrefix[start - 1] : 0;
		if (
			startEle !== undefined &&
			endEle !== undefined &&
			missingPrefix[end] - missingBefore === 0
		) {
			const gradePct = Math.abs((endEle - startEle) / dist) * 100;
			if (!best || gradePct > best.gradePct) {
				best = { start, end, gradePct };
			}
		}
	}
	return best;
}
