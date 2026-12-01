import { haversine } from './geo';
import { GRADE_WINDOW_M } from './grade';
import type { TrackPoint } from './types';

/** Climbing figures for one point list, in meters. Nothing here fills in a missing `<ele>`. */
export interface ElevationStats {
	gainMeters: number;
	lossMeters: number;
	/** Positive elevation change across non-overlapping windows of at least {@link GRADE_WINDOW_M}. */
	smoothedGainMeters: number;
	smoothedLossMeters: number;
	/** Length of steps where either end has no elevation. */
	unknownMeters: number;
}

function hasElevation(point: TrackPoint | undefined): point is TrackPoint & { ele: number } {
	return point?.ele !== undefined;
}

/**
 * Gain and loss from steps whose two ends both have an elevation, plus a
 * smoothed gain that only keeps a change once it has covered 100 m of those
 * steps. A step that touches a missing elevation is unknown: it is left out of
 * every sum, and it is not read as sea level.
 */
export function elevationStats(points: TrackPoint[]): ElevationStats {
	let gainMeters = 0;
	let lossMeters = 0;
	let unknownMeters = 0;

	for (let i = 1; i < points.length; i++) {
		const prev = points[i - 1];
		const next = points[i];
		const dist = haversine(prev.lat, prev.lon, next.lat, next.lon);
		if (!hasElevation(prev) || !hasElevation(next)) {
			unknownMeters += dist;
			continue;
		}
		const dEle = next.ele - prev.ele;
		if (dEle > 0) gainMeters += dEle;
		else lossMeters += -dEle;
	}

	const smoothed = smoothedOverWindows(points);
	return {
		gainMeters,
		lossMeters,
		unknownMeters,
		smoothedGainMeters: smoothed.gainMeters,
		smoothedLossMeters: smoothed.lossMeters
	};
}

/**
 * Walk non-overlapping windows of at least {@link GRADE_WINDOW_M}. Each window
 * starts where the previous one ended and uses the elevations already in the
 * file. A gap ends the run; the short piece before it is not a window.
 */
function smoothedOverWindows(points: TrackPoint[]): { gainMeters: number; lossMeters: number } {
	let gainMeters = 0;
	let lossMeters = 0;
	let i = 0;
	while (i < points.length - 1) {
		if (!hasElevation(points[i])) {
			i++;
			continue;
		}
		let dist = 0;
		let j = i + 1;
		let gapAt = -1;
		while (j < points.length && dist < GRADE_WINDOW_M) {
			if (!hasElevation(points[j])) {
				gapAt = j;
				break;
			}
			dist += haversine(points[j - 1].lat, points[j - 1].lon, points[j].lat, points[j].lon);
			j++;
		}
		if (gapAt !== -1) {
			i = gapAt;
			continue;
		}
		const end = points[j - 1];
		const start = points[i];
		if (dist < GRADE_WINDOW_M || !hasElevation(end) || !hasElevation(start)) break;
		const dEle = end.ele - start.ele;
		if (dEle > 0) gainMeters += dEle;
		else lossMeters += -dEle;
		i = j - 1;
	}
	return { gainMeters, lossMeters };
}
