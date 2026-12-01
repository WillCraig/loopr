import { haversine, samePoint } from './geo';
import { steepestWindow } from './grade';
import type { Gpx, TrackPoint, Waypoint } from './types';

const M_PER_DEG = 111_320;
const PROFILE_W = 1000;
const PROFILE_H = 160;

/** Where the ride out ends and where the last lap point sits on one stitched line. */
export interface LineSplit {
	/** Last index of the ride out. -1 when this line has no commute. */
	outEnd: number;
	/** Index of the last lap point. The ride home, when present, starts here. */
	lastLap: number;
}

export interface PreviewPin {
	x: number;
	y: number;
	kind: 'lap' | 'turnaround';
	name: string;
}

export interface PreviewTrack {
	out: string;
	laps: string;
	home: string;
	steep: string[];
}

export interface PreviewModel {
	pointCount: number;
	width: number;
	height: number;
	/** Projection used to draw `tracks`, so a pointer on the map can be matched to the line. */
	frame: Frame;
	tracks: PreviewTrack[];
	pins: PreviewPin[];
	/** The chosen track before it was thinned. Empty when the rider has not simplified. */
	original: string;
	/** Null when the file has no elevation. A point with no elevation breaks the line. */
	profile: { line: string; steep: string[] } | null;
}

export interface Frame {
	width: number;
	height: number;
	xy: (p: { lat: number; lon: number }) => { x: number; y: number };
}

/** Local equirectangular frame, north up, with padding so a pin on the edge stays inside. */
export function frameOf(points: { lat: number; lon: number }[], padRatio = 0.08): Frame {
	if (points.length === 0) {
		return { width: 1, height: 1, xy: () => ({ x: 0.5, y: 0.5 }) };
	}
	let minLat = Infinity;
	let maxLat = -Infinity;
	let minLon = Infinity;
	let maxLon = -Infinity;
	for (const p of points) {
		minLat = Math.min(minLat, p.lat);
		maxLat = Math.max(maxLat, p.lat);
		minLon = Math.min(minLon, p.lon);
		maxLon = Math.max(maxLon, p.lon);
	}
	const midLat = (minLat + maxLat) / 2;
	const cos = Math.cos((midLat * Math.PI) / 180) || 1;
	const xOf = (lon: number) => (lon - minLon) * M_PER_DEG * cos;
	const yOf = (lat: number) => (maxLat - lat) * M_PER_DEG;
	const rawW = Math.max(xOf(maxLon), 1);
	const rawH = Math.max(yOf(minLat), 1);
	const padX = rawW * padRatio;
	const padY = rawH * padRatio;
	return {
		width: rawW + padX * 2,
		height: rawH + padY * 2,
		xy: (p) => ({ x: xOf(p.lon) + padX, y: yOf(p.lat) + padY })
	};
}

/**
 * Split a line `repeat()` already built. The commute is a prefix, and the
 * ride home is the reversed commute as a suffix. When the join was deduped,
 * that shared point is the last lap point.
 */
export function splitLine(
	points: TrackPoint[],
	loop: TrackPoint[],
	commute: TrackPoint[] | null
): LineSplit {
	const whole = { outEnd: -1, lastLap: Math.max(0, points.length - 1) };
	if (!commute || commute.length === 0 || points.length === 0 || loop.length === 0) return whole;
	if (!prefixMatches(points, commute)) return whole;

	const reversed = commute.slice().reverse();
	let matched = 0;
	while (
		matched < reversed.length &&
		matched < points.length &&
		samePoint(points[points.length - 1 - matched], reversed[reversed.length - 1 - matched])
	) {
		matched++;
	}
	if (matched === 0) return whole;

	const homeStart = points.length - matched;
	const loopEnd = loop[loop.length - 1];
	const joined = samePoint(points[homeStart], loopEnd) && samePoint(points[homeStart], reversed[0]);
	let lastLap = joined ? homeStart : Math.max(0, homeStart - 1);
	const outEnd = commute.length - 1;
	if (lastLap < outEnd) lastLap = outEnd;
	return { outEnd, lastLap };
}

/** Every place the loop's grade window appears on the stitched line. */
export function findWindows(
	line: TrackPoint[],
	loop: TrackPoint[],
	window: { start: number; end: number }
): { start: number; end: number }[] {
	const needle = loop.slice(window.start, window.end + 1);
	if (needle.length === 0) return [];
	const hits: { start: number; end: number }[] = [];
	for (let i = 0; i + needle.length <= line.length; i++) {
		let ok = true;
		for (let k = 0; k < needle.length; k++) {
			if (!samePoint(line[i + k], needle[k])) {
				ok = false;
				break;
			}
		}
		if (!ok) continue;
		const hit = { start: i, end: i + needle.length - 1 };
		const prev = hits[hits.length - 1];
		if (prev && hit.start <= prev.end) prev.end = Math.max(prev.end, hit.end);
		else hits.push(hit);
	}
	return hits;
}

