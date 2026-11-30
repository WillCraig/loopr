import type { Gpx } from './types';

/**
 * Reverse every track so the ride goes the other way around.
 *
 * A closed loop still starts and ends on its shared point, and the new
 * second point is the old penultimate point. Waypoints and routes stay put.
 * Pass the loop only: a commute has its own direction control.
 */
export function reverseLoop(gpx: Gpx): Gpx {
	return {
		tracks: gpx.tracks.map((track) => ({
			name: track.name,
			points: track.points.slice().reverse()
		})),
		waypoints: gpx.waypoints.map((wpt) => ({ ...wpt })),
		routes: gpx.routes.map((route) => ({ rawXml: route.rawXml })),
		metadata: gpx.metadata ? { ...gpx.metadata } : undefined
	};
}
