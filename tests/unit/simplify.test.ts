import { describe, expect, it } from 'vitest';
import { buildDownload, buildPreview, ridePointCounts, simplifyTrack } from '$lib/gpx';
import type { Gpx, TrackPoint } from '$lib/gpx';

const EARTH_RADIUS_M = 6371008.8;

function northOf(meters: number): number {
	return (meters / EARTH_RADIUS_M) * (180 / Math.PI);
}

function point(lat: number, lon: number, ele?: number): TrackPoint {
	return ele === undefined ? { lat, lon } : { lat, lon, ele };
}

describe('simplifyTrack', () => {
	it('drops points that sit on the line and reports no gap', () => {
		const line = [0, 1, 2, 3, 4].map((i) => point(0, i * 0.001, 10 + i));
		const result = simplifyTrack(line, 2);
		expect(result.points.map((p) => p.lon)).toEqual([0, 0.004]);
		expect(result.points.map((p) => p.ele)).toEqual([10, 14]);
		expect(result.toleranceMeters).toBe(0);
		expect(line).toHaveLength(5);
	});

	it('names how far a removed point sat from the new line', () => {
		const line = [point(0, 0, 5), point(northOf(100), 0.0005, 80), point(0, 0.001, 9)];
		const dropped = simplifyTrack(line, 2);
		expect(dropped.points).toHaveLength(2);
		expect(dropped.points[0]?.ele).toBe(5);
		expect(dropped.points[1]?.ele).toBe(9);
		expect(dropped.toleranceMeters).toBeCloseTo(100, 0);

		const kept = simplifyTrack(line, 3);
		expect(kept.points).toHaveLength(3);
		expect(kept.points[1]?.ele).toBe(80);
		expect(kept.toleranceMeters).toBe(0);
	});

	it('keeps a closed loop closed and does not invent points', () => {
		const points: TrackPoint[] = [];
		const corners = [
			[0, 0],
			[0, 0.01],
			[0.01, 0.01],
			[0.01, 0]
		];
		for (let side = 0; side < corners.length; side++) {
			const [lat, lon] = corners[side];
			const [nextLat, nextLon] = corners[(side + 1) % corners.length];
			for (let step = 0; step < 4; step++) {
				const t = step / 4;
				points.push(point(lat + (nextLat - lat) * t, lon + (nextLon - lon) * t, 20));
			}
		}
		points.push(point(0, 0, 20));
		const result = simplifyTrack(points, 5);
		expect(result.points).toHaveLength(5);
		expect(result.points[0]).toEqual(points[0]);
		expect(result.points[result.points.length - 1]).toEqual(points[0]);
		expect(result.points.map((p) => [p.lat, p.lon])).toEqual([
			[0, 0],
			[0, 0.01],
			[0.01, 0.01],
			[0.01, 0],
			[0, 0]
		]);
		expect(result.toleranceMeters).toBe(0);
	});

	it('leaves a track alone when the target is already met', () => {
		const line = [point(0, 0), point(1, 0), point(1, 1)];
		const result = simplifyTrack(line, 10);
		expect(result.points).toEqual(line);
		expect(result.toleranceMeters).toBe(0);
		expect(result.points).not.toBe(line);
	});

	it('makes the repeated download use the simplified point count', () => {
		const points = [0, 1, 2, 3, 4].map((i) => point(0, i * 0.001));
		const simplified = simplifyTrack(points, 2);
		const loop: Gpx = {
			tracks: [{ name: 'Line', points: simplified.points }],
			waypoints: [],
			routes: []
		};
		const plan = {
			loop,
			laps: 3,
			name: 'Line',
			markers: false,
			commute: null,
			commuteOnly: false
		};
		const counts = ridePointCounts(plan);
		const downloaded = buildDownload(plan);
		expect(counts.outputPoints).toBe(downloaded.tracks[0]?.points.length);
		expect(counts.outputPoints).toBe(2 + 2 * 2);
		const preview = buildPreview(downloaded, [simplified.points], null, points);
		expect(preview.pointCount).toBe(counts.outputPoints);
		expect(preview.original.length).toBeGreaterThan(0);
		expect(preview.tracks[0]?.laps).not.toBe(preview.original);
	});
});
