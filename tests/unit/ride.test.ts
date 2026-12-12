import { describe, expect, it } from 'vitest';
import { MAX_TRACK_POINTS, computeSummary, parseGpx, repeat } from '$lib/gpx';
import {
	buildDownload,
	commuteCoversTarget,
	fileMaxGradientPct,
	listTracks,
	ridePointCounts,
	withOnlyTrack
} from '$lib/gpx/ride';
import type { DownloadPlan, Gpx } from '$lib/gpx';
import { fixture } from './fixtures';

const TWO_TRACKS = `<?xml version="1.0"?>
<gpx version="1.1" creator="x" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>Short Loop</name><trkseg>
    <trkpt lat="10.000" lon="0"><ele>100</ele></trkpt>
    <trkpt lat="10.001" lon="0"><ele>100</ele></trkpt>
    <trkpt lat="10.001" lon="0.001"><ele>100</ele></trkpt>
    <trkpt lat="10.000" lon="0.001"><ele>100</ele></trkpt>
    <trkpt lat="10.000" lon="0"><ele>100</ele></trkpt>
  </trkseg></trk>
  <trk><name>Long Loop</name><trkseg>
    <trkpt lat="20.000" lon="1"><ele>50</ele></trkpt>
    <trkpt lat="20.004" lon="1"><ele>80</ele></trkpt>
    <trkpt lat="20.004" lon="1.004"><ele>60</ele></trkpt>
    <trkpt lat="20.000" lon="1.004"><ele>55</ele></trkpt>
    <trkpt lat="20.000" lon="1"><ele>50</ele></trkpt>
  </trkseg></trk>
</gpx>`;

describe('withOnlyTrack', () => {
	it('keeps one track and the file waypoints', () => {
		const gpx = parseGpx(fixture('with_route'));
		const chosen = withOnlyTrack(gpx, 0);
		expect(chosen.tracks).toHaveLength(1);
		expect(chosen.tracks[0].name).toBe(gpx.tracks[0].name);
		expect(chosen.waypoints.map((w) => w.name)).toEqual(gpx.waypoints.map((w) => w.name));
		expect(chosen.routes).toHaveLength(gpx.routes.length);
	});
});

describe('listTracks', () => {
	it('lists every track name, distance, gain, and point count', () => {
		const listings = listTracks(parseGpx(TWO_TRACKS));
		expect(listings.map((t) => t.name)).toEqual(['Short Loop', 'Long Loop']);
		expect(listings[1].distanceMeters).toBeGreaterThan(listings[0].distanceMeters!);
		expect(listings[1].gainMeters).toBeGreaterThan(0);
		expect(listings[0].pointCount).toBe(5);
		expect(listings[1].pointCount).toBe(5);
	});

	it('lists an over-budget track by name and count only, without pricing it', () => {
		const huge: Gpx = {
			tracks: [
				{
					name: 'Huge',
					points: Array.from({ length: MAX_TRACK_POINTS + 1 }, () => ({
						lat: 0,
						lon: 0,
						ele: 0
					}))
				},
				{
					name: 'Small',
					points: [
						{ lat: 0, lon: 0, ele: 0 },
						{ lat: 0.001, lon: 0, ele: 5 },
						{ lat: 0, lon: 0, ele: 0 }
					]
				}
			],
			waypoints: [],
			routes: []
		};
		const listings = listTracks(huge);
		expect(listings[0].name).toBe('Huge');
		expect(listings[0].pointCount).toBe(MAX_TRACK_POINTS + 1);
		expect(listings[0].distanceMeters).toBeNull();
		expect(listings[0].gainMeters).toBeNull();
		expect(listings[1].distanceMeters).toBeGreaterThan(0);
		expect(listings[1].gainMeters).toBe(5);
	});

	it('names the first track of a multi-track commute', () => {
		const commute = parseGpx(`<?xml version="1.0"?>
<gpx version="1.1" creator="x" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>Home Spur</name><trkseg>
    <trkpt lat="41.148" lon="-81.362"/><trkpt lat="41.150" lon="-81.360"/>
  </trkseg></trk>
  <trk><name>Detour</name><trkseg>
    <trkpt lat="41.140" lon="-81.370"/><trkpt lat="41.141" lon="-81.371"/>
  </trkseg></trk>
</gpx>`);
		expect(listTracks(commute)[0].name).toBe('Home Spur');
	});
});

