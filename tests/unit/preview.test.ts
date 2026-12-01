import { describe, expect, it } from 'vitest';
import { buildPreview, computeSummary, frameOf, parseGpx, repeat, steepestWindow } from '$lib/gpx';
import type { Gpx, TrackPoint } from '$lib/gpx';
import { fixture } from './fixtures';

function commands(d: string): number {
	return d.split(/[ML]/).filter((part) => part.trim().length > 0).length;
}

function drawnPoints(track: { out: string; laps: string; home: string }): number {
	const joins = (track.out ? 1 : 0) + (track.home ? 1 : 0);
	return commands(track.out) + commands(track.laps) + commands(track.home) - joins;
}

function rideOf(name: string, laps: number, commute?: Gpx): Gpx {
	const gpx = parseGpx(fixture(name));
	return repeat(gpx, {
		mode: { type: 'count', n: laps },
		lapWaypoints: true,
		commute
	});
}

describe('preview', () => {
	it('uses the same grade window as the summary', () => {
		const gpx = parseGpx(fixture('simple_loop'));
		const window = steepestWindow(gpx.tracks[0].points);
		expect(window).not.toBeNull();
		expect(window?.start).toBe(0);
		expect(window?.gradePct).toBeCloseTo(computeSummary(gpx, 'km').tracks[0].maxGradientPct, 8);
	});

	it('reports no grade window for a line shorter than 100 m', () => {
		const pts: TrackPoint[] = [
			{ lat: 0, lon: 0, ele: 0 },
			{ lat: 0.0003, lon: 0, ele: 10 }
		];
		expect(steepestWindow(pts)).toBeNull();
	});

	it('draws every point of a repeated loop once, and the steep window once per lap', () => {
		const loop = parseGpx(fixture('simple_loop'));
		const ride = rideOf('simple_loop', 3);
		const preview = buildPreview(
			ride,
			loop.tracks.map((t) => t.points),
			null
		);
		expect(preview.pointCount).toBe(ride.tracks[0].points.length);
		expect(preview.pointCount).toBe(13);
		expect(drawnPoints(preview.tracks[0])).toBe(13);
		expect(preview.tracks[0].out).toBe('');
		expect(preview.tracks[0].home).toBe('');
		expect(preview.tracks[0].steep).toHaveLength(3);
		expect(preview.profile).not.toBeNull();
		expect(preview.profile?.steep).toHaveLength(3);
		expect(preview.pins.map((pin) => pin.name)).toEqual([
			'Lap 1 start',
			'Lap 2 start',
			'Lap 3 start'
		]);
	});

	it('colors the commute out, the laps, and the ride home as one line', () => {
		const loop = parseGpx(fixture('simple_loop'));
		const commute = parseGpx(fixture('commute_segment'));
		const ride = rideOf('simple_loop', 2, commute);
		const preview = buildPreview(
			ride,
			loop.tracks.map((t) => t.points),
			commute.tracks[0].points
		);
		const track = preview.tracks[0];
		expect(preview.pointCount).toBe(ride.tracks[0].points.length);
		expect(drawnPoints(track)).toBe(preview.pointCount);
		expect(track.out.length).toBeGreaterThan(0);
		expect(track.laps.length).toBeGreaterThan(0);
		expect(track.home.length).toBeGreaterThan(0);
	});

	it('keeps an open repeat and an offset commute the same length as the download', () => {
		const loop = parseGpx(fixture('point_to_point'));
		const commute: Gpx = {
			tracks: [
				{
					name: 'Across town',
					points: [
						{ lat: 41.0, lon: -81.36, ele: 200 },
						{ lat: 41.02, lon: -81.36, ele: 220 }
					]
				}
			],
			waypoints: [],
			routes: []
		};
		const ride = repeat(loop, { mode: { type: 'count', n: 2 }, lapWaypoints: false, commute });
		const preview = buildPreview(
			ride,
			loop.tracks.map((t) => t.points),
			commute.tracks[0].points
		);
		expect(preview.pointCount).toBe(ride.tracks[0].points.length);
		expect(drawnPoints(preview.tracks[0])).toBe(preview.pointCount);
		expect(preview.tracks[0].out.length).toBeGreaterThan(0);
		expect(preview.tracks[0].home.length).toBeGreaterThan(0);
	});

	it('breaks the elevation profile across a gap instead of dropping to sea level', () => {
		const points: TrackPoint[] = [
			{ lat: 0, lon: 0, ele: 100 },
			{ lat: 0.001, lon: 0 },
			{ lat: 0.002, lon: 0, ele: 110 }
		];
		const ride: Gpx = { tracks: [{ name: 'Gap', points }], waypoints: [], routes: [] };
		const preview = buildPreview(ride, [points], null);
		const line = preview.profile?.line ?? '';
		expect(line.match(/M/g)?.length).toBe(2);
	});

	it('says a file with no elevation has no profile', () => {
		const points: TrackPoint[] = [
			{ lat: 41.15, lon: -81.36 },
			{ lat: 41.151, lon: -81.36 },
			{ lat: 41.151, lon: -81.359 },
			{ lat: 41.15, lon: -81.36 }
		];
		const ride: Gpx = { tracks: [{ name: 'Flat', points }], waypoints: [], routes: [] };
		const preview = buildPreview(ride, [points], null);
		expect(preview.profile).toBeNull();
		expect(preview.pointCount).toBe(4);
	});

	it('puts north above south', () => {
		const frame = frameOf([
			{ lat: 10, lon: 0 },
			{ lat: 11, lon: 0 }
		]);
		expect(frame.xy({ lat: 11, lon: 0 }).y).toBeLessThan(frame.xy({ lat: 10, lon: 0 }).y);
	});
});
