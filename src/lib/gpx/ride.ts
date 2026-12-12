import { samePoint } from './geo';
import { repeat } from './repeat';
import { maxGradientPct, summarizeTrackMeters } from './summary';
import { MAX_TRACK_POINTS } from './types';
import type { Gpx, RepeatConfig, TrackPoint } from './types';

/**
 * One row in the track picker. Distances and gain are meters, or null for a
 * track over {@link MAX_TRACK_POINTS}: its figures are not computed, so the
 * picker shows the point count alone instead of a number for a refused track.
 */
export interface TrackListing {
	index: number;
	name: string;
	distanceMeters: number | null;
	gainMeters: number | null;
	pointCount: number;
}

export type RideLengthMode = 'laps' | 'distance' | 'elevation';

export interface DownloadPlan {
	/** The loop to repeat. Callers pass a single track; other tracks are not written. */
	loop: Gpx;
	laps: number;
	name: string;
	markers: boolean;
	commute: Gpx | null;
	/** Write the commute out and back and leave the loop out. */
	commuteOnly: boolean;
}

/**
 * A copy of `gpx` that contains only the track at `index`. Waypoints and routes
 * stay, because those are file-level and the other tracks are what we drop.
 */
export function withOnlyTrack(gpx: Gpx, index: number): Gpx {
	const track = gpx.tracks[index] ?? gpx.tracks[0];
	return {
		tracks: track ? [{ name: track.name, points: track.points.slice() }] : [],
		waypoints: gpx.waypoints.map((w) => ({ ...w })),
		routes: gpx.routes.map((r) => ({ rawXml: r.rawXml })),
		metadata: gpx.metadata ? { ...gpx.metadata } : undefined
	};
}

/**
 * Name, distance, gain, and point count for every track, in file order.
 * A track over {@link MAX_TRACK_POINTS} is listed by name and point count
 * only: walking it to price the row would delay the point-budget error that
 * refuses the track in the first place.
 */
export function listTracks(gpx: Gpx): TrackListing[] {
	return gpx.tracks.map((track, index) => {
		const name = track.name && track.name.length > 0 ? track.name : `Track ${index + 1}`;
		if (track.points.length > MAX_TRACK_POINTS) {
			return {
				index,
				name,
				distanceMeters: null,
				gainMeters: null,
				pointCount: track.points.length
			};
		}
		const summary = summarizeTrackMeters(track);
		return {
			index,
			name,
			distanceMeters: summary?.totalMeters ?? 0,
			gainMeters: summary?.gainMeters ?? 0,
			pointCount: track.points.length
		};
	});
}

/**
 * True when a commute that counts toward the target is already long enough
 * that the page would otherwise keep one lap anyway.
 */
export function commuteCoversTarget(input: {
	mode: RideLengthMode;
	targetMeters: number;
	commuteCountsTowardTarget: boolean;
	commuteOneWayMeters: number;
	commuteRoundTripGainMeters: number;
}): boolean {
	if (!input.commuteCountsTowardTarget) return false;
	switch (input.mode) {
		case 'laps':
			return false;
		case 'distance':
			return input.commuteOneWayMeters > 0 && 2 * input.commuteOneWayMeters >= input.targetMeters;
		case 'elevation':
			return (
				input.commuteRoundTripGainMeters > 0 &&
				input.commuteRoundTripGainMeters >= input.targetMeters
			);
		default: {
			const exhaustive: never = input.mode;
			return exhaustive;
		}
	}
}

/** The first commute track, out and back, with the shared far point stored once. */
export function commuteRoundTrip(commute: Gpx, name: string): Gpx {
	const track = commute.tracks[0];
	return {
		tracks: [{ name, points: track ? mirrorPoints(track.points) : [] }],
		waypoints: commute.waypoints.map((w) => ({ ...w })),
		routes: commute.routes.map((r) => ({ rawXml: r.rawXml })),
		metadata: commute.metadata ? { ...commute.metadata } : undefined
	};
}

/** The GPX the download button writes. */
export function buildDownload(plan: DownloadPlan): Gpx {
	if (plan.commuteOnly) {
		if (!plan.commute?.tracks[0]) {
			throw new Error('A commute track is required to save the commute by itself.');
		}
		return commuteRoundTrip(plan.commute, plan.name);
	}
	const config: RepeatConfig = {
		mode: { type: 'count', n: plan.laps },
		lapWaypoints: plan.markers,
		nameOverride: plan.name
	};
	if (plan.commute) config.commute = plan.commute;
	return repeat(plan.loop, config);
}

