import { describe, expect, it } from 'vitest';
import { haversine } from '$lib/gpx/geo';
import {
	buildDownload,
	closestAlong,
	commuteJoin,
	computeSummary,
	frameOf,
	loopIsClosed,
	parseGpx,
	reverseLoop,
	rotateLoop
} from '$lib/gpx';
import type { Gpx, TrackPoint } from '$lib/gpx';
import { fixture } from './fixtures';

function pathMeters(points: TrackPoint[]): number {
	let total = 0;
	for (let i = 1; i < points.length; i++) {
		total += haversine(points[i - 1].lat, points[i - 1].lon, points[i].lat, points[i].lon);
	}
	return total;
}

function commuteEndingAt(point: TrackPoint): Gpx {
	return parseGpx(`<?xml version="1.0"?>
<gpx version="1.1" creator="x" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>Out</name><trkseg>
    <trkpt lat="${point.lat - 0.02}" lon="${point.lon - 0.02}"><ele>10</ele></trkpt>
    <trkpt lat="${point.lat}" lon="${point.lon}"><ele>30</ele></trkpt>
  </trkseg></trk>
</gpx>`);
}

describe('rotateLoop', () => {
	it('moves a closed loop start by a stated distance and keeps the length', () => {
		const gpx = parseGpx(fixture('simple_loop'));
		const src = gpx.tracks[0].points;
		const along = haversine(src[0].lat, src[0].lon, src[1].lat, src[1].lon);
		const shifted = rotateLoop(gpx, along);
		const points = shifted.tracks[0].points;

		expect(loopIsClosed(points)).toBe(true);
		expect(points[0].lat).toBeCloseTo(src[1].lat, 6);
		expect(points[0].lon).toBeCloseTo(src[1].lon, 6);
		expect(points[0].ele).toBe(src[1].ele);
		expect(points[points.length - 1]).toEqual(points[0]);
		expect(pathMeters(points)).toBeCloseTo(pathMeters(src), 4);
		expect(computeSummary(shifted, 'km').tracks[0].totalDistance).toBeCloseTo(
			computeSummary(gpx, 'km').tracks[0].totalDistance,
			6
		);
	});

	it('leaves the loop alone when the distance is zero or a whole number of laps', () => {
		const gpx = parseGpx(fixture('simple_loop'));
		const src = gpx.tracks[0].points;
		expect(rotateLoop(gpx, 0).tracks[0].points[0]).toEqual(src[0]);
		expect(rotateLoop(gpx, pathMeters(src)).tracks[0].points[0]).toEqual(src[0]);
	});

	it('does not change an open track', () => {
		const gpx = parseGpx(fixture('point_to_point'));
		const shifted = rotateLoop(gpx, 500);
		expect(loopIsClosed(gpx.tracks[0].points)).toBe(false);
		expect(shifted.tracks[0].points).toEqual(gpx.tracks[0].points);
	});

	it('puts lap 2 on the new seam and keeps that seam when the loop is reversed', () => {
		const gpx = parseGpx(fixture('simple_loop'));
		const src = gpx.tracks[0].points;
		const along = haversine(src[0].lat, src[0].lon, src[1].lat, src[1].lon);
		const shifted = rotateLoop(gpx, along);
		const ride = buildDownload({
			loop: shifted,
			laps: 2,
			name: 'Shifted',
			markers: true,
			commute: null,
			commuteOnly: false
		});
		const lap1 = ride.waypoints.find((wpt) => wpt.name === 'Lap 1 start');
		const lap2 = ride.waypoints.find((wpt) => wpt.name === 'Lap 2 start');
		const seam = ride.tracks[0].points[0];

		expect(seam.lat).toBeCloseTo(src[1].lat, 6);
		expect(lap1?.lat).toBeCloseTo(seam.lat, 6);
		expect(lap1?.lon).toBeCloseTo(seam.lon, 6);
		expect(lap2).toBeDefined();
		expect(haversine(lap2!.lat, lap2!.lon, seam.lat, seam.lon)).toBeCloseTo(15, 0);
		expect(haversine(lap2!.lat, lap2!.lon, src[0].lat, src[0].lon)).toBeGreaterThan(50);

		const reversed = reverseLoop(shifted).tracks[0].points;
		expect(reversed[0]).toEqual(shifted.tracks[0].points[0]);
		expect(reversed[1]).toEqual(shifted.tracks[0].points[shifted.tracks[0].points.length - 2]);
		expect(pathMeters(reversed)).toBeCloseTo(pathMeters(src), 4);
	});

	it('moves the commute join to the new start', () => {
		const gpx = parseGpx(fixture('simple_loop'));
		const src = gpx.tracks[0];
		const along = haversine(
			src.points[0].lat,
			src.points[0].lon,
			src.points[1].lat,
			src.points[1].lon
		);
		const home = commuteEndingAt(src.points[0]);
		expect(commuteJoin(src, home.tracks[0]).kind).toBe('meets');

		const shifted = rotateLoop(gpx, along).tracks[0];
		expect(commuteJoin(shifted, home.tracks[0]).kind).not.toBe('meets');
		expect(commuteJoin(shifted, commuteEndingAt(shifted.points[0]).tracks[0]).kind).toBe('meets');
	});

	it('reports distance along the loop to the nearest point on the drawing', () => {
		const points = parseGpx(fixture('simple_loop')).tracks[0].points;
		const frame = frameOf(points);
		const mid = { lat: (points[0].lat + points[1].lat) / 2, lon: points[0].lon };
		const xy = frame.xy(mid);
		const hit = closestAlong(points, (point) => frame.xy(point), xy.x, xy.y);
		const half = haversine(points[0].lat, points[0].lon, points[1].lat, points[1].lon) / 2;

		expect(hit.meters).toBeCloseTo(half, 0);
		expect(hit.gap).toBeLessThan(1);
	});

	it('splits a segment without changing the loop length', () => {
		const gpx = parseGpx(fixture('simple_loop'));
		const src = gpx.tracks[0].points;
		const along = haversine(src[0].lat, src[0].lon, src[1].lat, src[1].lon) / 2;
		const points = rotateLoop(gpx, along).tracks[0].points;

		expect(points[0].lat).toBeGreaterThan(src[0].lat);
		expect(points[0].lat).toBeLessThan(src[1].lat);
		expect(points[0].lon).toBeCloseTo(src[0].lon, 6);
		expect(points[0].ele).toBeCloseTo(((src[0].ele ?? 0) + (src[1].ele ?? 0)) / 2, 5);
		expect(pathMeters(points)).toBeCloseTo(pathMeters(src), 4);
		expect(points).toHaveLength(src.length + 1);
	});
});
