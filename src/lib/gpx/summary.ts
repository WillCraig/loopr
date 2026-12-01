import { elevationStats } from './elevation';
import { haversine } from './geo';
import { steepestWindow } from './grade';
import type { CommuteSummary, Gpx, Summary, TrackPoint, TrackSummary, Units } from './types';

const M_PER_MI = 1609.344;
const M_PER_FT = 0.3048;

/**
 * Compute a {@link Summary} of `gpx` in the requested display units.
 *
 * The "laps" count is inferred from the track structure: a track produced by
 * {@link repeat} ends with N copies of its seed loop, so we detect repeats by
 * comparing the first point's coordinates against later points. Tracks that
 * don't loop (or weren't repeated) report `laps = 1`.
 *
 * - Distance uses the 2D haversine sum between consecutive points.
 * - Elevation gain/loss sums positive/negative deltas on steps whose two ends
 *   both have an elevation. A missing elevation is unknown, not 0.
 * - Smoothed gain sums those deltas across non-overlapping windows of ≥100m.
 * - Max gradient is the steepest slope across any window of ≥100m that has an
 *   elevation on every point. The window slides one point at a time; the
 *   trailing partial is ignored.
 */
export function computeSummary(gpx: Gpx, units: Units, commute?: Gpx): Summary {
	const tracks: TrackSummary[] = gpx.tracks.map((t) => summarizeTrack(t, units));
	const laps = tracks.length > 0 ? Math.max(...tracks.map((t) => t.laps)) : 1;
	const commuteSummary = commute ? summarizeCommute(commute, units) : undefined;
	return commuteSummary
		? { units, laps, tracks, commute: commuteSummary }
		: { units, laps, tracks };
}

function summarizeCommute(commute: Gpx, units: Units): CommuteSummary | undefined {
	const pts = commute.tracks[0]?.points;
	if (!pts || pts.length < 2) return undefined;
	let totalMeters = 0;
	for (let i = 1; i < pts.length; i++) {
		totalMeters += haversine(pts[i - 1].lat, pts[i - 1].lon, pts[i].lat, pts[i].lon);
	}
	const climb = elevationStats(pts);
	return {
		distance: distanceInUnits(totalMeters, units),
		elevationGain: elevationInUnits(climb.gainMeters, units),
		elevationLoss: elevationInUnits(climb.lossMeters, units),
		smoothedElevationGain: elevationInUnits(climb.smoothedGainMeters, units),
		smoothedElevationLoss: elevationInUnits(climb.smoothedLossMeters, units),
		unknownDistance: distanceInUnits(climb.unknownMeters, units)
	};
}

function summarizeTrack(
	track: { name?: string; points: TrackPoint[] },
	units: Units
): TrackSummary {
	const pts = track.points;
	const laps = detectLaps(pts);
	let totalMeters = 0;

	for (let i = 1; i < pts.length; i++) {
		totalMeters += haversine(pts[i - 1].lat, pts[i - 1].lon, pts[i].lat, pts[i].lon);
	}
	const climb = elevationStats(pts);

	return {
		name: track.name ?? '',
		laps,
		distancePerLap: distanceInUnits(totalMeters / laps, units),
		totalDistance: distanceInUnits(totalMeters, units),
		elevationGain: elevationInUnits(climb.gainMeters, units),
		elevationLoss: elevationInUnits(climb.lossMeters, units),
		smoothedElevationGain: elevationInUnits(climb.smoothedGainMeters, units),
		smoothedElevationLoss: elevationInUnits(climb.smoothedLossMeters, units),
		unknownDistance: distanceInUnits(climb.unknownMeters, units),
		maxGradientPct: maxGradientPct(pts)
	};
}

function detectLaps(pts: { lat: number; lon: number }[]): number {
	if (pts.length < 2) return 1;
	const first = pts[0];
	let seams = 0;
	for (let i = 1; i < pts.length; i++) {
		if (pts[i].lat === first.lat && pts[i].lon === first.lon) seams++;
	}
	return seams > 0 ? seams : 1;
}

/** Steepest absolute grade, in percent, across any window of at least 100 m. */
export function maxGradientPct(pts: { lat: number; lon: number; ele?: number }[]): number {
	return steepestWindow(pts)?.gradePct ?? 0;
}

function distanceInUnits(meters: number, units: Units): number {
	return units === 'mi' ? meters / M_PER_MI : meters / 1000;
}

function elevationInUnits(meters: number, units: Units): number {
	return units === 'mi' ? meters / M_PER_FT : meters;
}
