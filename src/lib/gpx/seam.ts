import { haversine, samePoint } from './geo';
import type { Gpx, TrackPoint } from './types';

/** Snap a requested start onto a vertex when it lands this close, in meters. */
const SNAP_M = 0.05;

/** True when the track records a closed loop: the last point is the first point. */
export function loopIsClosed(points: TrackPoint[]): boolean {
	const first = points[0];
	const last = points[points.length - 1];
	return points.length >= 3 && first !== undefined && last !== undefined && samePoint(first, last);
}

/** The single lap a track is made of, and how many times the track repeats it. */
export interface LapSeed {
	laps: number;
	points: TrackPoint[];
}

/**
 * Find the one lap a track repeats, if it verifiably repeats at all.
 *
 * A candidate stride is a later point that coincides with the first point
 * ({@link samePoint} tolerance, not exact equality) and continues the same
 * way (`pts[stride + 1]` coincides with `pts[1]`). One coinciding point is
 * not enough — a lollipop returns to its start and turns elsewhere — so the
 * whole track must partition into exact copies of the candidate seed, in
 * the layout `repeat()` writes: a closed seed (`pts[0..stride]`, seams
 * shared, length `k·stride + 1`) or an open seed (`pts[0..stride−1]`, no
 * shared point, length `k·stride`). Elevation is ignored when matching, so
 * recorded laps that differ only in elevation still verify. The smallest
 * verified stride wins.
 *
 * Anything that does not verify — a single lollipop, a figure-of-eight, a
 * partial final lap, or seams jittered beyond the tolerance — reports one
 * lap over the whole track. That is the safe direction: the whole track is
 * the repeat unit, so the review and the download stay the same ride.
 */
export function lapSeed(points: TrackPoint[]): LapSeed {
	const whole = (): LapSeed => ({ laps: 1, points: points.map(clonePoint) });
	if (points.length < 4) return whole();
	const first = points[0];
	const second = points[1];
	if (!first || !second) return whole();

	for (let stride = 2; stride + 1 < points.length; stride++) {
		const seam = points[stride];
		const after = points[stride + 1];
		if (!seam || !after || !samePoint(seam, first) || !samePoint(after, second)) continue;

		// Closed seed pts[0..stride] with shared seams: length is k·stride + 1.
		if ((points.length - 1) % stride === 0) {
			const laps = (points.length - 1) / stride;
			if (laps >= 2 && partitionsInto(points, stride)) {
				return { laps, points: points.slice(0, stride + 1).map(clonePoint) };
			}
		}
		// Open seed pts[0..stride−1] with no shared point: length is
		// k·stride. A seed whose last point is its start would be laid out
		// closed by repeat(), so it cannot verify as open.
		const seedLast = points[stride - 1];
		if (seedLast && !samePoint(seedLast, first) && points.length % stride === 0) {
			const laps = points.length / stride;
			if (laps >= 2 && partitionsInto(points, stride)) {
				return { laps, points: points.slice(0, stride).map(clonePoint) };
			}
		}
	}
	return whole();
}

function partitionsInto(points: TrackPoint[], stride: number): boolean {
	for (let i = stride; i < points.length; i++) {
		const point = points[i];
		const seed = points[i % stride];
		if (!point || !seed || !samePoint(point, seed)) return false;
	}
	return true;
}

/**
 * Every track reduced to its single seed lap (see {@link lapSeed}); tracks
 * that do not verifiably repeat pass through unchanged. Waypoints, routes,
 * and metadata are carried through like {@link rotateLoop}.
 */
export function extractSingleLap(gpx: Gpx): Gpx {
	return {
		tracks: gpx.tracks.map((track) => ({
			name: track.name,
			points: lapSeed(track.points).points
		})),
		waypoints: gpx.waypoints.map((wpt) => ({ ...wpt })),
		routes: gpx.routes.map((route) => ({ rawXml: route.rawXml })),
		metadata: gpx.metadata ? { ...gpx.metadata } : undefined
	};
}

/**
 * Distance from the first point to the closest place on the line, measured
 * along the line. `gap` is the distance in the same units as `project`, so a
 * caller can ignore a pointer that missed the stroke.
 */