/** Max grade of the first track in the file that will be saved. */
export function fileMaxGradientPct(gpx: Gpx): number {
	return maxGradientPct(gpx.tracks[0]?.points ?? []);
}

export interface RideNameInput {
	trackName: string;
	laps: number;
	outAndBack: boolean;
	reversed: boolean;
	commuteOnly: boolean;
	commuteName: string;
}

/** The name shown until the rider types their own. */
export function suggestedRideName(input: RideNameInput): string {
	if (input.commuteOnly) {
		const commuteName = input.commuteName.length > 0 ? input.commuteName : 'Commute';
		return `${commuteName} out & back`;
	}
	const stem = input.reversed ? `${input.trackName} reversed` : input.trackName;
	if (input.outAndBack) {
		const base = `${stem} out & back`;
		return input.laps > 1 ? `${base} x${input.laps}` : base;
	}
	return `${stem} x${input.laps}`;
}

export interface DownloadSuffixInput {
	laps: number;
	outAndBack: boolean;
	reversed: boolean;
	/** True once the rider has typed a ride name. The file stem then stays plain. */
	namedByRider: boolean;
	commute: boolean;
	commuteOnly: boolean;
}

/** Stem suffix for the downloaded file, before `.gpx`. */
export function downloadSuffix(input: DownloadSuffixInput): string {
	if (input.commuteOnly) return '-commute-only';
	const reversed = input.reversed && !input.namedByRider ? '-reversed' : '';
	const lapsPart = input.outAndBack
		? input.laps > 1
			? `-out-and-back-x${input.laps}`
			: '-out-and-back'
		: `-x${input.laps}`;
	return input.commute ? `${reversed}${lapsPart}-with-commute` : `${reversed}${lapsPart}`;
}

function mirrorPoints(pts: TrackPoint[]): TrackPoint[] {
	if (pts.length === 0) return [];
	const reversed = pts.slice().reverse();
	const out = pts.slice();
	const start = samePoint(out[out.length - 1], reversed[0]) ? 1 : 0;
	for (let i = start; i < reversed.length; i++) out.push(reversed[i]);
	return out;
}

export interface RidePointCounts {
	sourcePoints: number;
	outputPoints: number;
}

/**
 * Point counts for the track `buildDownload` would write. This follows the
 * same seam rules as repeat and the commute splice, and it does not allocate
 * the stitched line. Callers refuse an over-budget ride instead of trimming it.
 */
export function ridePointCounts(plan: DownloadPlan): RidePointCounts {
	if (plan.commuteOnly) {
		const points = plan.commute?.tracks[0]?.points ?? [];
		return { sourcePoints: points.length, outputPoints: mirroredPointCount(points) };
	}
	const points = plan.loop.tracks[0]?.points ?? [];
	const commute = plan.commute?.tracks[0]?.points ?? [];
	const laps = Math.max(1, Math.trunc(plan.laps));
	const repeated = repeatedPointCount(points, laps);
	return {
		sourcePoints: points.length,
		outputPoints: commute.length > 0 ? splicedPointCount(points, repeated, commute) : repeated
	};
}

function repeatedPointCount(points: TrackPoint[], laps: number): number {
	if (points.length === 0 || laps <= 1) return points.length;
	const seam = samePoint(points[points.length - 1], points[0]);
	const extra = seam ? points.length - 1 : points.length;
	return points.length + (laps - 1) * extra;
}

function splicedPointCount(loop: TrackPoint[], lapCount: number, commute: TrackPoint[]): number {
	if (commute.length === 0 || loop.length === 0) return lapCount;
	const commuteEnd = commute[commute.length - 1];
	const dropStart = samePoint(commuteEnd, loop[0]);
	const dropReturn = samePoint(loop[loop.length - 1], commuteEnd);
	const lapAdded = dropStart ? lapCount - 1 : lapCount;
	const returnAdded = dropReturn ? commute.length - 1 : commute.length;
	return commute.length + lapAdded + returnAdded;
}

function mirroredPointCount(points: TrackPoint[]): number {
	if (points.length === 0) return 0;
	return points.length * 2 - 1;
}
