import { LapCapExceededError, LapPinsUnplaceableError } from './errors';
import { haversine, samePoint } from './geo';
import type { Gpx, LapMode, RepeatConfig, Track, TrackPoint, Waypoint } from './types';
import { MAX_LAPS } from './types';

/** How far each later lap pin sits down the road from the previous one when
 *  the loop is long enough to keep this spacing.
 *  Far enough that a head unit keeping one waypoint per location can show
 *  every lap, and close enough that the pins stay near the seam. */
const LAP_PIN_STEP_M = 15;

/** Smallest spacing between lap pins, in meters. Well above the 7dp
 *  serialization quantum (~0.011 m) and the 1e-6° coincidence epsilon
 *  (~0.11 m), so pins at this spacing stay distinct in the written file.
 *  Below it the pins cannot be placed honestly and `repeat` refuses. */
export const MIN_LAP_PIN_STEP_M = 1;

/**
 * Spacing between lap pins for a loop of `loopDistanceMeters` ridden
 * `lapCount` times: `min(15, L / (2n))`, so the pins always fit in the first
 * half of the loop, in order, without wrapping onto each other.
 * Returns `null` when `lapCount > 1` and that spacing would fall below
 * {@link MIN_LAP_PIN_STEP_M} (including a zero-length loop) — the pins are
 * then unplaceable. A single lap always fits at the seam.
 */
export function lapPinStepMeters(loopDistanceMeters: number, lapCount: number): number | null {
	if (lapCount <= 1) return LAP_PIN_STEP_M;
	if (!Number.isFinite(loopDistanceMeters) || loopDistanceMeters <= 0) return null;
	const step = Math.min(LAP_PIN_STEP_M, loopDistanceMeters / (2 * lapCount));
	return step >= MIN_LAP_PIN_STEP_M ? step : null;
}

/**
 * Repeat every track in `gpx` according to `config`. Pure: returns a fresh
 * `Gpx`, never mutates the input.
 *
 * Each lap dedupes the seam: lap K's first point equals lap K-1's last point,
 * so the second-through-Nth lap reuse the original points array starting at
 * index 1. (m points repeated N times → N·(m−1)+1 output points.)
 *
 * The repeat unit is the input track exactly as given, whole and untrimmed.
 * Callers holding a file that already contains several recorded laps should
 * reduce it to one lap first (see `extractSingleLap`) if they mean to repeat
 * a single lap.
 *
 * @throws LapCapExceededError when `minDistance` mode would require more than
 *   {@link MAX_LAPS} laps. Count mode is the caller's responsibility — the UI
 *   caps its input at 100 already.
 * @throws LapPinsUnplaceableError when lap waypoints are requested but the
 *   loop is too short to space that many distinct pins at least
 *   {@link MIN_LAP_PIN_STEP_M} m apart. No duplicate pins are written.
 */
export function repeat(gpx: Gpx, config: RepeatConfig): Gpx {
	const multipleTracks = gpx.tracks.length > 1;
	const newTracks: Track[] = [];
	const lapWaypoints: Waypoint[] = [];
	const commutePoints = config.commute?.tracks[0]?.points ?? null;

	gpx.tracks.forEach((track, idx) => {
		const n = resolveLapCount(track, config.mode);
		const lapPoints = repeatPoints(track.points, n);
		const points = commutePoints ? spliceCommute(lapPoints, commutePoints) : lapPoints;
		const name = trackName(track, n, idx, config, multipleTracks);
		newTracks.push({ name, points });
		if (config.lapWaypoints && n >= 1) {
			const loopMeters = lapDistanceMeters(track);
			const step = lapPinStepMeters(loopMeters, n);
			if (step === null) {
				throw new LapPinsUnplaceableError(n, loopMeters, MIN_LAP_PIN_STEP_M);
			}
			const prefix = multipleTracks ? `${name} ` : '';
			for (let k = 1; k <= n; k++) {
				// Lap 1 is the loop start (the commute join, not the driveway).
				// Later laps step along the loop so they do not share a coordinate.
				// `step` keeps `(k - 1) * step` inside the loop, so `pointAlong`
				// never runs past the end and stacks pins on the last point.
				const at = pointAlong(track.points, (k - 1) * step);
				const wpt: Waypoint = {
					lat: at.lat,
					lon: at.lon,
					name: `${prefix}Lap ${k} start`,
					type: 'Lap'
				};
				if (at.ele !== undefined) wpt.ele = at.ele;
				lapWaypoints.push(wpt);
			}
		}
	});

	return {
		tracks: newTracks,
		waypoints: [...gpx.waypoints, ...lapWaypoints],
		routes: gpx.routes.map((r) => ({ rawXml: r.rawXml })),
		metadata: gpx.metadata ? { ...gpx.metadata } : undefined
	};
}