/** The drawing of `ride`, which is the GPX `repeat()` will serialize. */
export function buildPreview(
	ride: Gpx,
	loops: TrackPoint[][],
	commute: TrackPoint[] | null,
	original: TrackPoint[] | null = null
): PreviewModel {
	const lines = ride.tracks.map((t) => t.points);
	const pointCount = lines.reduce((sum, pts) => sum + pts.length, 0);
	const framePoints = lines.flat();
	if (original) framePoints.push(...original);
	const frame = frameOf(framePoints);
	const originalLine =
		original && original.length > 1 ? polyline(frame, original, 0, original.length - 1) : '';
	const tracks: PreviewTrack[] = [];
	const profileTracks: TrackPoint[][] = [];
	const profileSteep: { track: number; start: number; end: number }[] = [];

	lines.forEach((points, index) => {
		const loop = loops[index] ?? [];
		const split = splitLine(points, loop, commute);
		const window = loop.length > 0 ? steepestWindow(loop) : null;
		const spans = window ? findWindows(points, loop, window) : [];
		tracks.push({
			out: polyline(frame, points, 0, split.outEnd),
			laps: polyline(frame, points, split.outEnd < 0 ? 0 : split.outEnd, split.lastLap),
			home: polyline(frame, points, split.lastLap, points.length - 1),
			steep: spans.map((span) => polyline(frame, points, span.start, span.end))
		});
		profileTracks.push(points);
		for (const span of spans) profileSteep.push({ track: index, ...span });
	});

	return {
		pointCount,
		width: frame.width,
		height: frame.height,
		frame,
		tracks,
		pins: pinsOf(ride.waypoints, frame),
		original: originalLine,
		profile: profileOf(profileTracks, profileSteep)
	};
}

function prefixMatches(points: TrackPoint[], commute: TrackPoint[]): boolean {
	if (commute.length > points.length) return false;
	for (let i = 0; i < commute.length; i++) {
		if (!samePoint(points[i], commute[i])) return false;
	}
	return true;
}

function polyline(frame: Frame, points: TrackPoint[], from: number, to: number): string {
	if (from < 0 || to - from < 1 || from >= points.length) return '';
	const end = Math.min(to, points.length - 1);
	const parts: string[] = [];
	for (let i = from; i <= end; i++) {
		const { x, y } = frame.xy(points[i]);
		parts.push(`${i === from ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`);
	}
	return parts.length > 1 ? parts.join(' ') : '';
}

function pinsOf(waypoints: Waypoint[], frame: Frame): PreviewPin[] {
	const pins: PreviewPin[] = [];
	for (const wpt of waypoints) {
		const kind = pinKind(wpt);
		if (!kind) continue;
		const { x, y } = frame.xy(wpt);
		pins.push({ x, y, kind, name: wpt.name ?? '' });
	}
	return pins;
}

function pinKind(wpt: Waypoint): PreviewPin['kind'] | null {
	switch (wpt.type) {
		case 'Lap':
			return 'lap';
		case 'Turnaround':
			return 'turnaround';
		default:
			return null;
	}
}

function profileOf(
	tracks: TrackPoint[][],
	steep: { track: number; start: number; end: number }[]
): PreviewModel['profile'] {
	const points = tracks.flat();
	if (points.length < 2 || !points.some((p) => p.ele !== undefined)) return null;

	let minEle = Infinity;
	let maxEle = -Infinity;
	for (const p of points) {
		if (p.ele === undefined) continue;
		minEle = Math.min(minEle, p.ele);
		maxEle = Math.max(maxEle, p.ele);
	}
	const span = maxEle - minEle || 1;

	const distances: number[][] = [];
	let cursor = 0;
	for (const track of tracks) {
		const dist = [cursor];
		for (let i = 1; i < track.length; i++) {
			cursor += haversine(track[i - 1].lat, track[i - 1].lon, track[i].lat, track[i].lon);
			dist.push(cursor);
		}
		if (track.length > 0) cursor = dist[dist.length - 1];
		distances.push(dist);
	}
	const total = Math.max(cursor, 1);
	const pad = 8;
	const yOf = (ele: number) => pad + (PROFILE_H - pad * 2) * (1 - (ele - minEle) / span);
	const xOf = (meters: number) => pad + (meters / total) * (PROFILE_W - pad * 2);

	const line = tracks
		.map((track, index) => profilePath(track, distances[index], xOf, yOf))
		.filter((d) => d.length > 0)
		.join(' ');
	const steepPaths = steep
		.map((span) => {
			const track = tracks[span.track];
			const dist = distances[span.track];
			if (!track || !dist) return '';
			return profilePath(
				track.slice(span.start, span.end + 1),
				dist.slice(span.start, span.end + 1),
				xOf,
				yOf
			);
		})
		.filter((d) => d.length > 0);
	return { line, steep: steepPaths };
}

function profilePath(
	points: TrackPoint[],
	dist: number[],
	xOf: (meters: number) => number,
	yOf: (ele: number) => number
): string {
	if (points.length < 2) return '';
	let drawing = false;
	const parts: string[] = [];
	for (let i = 0; i < points.length; i++) {
		const ele = points[i]?.ele;
		if (ele === undefined) {
			drawing = false;
			continue;
		}
		const x = xOf(dist[i] ?? 0);
		const y = yOf(ele);
		parts.push(`${drawing ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`);
		drawing = true;
	}
	return parts.join(' ');
}
