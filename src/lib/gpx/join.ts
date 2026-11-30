import { haversine } from './geo';
import { P2P_GAP_FRACTION, P2P_MIN_GAP_M } from './outandback';
import type { Gpx, Track, TrackPoint } from './types';

/** How a commute sits against the loop the download will actually ride. */
export type CommuteJoin = { kind: 'meets' } | { kind: 'flip' } | { kind: 'gap'; gapMeters: number };

/** True when two endpoints are at least as close as the point-to-point rule:
 *  the larger of 100 m and 2% of the shorter leg. */
export function endpointsMeet(
	a: TrackPoint,
	b: TrackPoint,
	legAMeters: number,
	legBMeters: number
): boolean {
	const gap = haversine(a.lat, a.lon, b.lat, b.lon);
	const threshold = Math.max(P2P_MIN_GAP_M, P2P_GAP_FRACTION * Math.min(legAMeters, legBMeters));
	return gap <= threshold;
}

/**
 * Compare the commute's ends with the loop start on the line that will be
 * saved. `meets` stitches with no question. `flip` means the commute is
 * stored backwards. `gap` is a jump the rider has to confirm.
 */
export function commuteJoin(loop: Track, commute: Track): CommuteJoin {
	const loopStart = loop.points[0];
	const commuteStart = commute.points[0];
	const commuteEnd = commute.points[commute.points.length - 1];
	if (!loopStart || !commuteStart || !commuteEnd) {
		return { kind: 'gap', gapMeters: 0 };
	}
	const loopLen = lengthMeters(loop.points);
	const commuteLen = lengthMeters(commute.points);
	if (endpointsMeet(commuteEnd, loopStart, commuteLen, loopLen)) return { kind: 'meets' };
	if (endpointsMeet(commuteStart, loopStart, commuteLen, loopLen)) return { kind: 'flip' };
	return {
		kind: 'gap',
		gapMeters: haversine(commuteEnd.lat, commuteEnd.lon, loopStart.lat, loopStart.lon)
	};
}

/** Reverse the first commute track so gain and loss swap and the far end leads. */
export function reverseCommute(gpx: Gpx): Gpx {
	const [first, ...rest] = gpx.tracks;
	return {
		tracks: first ? [{ name: first.name, points: first.points.slice().reverse() }, ...rest] : [],
		waypoints: gpx.waypoints.map((w) => ({ ...w })),
		routes: gpx.routes.map((r) => ({ rawXml: r.rawXml })),
		metadata: gpx.metadata ? { ...gpx.metadata } : undefined
	};
}

function lengthMeters(points: TrackPoint[]): number {
	let total = 0;
	for (let i = 1; i < points.length; i++) {
		total += haversine(points[i - 1].lat, points[i - 1].lon, points[i].lat, points[i].lon);
	}
	return total;
}
