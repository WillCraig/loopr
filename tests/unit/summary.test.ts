import { describe, expect, it } from 'vitest';
import {
	parseGpx,
	repeat,
	computeSummary,
	computeSummaryMeters,
	trackSummaryInUnits
} from '$lib/gpx';
import { fixture } from './fixtures';

const M_PER_MI = 1609.344;
const M_PER_FT = 0.3048;
const EARTH_RADIUS_M = 6371008.8;

/** A point `meters` due north of the equator. Omit `ele` to leave elevation out. */
function at(meters: number, ele?: number): { lat: number; lon: number; ele?: number } {
	const lat = (meters / EARTH_RADIUS_M) * (180 / Math.PI);
	return ele === undefined ? { lat, lon: 0 } : { lat, lon: 0, ele };
}

function trackOf(points: { lat: number; lon: number; ele?: number }[]): string {
	const trkpts = points
		.map((p) => {
			const ele = p.ele === undefined ? '' : `<ele>${p.ele}</ele>`;
			return `<trkpt lat="${p.lat}" lon="${p.lon}">${ele}</trkpt>`;
		})
		.join('');
	return `<?xml version="1.0"?><gpx version="1.1" creator="x" xmlns="http://www.topografix.com/GPX/1/1"><trk><trkseg>${trkpts}</trkseg></trk></gpx>`;
}