describe('buildDownload', () => {
	it('downloads only the chosen track, matching the review distance', () => {
		const gpx = parseGpx(TWO_TRACKS);
		const chosen = withOnlyTrack(gpx, 1);
		const laps = 2;
		const downloaded = buildDownload({
			loop: chosen,
			laps,
			name: 'Long Loop x2',
			markers: false,
			commute: null,
			commuteOnly: false
		});

		expect(downloaded.tracks).toHaveLength(1);
		expect(downloaded.tracks[0].name).toBe('Long Loop x2');
		expect(downloaded.tracks[0].points.some((p) => p.lat === 10.001)).toBe(false);

		const reviewMeters = computeSummary(chosen, 'km').tracks[0].totalDistance * 1000 * laps;
		const fileMeters = computeSummary(downloaded, 'km').tracks[0].totalDistance * 1000;
		expect(fileMeters).toBeCloseTo(reviewMeters, 4);
	});

	it('keeps a one-track file on the existing repeat path', () => {
		const gpx = parseGpx(fixture('simple_loop'));
		const downloaded = buildDownload({
			loop: withOnlyTrack(gpx, 0),
			laps: 3,
			name: 'Kent Square Loop x3',
			markers: true,
			commute: null,
			commuteOnly: false
		});
		const direct = repeat(gpx, {
			mode: { type: 'count', n: 3 },
			lapWaypoints: true,
			nameOverride: 'Kent Square Loop x3'
		});
		expect(downloaded.tracks).toEqual(direct.tracks);
		expect(downloaded.waypoints).toEqual(direct.waypoints);
	});

	it('saves the commute out and back with no loop when asked', () => {
		const loop = parseGpx(fixture('simple_loop'));
		const commute = parseGpx(fixture('commute_segment'));
		const downloaded = buildDownload({
			loop,
			laps: 1,
			name: 'Home to Kent out & back',
			markers: true,
			commute,
			commuteOnly: true
		});
		expect(downloaded.tracks).toHaveLength(1);
		expect(downloaded.tracks[0].name).toBe('Home to Kent out & back');
		expect(downloaded.tracks[0].points).toHaveLength(5);
		expect(downloaded.tracks[0].points[0]).toEqual(commute.tracks[0].points[0]);
		expect(downloaded.tracks[0].points.at(-1)).toEqual(commute.tracks[0].points[0]);
		expect(downloaded.tracks[0].points.some((p) => p.lat === 41.151)).toBe(false);
		expect(downloaded.waypoints.filter((w) => w.type === 'Lap')).toHaveLength(0);
	});

	it('still keeps one lap when the commute is stitched in', () => {
		const loop = parseGpx(fixture('simple_loop'));
		const commute = parseGpx(fixture('commute_segment'));
		const downloaded = buildDownload({
			loop,
			laps: 1,
			name: 'Kent Square Loop x1',
			markers: false,
			commute,
			commuteOnly: false
		});
		expect(downloaded.tracks[0].points.some((p) => p.lat === 41.151)).toBe(true);
	});

	it('uses the first commute track and ignores the rest', () => {
		const loop = parseGpx(fixture('simple_loop'));
		const commute = parseGpx(`<?xml version="1.0"?>
<gpx version="1.1" creator="x" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>Home Spur</name><trkseg>
    <trkpt lat="41.1480" lon="-81.3620"><ele>295</ele></trkpt>
    <trkpt lat="41.1500" lon="-81.3600"><ele>300</ele></trkpt>
  </trkseg></trk>
  <trk><name>Detour</name><trkseg>
    <trkpt lat="41.1400" lon="-81.3700"><ele>10</ele></trkpt>
    <trkpt lat="41.1410" lon="-81.3710"><ele>12</ele></trkpt>
  </trkseg></trk>
</gpx>`);
		const downloaded = buildDownload({
			loop,
			laps: 1,
			name: 'Kent Square Loop x1',
			markers: false,
			commute,
			commuteOnly: false
		});
		expect(downloaded.tracks).toHaveLength(1);
		expect(downloaded.tracks[0].points[0].lat).toBe(41.148);
		expect(downloaded.tracks[0].points.some((p) => p.lat === 41.14)).toBe(false);
	});

	it('grades the saved file, commute included, over the 100 m window', () => {
		const loop = parseGpx(fixture('simple_loop'));
		const commute = parseGpx(`<?xml version="1.0"?>
<gpx version="1.1" creator="x" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>Steep Hill</name><trkseg>
    <trkpt lat="41.1480" lon="-81.3620"><ele>100</ele></trkpt>
    <trkpt lat="41.1500" lon="-81.3600"><ele>400</ele></trkpt>
  </trkseg></trk>
</gpx>`);
		const loopGrade = fileMaxGradientPct(loop);
		const downloaded = buildDownload({
			loop,
			laps: 1,
			name: 'Kent Square Loop x1',
			markers: false,
			commute,
			commuteOnly: false
		});
		const fileGrade = fileMaxGradientPct(downloaded);
		expect(fileGrade).toBeGreaterThan(loopGrade);
		expect(fileGrade).toBeCloseTo(
			fileMaxGradientPct(
				buildDownload({
					loop,
					laps: 1,
					name: 'Steep Hill out & back',
					markers: false,
					commute,
					commuteOnly: true
				})
			),
			5
		);
	});
});