/** Prepend a commute and append its reverse around a lap-points array. Seams
 *  where the commute endpoint coincides with the lap endpoint are deduped so
 *  the output has no zero-length steps. */
function spliceCommute(lapPoints: TrackPoint[], commutePoints: TrackPoint[]): TrackPoint[] {
	if (commutePoints.length === 0) return lapPoints.slice();
	const reversed = commutePoints.slice().reverse();
	const out: TrackPoint[] = commutePoints.slice();
	const lapStart = lapPoints[0];
	const lapStartIdx = out.length > 0 && samePoint(out[out.length - 1], lapStart) ? 1 : 0;
	for (let i = lapStartIdx; i < lapPoints.length; i++) out.push(lapPoints[i]);
	const lapEnd = lapPoints[lapPoints.length - 1];
	const retStartIdx = reversed.length > 0 && samePoint(lapEnd, reversed[0]) ? 1 : 0;
	for (let i = retStartIdx; i < reversed.length; i++) out.push(reversed[i]);
	return out;
}

function resolveLapCount(track: Track, mode: LapMode): number {
	if (mode.type === 'count') {
		return Math.max(1, mode.n);
	}
	const lapDistance = lapDistanceMeters(track);
	if (lapDistance <= 0) return 1;
	const n = Math.max(1, Math.ceil(mode.targetMeters / lapDistance));
	if (n > MAX_LAPS) {
		throw new LapCapExceededError(n, MAX_LAPS);
	}
	return n;
}

/** Repeat `points` `n` times. The first point of the next lap is dropped only
 *  when it already coincides with the previous end, so a closed loop keeps a
 *  single seam and an open route rejoins its real start. */
function repeatPoints(points: Track['points'], n: number) {
	if (n <= 1) return points.slice();
	const out = points.slice();
	for (let k = 2; k <= n; k++) {
		const start = out.length > 0 && samePoint(out[out.length - 1], points[0]) ? 1 : 0;
		for (let i = start; i < points.length; i++) out.push(points[i]);
	}
	return out;
}

function trackName(
	track: Track,
	n: number,
	idx: number,
	config: RepeatConfig,
	multipleTracks: boolean
): string {
	if (config.nameOverride && config.nameOverride.length > 0) {
		return multipleTracks ? `${config.nameOverride} (${idx + 1})` : config.nameOverride;
	}
	const base = track.name && track.name.length > 0 ? track.name : 'Repeated route';
	return `${base} x${n}`;
}

/** A point `meters` along the track. Zero stays on the first point exactly. */
function pointAlong(points: TrackPoint[], meters: number): TrackPoint {
	const first = points[0];
	if (!first || meters <= 0) return first ? { ...first } : { lat: 0, lon: 0 };
	let remaining = meters;
	for (let i = 1; i < points.length; i++) {
		const prev = points[i - 1];
		const next = points[i];
		const seg = haversine(prev.lat, prev.lon, next.lat, next.lon);
		if (seg > 0 && remaining <= seg) {
			const t = remaining / seg;
			const point: TrackPoint = {
				lat: prev.lat + (next.lat - prev.lat) * t,
				lon: prev.lon + (next.lon - prev.lon) * t
			};
			if (prev.ele !== undefined && next.ele !== undefined) {
				point.ele = prev.ele + (next.ele - prev.ele) * t;
			} else if (prev.ele !== undefined) {
				point.ele = prev.ele;
			}
			return point;
		}
		remaining -= seg;
	}
	const last = points[points.length - 1];
	return { ...last };
}

function lapDistanceMeters(track: Track): number {
	const pts = track.points;
	let total = 0;
	for (let i = 1; i < pts.length; i++) {
		total += haversine(pts[i - 1].lat, pts[i - 1].lon, pts[i].lat, pts[i].lon);
	}
	return total;
}
