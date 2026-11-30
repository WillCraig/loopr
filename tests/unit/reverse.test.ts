import { describe, expect, it } from 'vitest';
import {
	buildDownload,
	buildPreview,
	commuteJoin,
	computeSummary,
	downloadSuffix,
	outAndBack,
	parseGpx,
	repeat,
	reverseLoop,
	suggestedRideName
} from '$lib/gpx';
import type { Gpx, TrackPoint } from '$lib/gpx';
import { fixture } from './fixtures';

/** Closed loop whose start and end share a coordinate but not an elevation,
 *  so gain and loss are not the same number. */
const ASYMMETRIC = `<?xml version="1.0"?>
<gpx version="1.1" creator="x" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>Block</name><trkseg>
    <trkpt lat="41.1500" lon="-81.3600"><ele>100</ele></trkpt>
    <trkpt lat="41.1510" lon="-81.3600"><ele>150</ele></trkpt>
    <trkpt lat="41.1510" lon="-81.3590"><ele>140</ele></trkpt>
    <trkpt lat="41.1500" lon="-81.3590"><ele>130</ele></trkpt>
    <trkpt lat="41.1500" lon="-81.3600"><ele>120</ele></trkpt>
  </trkseg></trk>
</gpx>`;

function commuteEndingAt(point: TrackPoint): Gpx {
	return parseGpx(`<?xml version="1.0"?>
<gpx version="1.1" creator="x" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>Out</name><trkseg>
    <trkpt lat="${point.lat - 0.02}" lon="${point.lon - 0.02}"><ele>10</ele></trkpt>
    <trkpt lat="${point.lat - 0.01}" lon="${point.lon - 0.01}"><ele>20</ele></trkpt>
    <trkpt lat="${point.lat}" lon="${point.lon}"><ele>30</ele></trkpt>
  </trkseg></trk>
</gpx>`);
}

describe('reverseLoop', () => {
	it('keeps a closed loop closed, with the old penultimate point second', () => {
		const gpx = parseGpx(fixture('simple_loop'));
		const src = gpx.tracks[0].points;
		const reversed = reverseLoop(gpx).tracks[0].points;

		expect(reversed[0]).toEqual(src[0]);
		expect(reversed[reversed.length - 1]).toEqual(src[src.length - 1]);
		expect(reversed[1]).toEqual(src[src.length - 2]);
		expect(reversed).toHaveLength(src.length);
	});

	it('swaps gain and loss', () => {
		const gpx = parseGpx(ASYMMETRIC);
		const before = computeSummary(gpx, 'km').tracks[0];
		const after = computeSummary(reverseLoop(gpx), 'km').tracks[0];

		expect(before.elevationGain).not.toBeCloseTo(before.elevationLoss, 5);
		expect(after.elevationGain).toBeCloseTo(before.elevationLoss, 5);
		expect(after.elevationLoss).toBeCloseTo(before.elevationGain, 5);
	});

	it('still closes the seam when the reversed loop is repeated', () => {
		const gpx = parseGpx(fixture('simple_loop'));
		const reversed = reverseLoop(gpx);
		const once = reversed.tracks[0].points;
		const twice = repeat(reversed, { mode: { type: 'count', n: 2 }, lapWaypoints: false });
		const points = twice.tracks[0].points;

		expect(points).toHaveLength(2 * (once.length - 1) + 1);
		expect(points[once.length - 1]).toEqual(once[once.length - 1]);
		expect(points[once.length]).toEqual(once[1]);
	});

	it('swaps an open track before any out-and-back mirror', () => {
		const gpx = parseGpx(fixture('point_to_point'));
		const src = gpx.tracks[0].points;
		const reversed = reverseLoop(gpx).tracks[0].points;

		expect(reversed[0]).toEqual(src[src.length - 1]);
		expect(reversed[reversed.length - 1]).toEqual(src[0]);

		const mirrored = outAndBack(reverseLoop(gpx)).tracks[0].points;
		expect(mirrored[0]).toEqual(src[src.length - 1]);
		expect(mirrored[src.length - 1]).toEqual(src[0]);
		expect(mirrored[mirrored.length - 1]).toEqual(src[src.length - 1]);
		expect(mirrored).toHaveLength(src.length * 2 - 1);
	});

	it('does not mutate the input or reverse a commute passed beside it', () => {
		const gpx = parseGpx(fixture('simple_loop'));
		const before = gpx.tracks[0].points.map((point) => ({ ...point }));
		const loop = reverseLoop(gpx);
		expect(gpx.tracks[0].points).toEqual(before);

		const commute = parseGpx(fixture('commute_segment'));
		const ride = buildDownload({
			loop,
			laps: 2,
			name: 'Kent Square Loop reversed x2',
			markers: false,
			commute,
			commuteOnly: false
		});
		const points = ride.tracks[0].points;
		expect(points[0]).toEqual(commute.tracks[0].points[0]);
		expect(points[points.length - 1]).toEqual(commute.tracks[0].points[0]);
		expect(points[commute.tracks[0].points.length]).toEqual(loop.tracks[0].points[1]);
	});

	it('measures a commute join against the reversed start', () => {
		const open = parseGpx(fixture('point_to_point'));
		const src = open.tracks[0].points;
		const toStart = commuteEndingAt(src[0]);
		const toEnd = commuteEndingAt(src[src.length - 1]);
		const reversed = reverseLoop(open).tracks[0];

		expect(commuteJoin(open.tracks[0], toStart.tracks[0]).kind).toBe('meets');
		expect(commuteJoin(reversed, toStart.tracks[0]).kind).toBe('gap');
		expect(commuteJoin(reversed, toEnd.tracks[0]).kind).toBe('meets');
	});

	it('draws the reversed download, pins stepped the new way', () => {
		const gpx = parseGpx(fixture('simple_loop'));
		const seam = gpx.tracks[0].points[0];
		const loop = reverseLoop(gpx);
		const ride = buildDownload({
			loop,
			laps: 3,
			name: 'Kent Square Loop reversed x3',
			markers: true,
			commute: null,
			commuteOnly: false
		});
		const preview = buildPreview(
			ride,
			loop.tracks.map((track) => track.points),
			null
		);
		expect(preview.pointCount).toBe(ride.tracks[0].points.length);
		expect(ride.tracks[0].points[1]).toEqual(gpx.tracks[0].points[gpx.tracks[0].points.length - 2]);

		const pins = ride.waypoints.filter((wpt) => wpt.type === 'Lap');
		expect(pins[0].lat).toBe(seam.lat);
		expect(pins[0].lon).toBe(seam.lon);
		for (const pin of pins.slice(1)) {
			expect(pin.lat).toBeCloseTo(seam.lat, 6);
			expect(pin.lon).toBeGreaterThan(seam.lon);
		}
	});
});

