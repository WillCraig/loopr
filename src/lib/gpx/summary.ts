import { elevationStats } from './elevation';
import { haversine } from './geo';
import { steepestWindow } from './grade';
import { lapSeed } from './seam';
import type {
	CommuteMetersSummary,
	CommuteSummary,
	Gpx,
	MetersSummary,
	Summary,
	TrackMetersSummary,
	TrackPoint,
	TrackSummary,
	Units
} from './types';

const M_PER_MI = 1609.344;
const M_PER_FT = 0.3048;

/**
 * Compute a {@link Summary} of `gpx` in the requested display units.
 *
 * The "laps" count is inferred from the track structure: a track produced by
 * {@link repeat} is N exact copies of its seed lap, so {@link lapSeed}
 * verifies that whole partition (returning to the start and continuing the
 * same way is not enough on its own — a lollipop does that mid-lap). Tracks
 * that do not verifiably repeat report `laps = 1` over the whole track, and
 * `distancePerLap` is the seed segment's own length rather than
 * `totalDistance / laps`, so near-seam steps are not smeared across laps.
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
	const meters = computeSummaryMeters(gpx, commute);
	const tracks = meters.tracks.map((track) => trackSummaryInUnits(track, units));
	return meters.commute
		? { units, laps: meters.laps, tracks, commute: commuteSummaryInUnits(meters.commute, units) }
		: { units, laps: meters.laps, tracks };
}

/**
 * The same walk as {@link computeSummary} but in meters, with no unit
 * conversion. Per-track geometry does not depend on laps or display units, so
 * callers that need several views of one track (the page, mostly) compute this
 * once and convert at the edge with {@link trackSummaryInUnits} and
 * {@link commuteSummaryInUnits} instead of re-walking the line.
 */
export function computeSummaryMeters(gpx: Gpx, commute?: Gpx): MetersSummary {
	const tracks = gpx.tracks.map((t) => summarizeTrackMeters(t));
	const laps = tracks.length > 0 ? Math.max(...tracks.map((t) => t.laps)) : 1;
	const commuteSummary = commute ? summarizeCommuteMeters(commute) : undefined;
	return commuteSummary ? { laps, tracks, commute: commuteSummary } : { laps, tracks };
}

/** Convert one track's meters summary into display units. */
export function trackSummaryInUnits(track: TrackMetersSummary, units: Units): TrackSummary {
	return {
		name: track.name,
		laps: track.laps,
		distancePerLap: distanceInUnits(track.seedMeters, units),
		totalDistance: distanceInUnits(track.totalMeters, units),
		elevationGain: elevationInUnits(track.gainMeters, units),
		elevationLoss: elevationInUnits(track.lossMeters, units),
		smoothedElevationGain: elevationInUnits(track.smoothedGainMeters, units),
		smoothedElevationLoss: elevationInUnits(track.smoothedLossMeters, units),
		unknownDistance: distanceInUnits(track.unknownMeters, units),
		maxGradientPct: track.maxGradientPct
	};
}

/** Convert a commute meters summary into display units. */
export function commuteSummaryInUnits(commute: CommuteMetersSummary, units: Units): CommuteSummary {
	return {
		distance: distanceInUnits(commute.distanceMeters, units),
		elevationGain: elevationInUnits(commute.gainMeters, units),
		elevationLoss: elevationInUnits(commute.lossMeters, units),
		smoothedElevationGain: elevationInUnits(commute.smoothedGainMeters, units),
		smoothedElevationLoss: elevationInUnits(commute.smoothedLossMeters, units),
		unknownDistance: distanceInUnits(commute.unknownMeters, units)
	};
}

/** Meters summary of a commute's first track, or undefined when it has under 2 points. */
export function summarizeCommuteMeters(commute: Gpx): CommuteMetersSummary | undefined {
	const pts = commute.tracks[0]?.points;
	if (!pts || pts.length < 2) return undefined;
	let totalMeters = 0;
	for (let i = 1; i < pts.length; i++) {
		totalMeters += haversine(pts[i - 1].lat, pts[i - 1].lon, pts[i].lat, pts[i].lon);
	}
	const climb = elevationStats(pts);
	return {
		distanceMeters: totalMeters,
		gainMeters: climb.gainMeters,
		lossMeters: climb.lossMeters,
		smoothedGainMeters: climb.smoothedGainMeters,
		smoothedLossMeters: climb.smoothedLossMeters,
		unknownMeters: climb.unknownMeters
	};
}

/** Meters summary of one track. See {@link computeSummaryMeters}. */
export function summarizeTrackMeters(track: {
	name?: string;
	points: TrackPoint[];
}): TrackMetersSummary {
	const pts = track.points;
	const seed = lapSeed(pts);
	let totalMeters = 0;

	for (let i = 1; i < pts.length; i++) {
		totalMeters += haversine(pts[i - 1].lat, pts[i - 1].lon, pts[i].lat, pts[i].lon);
	}
	let seedMeters = 0;
	for (let i = 1; i < seed.points.length; i++) {
		const prev = seed.points[i - 1];
		const next = seed.points[i];
		if (prev && next) seedMeters += haversine(prev.lat, prev.lon, next.lat, next.lon);
	}
	const climb = elevationStats(pts);

	return {
		name: track.name ?? '',
		laps: seed.laps,
		seedMeters,
		totalMeters,
		gainMeters: climb.gainMeters,
		lossMeters: climb.lossMeters,
		smoothedGainMeters: climb.smoothedGainMeters,
		smoothedLossMeters: climb.smoothedLossMeters,
		unknownMeters: climb.unknownMeters,
		maxGradientPct: maxGradientPct(pts)
	};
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