describe('commuteCoversTarget', () => {
	it('is true only when the commute counts and already meets the target', () => {
		expect(
			commuteCoversTarget({
				mode: 'distance',
				targetMeters: 1000,
				commuteCountsTowardTarget: true,
				commuteOneWayMeters: 600,
				commuteRoundTripGainMeters: 10
			})
		).toBe(true);
		expect(
			commuteCoversTarget({
				mode: 'distance',
				targetMeters: 2000,
				commuteCountsTowardTarget: true,
				commuteOneWayMeters: 600,
				commuteRoundTripGainMeters: 10
			})
		).toBe(false);
		expect(
			commuteCoversTarget({
				mode: 'distance',
				targetMeters: 1000,
				commuteCountsTowardTarget: false,
				commuteOneWayMeters: 600,
				commuteRoundTripGainMeters: 10
			})
		).toBe(false);
		expect(
			commuteCoversTarget({
				mode: 'elevation',
				targetMeters: 80,
				commuteCountsTowardTarget: true,
				commuteOneWayMeters: 600,
				commuteRoundTripGainMeters: 80
			})
		).toBe(true);
		expect(
			commuteCoversTarget({
				mode: 'laps',
				targetMeters: 1,
				commuteCountsTowardTarget: true,
				commuteOneWayMeters: 600,
				commuteRoundTripGainMeters: 80
			})
		).toBe(false);
	});
});

describe('ridePointCounts', () => {
	function plan(
		loop: Gpx,
		laps: number,
		commute: Gpx | null = null,
		commuteOnly = false
	): DownloadPlan {
		return {
			loop,
			laps,
			name: 'Ride',
			markers: true,
			commute,
			commuteOnly
		};
	}

	function expectFullLine(input: DownloadPlan) {
		const built = buildDownload(input);
		const counts = ridePointCounts(input);
		expect(counts.outputPoints).toBe(built.tracks[0].points.length);
		expect(counts.outputPoints).toBeGreaterThan(0);
	}

	it('matches the downloaded line for loops, open routes, and commutes', () => {
		const loop = parseGpx(fixture('simple_loop'));
		const open = parseGpx(fixture('point_to_point'));
		const commute = parseGpx(fixture('commute_segment'));
		expectFullLine(plan(loop, 1));
		expectFullLine(plan(loop, 3));
		expectFullLine(plan(open, 2));
		expectFullLine(plan(loop, 1, commute));
		expectFullLine(plan(loop, 3, commute));
		expectFullLine(plan(loop, 1, commute, true));
	});

	it('counts an offset commute without dropping the jump', () => {
		const loop = parseGpx(fixture('simple_loop'));
		const commute = parseGpx(`<?xml version="1.0"?>
<gpx version="1.1" creator="x" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>off</name><trkseg>
    <trkpt lat="4" lon="4"/><trkpt lat="5" lon="5"/>
  </trkseg></trk>
</gpx>`);
		expectFullLine(plan(loop, 1, commute));
		expect(ridePointCounts(plan(loop, 1, commute)).outputPoints).toBe(9);
	});

	it('reports a stitch past 50,000 points without clamping the count', () => {
		const points = Array.from({ length: 501 }, () => ({ lat: 1, lon: 2, ele: 10 }));
		const loop: Gpx = { tracks: [{ name: 'Dense', points }], waypoints: [], routes: [] };
		// Markers off: this coincident-point track is zero-length, so 100 lap
		// pins cannot be spaced on it (see repeat.test.ts). This test is only
		// about point counts past the budget, which markers do not change.
		const densePlan = { ...plan(loop, 100), markers: false };
		const counts = ridePointCounts(densePlan);
		expect(counts.sourcePoints).toBe(501);
		expect(counts.outputPoints).toBe(50_001);
		expect(buildDownload(densePlan).tracks[0].points).toHaveLength(50_001);
	});
});