describe('suggestedRideName', () => {
	const base = {
		trackName: 'Kent Square Loop',
		laps: 2,
		outAndBack: false,
		reversed: false,
		commuteOnly: false,
		commuteName: 'Home to Kent'
	};

	it("keeps today's name when the loop is not reversed", () => {
		expect(suggestedRideName(base)).toBe('Kent Square Loop x2');
		expect(
			suggestedRideName({ ...base, outAndBack: true, laps: 1, trackName: 'River Path North' })
		).toBe('River Path North out & back');
		expect(suggestedRideName({ ...base, commuteOnly: true })).toBe('Home to Kent out & back');
	});

	it('adds reversed unless the save is the commute by itself', () => {
		expect(suggestedRideName({ ...base, reversed: true })).toBe('Kent Square Loop reversed x2');
		expect(
			suggestedRideName({
				...base,
				reversed: true,
				outAndBack: true,
				laps: 1,
				trackName: 'River Path North'
			})
		).toBe('River Path North reversed out & back');
		expect(
			suggestedRideName({
				...base,
				reversed: true,
				outAndBack: true,
				laps: 3,
				trackName: 'River Path North'
			})
		).toBe('River Path North reversed out & back x3');
		expect(suggestedRideName({ ...base, reversed: true, commuteOnly: true })).toBe(
			'Home to Kent out & back'
		);
	});
});

describe('downloadSuffix', () => {
	const base = {
		laps: 2,
		outAndBack: false,
		reversed: false,
		namedByRider: false,
		commute: false,
		commuteOnly: false
	};

	it('keeps the existing stems', () => {
		expect(downloadSuffix(base)).toBe('-x2');
		expect(downloadSuffix({ ...base, commute: true })).toBe('-x2-with-commute');
		expect(downloadSuffix({ ...base, outAndBack: true, laps: 1 })).toBe('-out-and-back');
		expect(downloadSuffix({ ...base, outAndBack: true, laps: 3 })).toBe('-out-and-back-x3');
		expect(downloadSuffix({ ...base, commuteOnly: true, commute: true })).toBe('-commute-only');
	});

	it('adds -reversed until the rider types a name', () => {
		expect(downloadSuffix({ ...base, reversed: true })).toBe('-reversed-x2');
		expect(downloadSuffix({ ...base, reversed: true, namedByRider: true })).toBe('-x2');
		expect(downloadSuffix({ ...base, reversed: true, outAndBack: true, laps: 1 })).toBe(
			'-reversed-out-and-back'
		);
		expect(downloadSuffix({ ...base, reversed: true, commute: true })).toBe(
			'-reversed-x2-with-commute'
		);
		expect(downloadSuffix({ ...base, reversed: true, commuteOnly: true })).toBe('-commute-only');
	});
});