export function closestAlong(
	points: TrackPoint[],
	project: (point: TrackPoint) => { x: number; y: number },
	x: number,
	y: number
): { meters: number; gap: number } {
	let bestGap = Infinity;
	let bestMeters = 0;
	let travelled = 0;
	for (let i = 1; i < points.length; i++) {
		const prev = points[i - 1];
		const next = points[i];
		if (!prev || !next) continue;
		const a = project(prev);
		const b = project(next);
		const dx = b.x - a.x;
		const dy = b.y - a.y;
		const len2 = dx * dx + dy * dy;
		const t = len2 > 0 ? Math.min(1, Math.max(0, ((x - a.x) * dx + (y - a.y) * dy) / len2)) : 0;
		const gap = Math.hypot(a.x + dx * t - x, a.y + dy * t - y);
		const seg = haversine(prev.lat, prev.lon, next.lat, next.lon);
		if (gap < bestGap) {
			bestGap = gap;
			bestMeters = travelled + seg * t;
		}
		travelled += seg;
	}
	return { meters: bestMeters, gap: Number.isFinite(bestGap) ? bestGap : 0 };
}

/**
 * Move where a closed loop begins. The path is the same line; only the seam
 * changes. An open track is returned unchanged. Distance past the end of the
 * loop wraps.
 */
export function rotateLoop(gpx: Gpx, meters: number): Gpx {
	return {
		tracks: gpx.tracks.map((track) => ({
			name: track.name,
			points: rotatePoints(track.points, meters)
		})),
		waypoints: gpx.waypoints.map((wpt) => ({ ...wpt })),
		routes: gpx.routes.map((route) => ({ rawXml: route.rawXml })),
		metadata: gpx.metadata ? { ...gpx.metadata } : undefined
	};
}

function rotatePoints(points: TrackPoint[], meters: number): TrackPoint[] {
	if (!loopIsClosed(points)) return points.map(clonePoint);
	const length = pathMeters(points);
	if (!(length > 0)) return points.map(clonePoint);
	let target = meters % length;
	if (target < 0) target += length;
	if (target <= SNAP_M || length - target <= SNAP_M) return points.map(clonePoint);

	let travelled = 0;
	for (let i = 1; i < points.length; i++) {
		const prev = points[i - 1];
		const next = points[i];
		if (!prev || !next) break;
		const seg = haversine(prev.lat, prev.lon, next.lat, next.lon);
		const endAt = travelled + seg;
		if (target <= endAt + SNAP_M || i === points.length - 1) {
			const into = Math.min(Math.max(target - travelled, 0), seg);
			if (seg === 0 || into <= SNAP_M || seg - into <= SNAP_M) {
				let index = seg - into <= SNAP_M ? i : i - 1;
				if (index === points.length - 1) index = 0;
				if (index === 0) return points.map(clonePoint);
				return closeOn(
					points[index] ?? prev,
					points.slice(index, -1).concat(points.slice(0, index))
				);
			}
			const split = between(prev, next, seg > 0 ? into / seg : 0);
			return closeOn(split, points.slice(i, -1).concat(points.slice(0, i)));
		}
		travelled += seg;
	}
	return points.map(clonePoint);
}

/** Repeat `start` at the end. Prepend it when `body` does not already begin there. */
function closeOn(start: TrackPoint, body: TrackPoint[]): TrackPoint[] {
	const first =
		body[0] && samePoint(body[0], start)
			? body.map(clonePoint)
			: [clonePoint(start), ...body.map(clonePoint)];
	return [...first, clonePoint(start)];
}

function between(a: TrackPoint, b: TrackPoint, t: number): TrackPoint {
	const point: TrackPoint = {
		lat: a.lat + (b.lat - a.lat) * t,
		lon: a.lon + (b.lon - a.lon) * t
	};
	if (a.ele !== undefined && b.ele !== undefined) {
		point.ele = a.ele + (b.ele - a.ele) * t;
	} else if (a.ele !== undefined) {
		point.ele = a.ele;
	} else if (b.ele !== undefined) {
		point.ele = b.ele;
	}
	return point;
}

function clonePoint(point: TrackPoint): TrackPoint {
	return point.ele === undefined
		? { lat: point.lat, lon: point.lon }
		: { lat: point.lat, lon: point.lon, ele: point.ele };
}

function pathMeters(points: TrackPoint[]): number {
	let total = 0;
	for (let i = 1; i < points.length; i++) {
		const prev = points[i - 1];
		const next = points[i];
		if (!prev || !next) continue;
		total += haversine(prev.lat, prev.lon, next.lat, next.lon);
	}
	return total;
}
