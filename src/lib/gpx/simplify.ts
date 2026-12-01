import type { TrackPoint } from './types';

const EARTH_RADIUS_M = 6371008.8;

interface XY {
	x: number;
	y: number;
}

/**
 * Reduce `points` toward `targetCount`, keeping the first and last point.
 * The tolerance is how far a removed point sat from the line that replaced it.
 * A target already at or above the current count returns a copy and a tolerance of 0.
 */
export function simplifyTrack(
	points: TrackPoint[],
	targetCount: number
): { points: TrackPoint[]; toleranceMeters: number } {
	if (points.length <= 2 || !Number.isFinite(targetCount) || targetCount >= points.length) {
		return { points: points.map(clonePoint), toleranceMeters: 0 };
	}
	const target = Math.max(2, Math.floor(targetCount));
	const proj = project(points);
	const atZero = douglasPeucker(proj, 0);
	if (atZero.length <= target) {
		return {
			points: pick(points, atZero),
			toleranceMeters: maxDeviation(proj, atZero)
		};
	}

	let lo = 0;
	let hi = maxChord(proj);
	let best = douglasPeucker(proj, hi);
	for (let step = 0; step < 32; step++) {
		if (hi - lo < 1e-4) break;
		const mid = (lo + hi) / 2;
		const indices = douglasPeucker(proj, mid);
		if (indices.length <= target) {
			best = indices;
			hi = mid;
		} else {
			lo = mid;
		}
	}
	return { points: pick(points, best), toleranceMeters: maxDeviation(proj, best) };
}

function project(points: TrackPoint[]): XY[] {
	const origin = points[0];
	const lat0 = ((origin?.lat ?? 0) * Math.PI) / 180;
	const metersPerDeg = (Math.PI / 180) * EARTH_RADIUS_M;
	const metersPerDegLon = metersPerDeg * Math.cos(lat0);
	return points.map((p) => ({ x: p.lon * metersPerDegLon, y: p.lat * metersPerDeg }));
}

/** Indices to keep. A point stays when it sits more than `epsilon` meters off the current chord. */
function douglasPeucker(proj: XY[], epsilon: number): number[] {
	const n = proj.length;
	const keep = new Uint8Array(n);
	keep[0] = 1;
	if (n > 0) keep[n - 1] = 1;
	const stack: Array<[number, number]> = [[0, n - 1]];
	while (stack.length > 0) {
		const next = stack.pop();
		if (!next) break;
		const [start, end] = next;
		const a = proj[start];
		const b = proj[end];
		if (!a || !b) continue;
		let maxDist = 0;
		let index = -1;
		for (let i = start + 1; i < end; i++) {
			const candidate = proj[i];
			if (!candidate) continue;
			const distance = segmentDistance(a, b, candidate);
			if (distance > maxDist) {
				maxDist = distance;
				index = i;
			}
		}
		if (index !== -1 && maxDist > epsilon) {
			keep[index] = 1;
			stack.push([start, index], [index, end]);
		}
	}
	const indices: number[] = [];
	for (let i = 0; i < n; i++) if (keep[i]) indices.push(i);
	return indices;
}

function maxChord(proj: XY[]): number {
	const a = proj[0];
	const b = proj[proj.length - 1];
	if (!a || !b) return 0;
	let max = 0;
	for (let i = 1; i < proj.length - 1; i++) {
		const candidate = proj[i];
		if (!candidate) continue;
		const distance = segmentDistance(a, b, candidate);
		if (distance > max) max = distance;
	}
	return max;
}

function maxDeviation(proj: XY[], kept: number[]): number {
	let max = 0;
	for (let k = 0; k < kept.length - 1; k++) {
		const aIndex = kept[k];
		const bIndex = kept[k + 1];
		if (aIndex === undefined || bIndex === undefined) continue;
		const a = proj[aIndex];
		const b = proj[bIndex];
		if (!a || !b) continue;
		for (let i = aIndex + 1; i < bIndex; i++) {
			const candidate = proj[i];
			if (!candidate) continue;
			const distance = segmentDistance(a, b, candidate);
			if (distance > max) max = distance;
		}
	}
	return max;
}

function segmentDistance(a: XY, b: XY, p: XY): number {
	const dx = b.x - a.x;
	const dy = b.y - a.y;
	const len2 = dx * dx + dy * dy;
	if (len2 === 0) return Math.hypot(p.x - a.x, p.y - a.y);
	const t = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
	return Math.hypot(a.x + dx * t - p.x, a.y + dy * t - p.y);
}

function pick(points: TrackPoint[], indices: number[]): TrackPoint[] {
	const out: TrackPoint[] = [];
	for (const index of indices) {
		const point = points[index];
		if (point) out.push(clonePoint(point));
	}
	return out;
}

function clonePoint(point: TrackPoint): TrackPoint {
	return point.ele === undefined
		? { lat: point.lat, lon: point.lon }
		: { lat: point.lat, lon: point.lon, ele: point.ele };
}