describe('summary', () => {
	it('total distance matches haversine sum', () => {
		const gpx = parseGpx(fixture('simple_loop')); // ~390m square loop
		const summary = computeSummary(gpx, 'km');
		// 0.001° lat ~= 111.2m, 0.001° lon at lat 41° ~= 83.9m → total ≈ 0.390km
		expect(summary.tracks[0].totalDistance).toBeGreaterThan(0.38);
		expect(summary.tracks[0].totalDistance).toBeLessThan(0.4);
	});

	it('elevation gain sums positive deltas', () => {
		const gpx = parseGpx(fixture('simple_loop')); // deltas: +20, -10, -5, -5
		const summary = computeSummary(gpx, 'km');
		expect(summary.tracks[0].elevationGain).toBeCloseTo(20, 5);
	});

	it('elevation loss sums absolute negative deltas', () => {
		const gpx = parseGpx(fixture('simple_loop')); // losses: 10 + 5 + 5 = 20
		const summary = computeSummary(gpx, 'km');
		expect(summary.tracks[0].elevationLoss).toBeCloseTo(20, 5);
	});

	it('max gradient computed over 100m window', () => {
		const gpx = parseGpx(fixture('simple_loop'));
		const summary = computeSummary(gpx, 'km');
		// Steepest 100m: 20m rise across 111m → ~18.0%
		expect(summary.tracks[0].maxGradientPct).toBeGreaterThan(17);
		expect(summary.tracks[0].maxGradientPct).toBeLessThan(19);
	});

	it('skips windows shorter than 100m at end', () => {
		// Two points only 50m apart → no window ever reaches 100m.
		const xml = `<?xml version="1.0"?>
<gpx version="1.1" creator="x" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><trkseg>
    <trkpt lat="0" lon="0"><ele>0</ele></trkpt>
    <trkpt lat="0.0004491" lon="0"><ele>50</ele></trkpt>
  </trkseg></trk>
</gpx>`;
		const gpx = parseGpx(xml);
		const summary = computeSummary(gpx, 'km');
		expect(summary.tracks[0].maxGradientPct).toBe(0);
	});

	it('units conversion: m → mi', () => {
		const gpx = parseGpx(fixture('simple_loop'));
		const km = computeSummary(gpx, 'km').tracks[0].totalDistance;
		const mi = computeSummary(gpx, 'mi').tracks[0].totalDistance;
		expect(mi).toBeCloseTo((km * 1000) / M_PER_MI, 4);
	});

	it('units conversion: m → km', () => {
		const gpx = parseGpx(fixture('simple_loop'));
		const summary = computeSummary(gpx, 'km');
		// totalDistance is in km; sanity-check it's roughly 0.39
		expect(summary.tracks[0].totalDistance).toBeCloseTo(0.39, 1);
		// elevation gain is in meters for km units
		expect(summary.tracks[0].elevationGain).toBeCloseTo(20, 4);
	});

	it('missing elevation treated as 0 silently', () => {
		const xml = `<?xml version="1.0"?>
<gpx version="1.1" creator="x" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><trkseg>
    <trkpt lat="0" lon="0"/>
    <trkpt lat="0.001" lon="0"/>
    <trkpt lat="0.002" lon="0"/>
  </trkseg></trk>
</gpx>`;
		const gpx = parseGpx(xml);
		const summary = computeSummary(gpx, 'km');
		expect(summary.tracks[0].elevationGain).toBe(0);
		expect(summary.tracks[0].elevationLoss).toBe(0);
		expect(summary.tracks[0].totalDistance).toBeGreaterThan(0);
	});

	it('does not book the jump across a gap in elevation as climbing', () => {
		// 100 m at 100 m, a point with no <ele>, then 250 m. The old sum read the
		// gap as 0 and booked 250 m of climb on the way back up.
		const gpx = parseGpx(trackOf([at(0, 100), at(120), at(240, 250)]));
		const summary = computeSummary(gpx, 'km').tracks[0];
		expect(summary.elevationGain).toBe(0);
		expect(summary.elevationLoss).toBe(0);
		expect(summary.unknownDistance).toBeCloseTo(0.24, 5);
		expect(summary.smoothedElevationGain).toBe(0);
		expect(summary.maxGradientPct).toBe(0);
	});

	it('keeps the known climb on either side of a gap and ignores the gap', () => {
		const gpx = parseGpx(trackOf([at(0, 100), at(120, 130), at(240), at(360, 500)]));
		const summary = computeSummary(gpx, 'km').tracks[0];
		expect(summary.elevationGain).toBeCloseTo(30, 5);
		expect(summary.elevationLoss).toBe(0);
		expect(summary.unknownDistance).toBeCloseTo(0.24, 5);
		expect(summary.smoothedElevationGain).toBeCloseTo(30, 5);
		// 30 m over the one known 120 m step. The gap is not a grade.
		expect(summary.maxGradientPct).toBeCloseTo(25, 0);
	});

	it('smooths gain over non-overlapping 100 m windows and keeps the raw sum', () => {
		// 25 m steps: 0, 8, 1, 9, 2. Raw climb is 16 m. One 100 m window nets +2.
		const gpx = parseGpx(
			trackOf([at(0, 0), at(25, 8), at(50, 1), at(75, 9), at(100, 2), at(150, 20)])
		);
		const summary = computeSummary(gpx, 'km').tracks[0];
		expect(summary.elevationGain).toBeCloseTo(16 + 18, 5);
		expect(summary.elevationLoss).toBeCloseTo(7 + 7, 5);
		// Window 0→100 m is +2. The next window starts at 100 m and is only 50 m, so it is dropped.
		expect(summary.smoothedElevationGain).toBeCloseTo(2, 5);
		expect(summary.smoothedElevationLoss).toBe(0);
		expect(summary.unknownDistance).toBe(0);
	});

	it('treats an elevation of 0 as a real sample', () => {
		const gpx = parseGpx(trackOf([at(0, 0), at(100, 20)]));
		const summary = computeSummary(gpx, 'km').tracks[0];
		expect(summary.elevationGain).toBeCloseTo(20, 5);
		expect(summary.unknownDistance).toBe(0);
		expect(summary.smoothedElevationGain).toBeCloseTo(20, 5);
	});

	it('converts smoothed gain and the unknown distance with the display units', () => {
		const gpx = parseGpx(trackOf([at(0, 0), at(100, 30), at(200)]));
		const summary = computeSummary(gpx, 'mi').tracks[0];
		expect(summary.smoothedElevationGain).toBeCloseTo(30 / M_PER_FT, 2);
		expect(summary.unknownDistance).toBeCloseTo(100 / M_PER_MI, 4);
	});

	it('excludes a commute gap from gain and still reports the known climb', () => {
		const loop = parseGpx(fixture('simple_loop'));
		const commute = parseGpx(trackOf([at(0, 10), at(100), at(200, 40)]));
		const summary = computeSummary(loop, 'km', commute);
		expect(summary.commute?.elevationGain).toBe(0);
		expect(summary.commute?.elevationLoss).toBe(0);
		expect(summary.commute?.unknownDistance).toBeCloseTo(0.2, 5);
		expect(summary.commute?.smoothedElevationGain).toBe(0);
	});

	it('distance per lap = total / laps', () => {
		const gpx = parseGpx(fixture('simple_loop'));
		const repeated = repeat(gpx, { mode: { type: 'count', n: 5 }, lapWaypoints: false });
		const summary = computeSummary(repeated, 'mi');
		expect(summary.tracks[0].laps).toBe(5);
		expect(summary.tracks[0].totalDistance / summary.tracks[0].laps).toBeCloseTo(
			summary.tracks[0].distancePerLap,
			6
		);
	});

	it('elevation in feet when units = mi', () => {
		const gpx = parseGpx(fixture('simple_loop'));
		const summary = computeSummary(gpx, 'mi');
		// 20m of gain ≈ 65.6ft
		expect(summary.tracks[0].elevationGain).toBeCloseTo(20 / M_PER_FT, 2);
	});

	it('meters summary converts to the same numbers as computeSummary', () => {
		const loop = parseGpx(fixture('simple_loop'));
		const commute = parseGpx(fixture('commute_segment'));
		const meters = computeSummaryMeters(loop, commute);
		const track = meters.tracks[0];

		const km = computeSummary(loop, 'km', commute);
		expect(track.totalMeters).toBeCloseTo(km.tracks[0].totalDistance * 1000, 6);
		expect(track.gainMeters).toBeCloseTo(km.tracks[0].elevationGain, 6);
		expect(track.unknownMeters).toBeCloseTo(km.tracks[0].unknownDistance * 1000, 6);
		expect(meters.commute?.distanceMeters).toBeCloseTo(km.commute!.distance * 1000, 6);
		expect(meters.commute?.gainMeters).toBeCloseTo(km.commute!.elevationGain, 6);

		const mi = trackSummaryInUnits(track, 'mi');
		expect(mi.totalDistance).toBeCloseTo(track.totalMeters / M_PER_MI, 6);
		expect(mi.distancePerLap).toBeCloseTo(track.totalMeters / track.laps / M_PER_MI, 6);
		expect(mi.elevationGain).toBeCloseTo(track.gainMeters / M_PER_FT, 6);
		expect(mi.maxGradientPct).toBe(track.maxGradientPct);
	});

	describe('commute', () => {
		it('omits commute block when no commute is supplied', () => {
			const gpx = parseGpx(fixture('simple_loop'));
			const summary = computeSummary(gpx, 'km');
			expect(summary.commute).toBeUndefined();
		});

		it('reports commute distance and elevation in display units', () => {
			const gpx = parseGpx(fixture('simple_loop'));
			const commute = parseGpx(fixture('commute_segment'));
			const summary = computeSummary(gpx, 'km', commute);
			expect(summary.commute).toBeDefined();
			expect(summary.commute!.distance).toBeGreaterThan(0);
			// commute_segment elevations: 295 → 297 → 300. Gain 5, loss 0.
			expect(summary.commute!.elevationGain).toBeCloseTo(5, 5);
			expect(summary.commute!.elevationLoss).toBeCloseTo(0, 5);
		});

		it('returns undefined commute block when commute track has fewer than 2 points', () => {
			const gpx = parseGpx(fixture('simple_loop'));
			const empty = { tracks: [{ points: [] }], waypoints: [], routes: [] };
			const summary = computeSummary(gpx, 'km', empty);
			expect(summary.commute).toBeUndefined();
		});
	});
});
