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
 * null, which callers show as 0%.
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
		if (dist >= GRADE_WINDOW_M) {
			const dEle = (pts[j - 1].ele ?? 0) - (pts[i].ele ?? 0);
			const gradePct = Math.abs(dEle / dist) * 100;
			if (!best || gradePct > best.gradePct) {
				best = { start: i, end: j - 1, gradePct };
			}
		}
		i++;
	}
	return best;
}
