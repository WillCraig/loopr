import { describe, expect, it } from 'vitest';
import {
	buildDownload,
	computeSummary,
	extractSingleLap,
	lapSeed,
	outAndBack,
	parseGpx,
	repeat,
	ridePointCounts
} from '$lib/gpx';
import type { Gpx, TrackPoint } from '$lib/gpx';
import { fixture } from './fixtures';

function pt(lat: number, lon: number, ele?: number): TrackPoint {
	return ele === undefined ? { lat, lon } : { lat, lon, ele };
}

function gpxOf(points: TrackPoint[], name = 'Track'): Gpx {
	return { tracks: [{ name, points }], waypoints: [], routes: [] };
}

/** Square seed A-B-C-D-A, ~111 m sides at the equator. */
const A = pt(0, 0, 100);
const B = pt(0.001, 0, 110);
const C = pt(0.001, 0.001, 105);
const D = pt(0, 0.001, 100);
const SEED: TrackPoint[] = [A, B, C, D, pt(0, 0, 100)];

/** Out along a stem, around a lump, back along the stem: A-B-A-C-A. */
const LOLLIPOP: TrackPoint[] = [
	pt(0, 0, 100),
	pt(0.002, 0, 130),
	pt(0, 0, 100),
	pt(0, 0.002, 115),
	pt(0, 0, 100)
];

function repeated(n: number): Gpx {
	return repeat(gpxOf(SEED), { mode: { type: 'count', n }, lapWaypoints: false });
}

describe('lapSeed detection', () => {
	it('reports a lollipop as one lap over the whole track', () => {
		const summary = computeSummary(gpxOf(LOLLIPOP), 'km').tracks[0];
		expect(summary.laps).toBe(1);
		expect(summary.distancePerLap).toBeCloseTo(summary.totalDistance, 10);
		expect(lapSeed(LOLLIPOP).points).toEqual(LOLLIPOP);
		expect(extractSingleLap(gpxOf(LOLLIPOP)).tracks[0].points).toEqual(LOLLIPOP);
	});

	it('reports a figure-of-eight as one lap', () => {
		// First loop A-B-C-A, second loop leaves A in a different direction.
		const eight = [
			A,
			pt(0.002, 0),
			pt(0.002, 0.002),
			pt(0, 0),
			pt(0, 0.002),
			pt(-0.002, 0.002),
			pt(0, 0)
		];
		expect(lapSeed(eight).laps).toBe(1);
		expect(computeSummary(gpxOf(eight), 'km').tracks[0].laps).toBe(1);
	});

	it('does not count a spurious continuation (A-B-A-B-C-A)', () => {
		// The second A continues to B once, but the rest does not follow suit.
		const spurious = [A, B, pt(0, 0), B, pt(0, 0.002), pt(0, 0)];
		expect(lapSeed(spurious).laps).toBe(1);
		expect(computeSummary(gpxOf(spurious), 'km').tracks[0].laps).toBe(1);
		expect(lapSeed(spurious).points).toEqual(spurious);
	});

	it('counts genuine closed repeats and slices out the seed', () => {
		const seedKm = computeSummary(gpxOf(SEED), 'km').tracks[0];
		const summary = computeSummary(repeated(3), 'km').tracks[0];
		expect(summary.laps).toBe(3);
		expect(summary.distancePerLap).toBeCloseTo(seedKm.totalDistance, 10);
		expect(lapSeed(repeated(3).tracks[0].points).points).toEqual(SEED);
		expect(extractSingleLap(repeated(3)).tracks[0].points).toEqual(SEED);
	});

	it('reports one lap for a single loop and for repeat(seed, 1)', () => {
		expect(computeSummary(gpxOf(SEED), 'km').tracks[0].laps).toBe(1);
		expect(computeSummary(repeated(1), 'km').tracks[0].laps).toBe(1);
		const open = parseGpx(fixture('point_to_point'));
		expect(
			computeSummary(repeat(open, { mode: { type: 'count', n: 1 }, lapWaypoints: false }), 'km')
				.tracks[0].laps
		).toBe(1);
	});

	it('counts open repeats correctly, including the final lap', () => {
		const open = parseGpx(fixture('point_to_point')); // 5 points, A-B-C-D-E
		const seedKm = computeSummary(open, 'km').tracks[0];
		for (const n of [2, 3]) {
			const r = repeat(open, { mode: { type: 'count', n }, lapWaypoints: false });
			const summary = computeSummary(r, 'km').tracks[0];
			expect(summary.laps).toBe(n);
			expect(summary.distancePerLap).toBeCloseTo(seedKm.totalDistance, 10);
			expect(extractSingleLap(r).tracks[0].points).toEqual(open.tracks[0].points);
		}
	});

	it('ignores elevation when verifying a repeat', () => {
		const points = repeated(3).tracks[0].points.map((p, i) =>
			i >= 5 ? { ...p, ele: (p.ele ?? 0) + 50 } : p
		);
		expect(lapSeed(points).laps).toBe(3);
	});

	it('falls back to one whole-track lap for a partial final lap', () => {
		// Two full laps plus B-C of a third: nothing is silently dropped.
		const partial = [...repeated(2).tracks[0].points, B, C];
		expect(lapSeed(partial).laps).toBe(1);
		expect(lapSeed(partial).points).toEqual(partial);
		const summary = computeSummary(gpxOf(partial), 'km').tracks[0];
		expect(summary.laps).toBe(1);
		expect(summary.distancePerLap).toBeCloseTo(summary.totalDistance, 10);
	});

	it('falls back to one lap when seams jitter beyond the tolerance', () => {
		// ~2 m of latitude at the interior seams: a real recorded lap pair
		// that does not copy-paste. ~1.8e-5 degrees, well past 1e-6.
		const jittered = repeated(3).tracks[0].points.map((p, i) =>
			i === 4 || i === 8 ? { ...p, lat: p.lat + 1.8e-5 } : p
		);
		expect(lapSeed(jittered).laps).toBe(1);
		expect(lapSeed(jittered).points).toEqual(jittered);
	});

	it('still verifies seams that sit within the tolerance', () => {
		const near = repeated(3).tracks[0].points.map((p, i) =>
			i === 4 || i === 8 ? { ...p, lat: p.lat + 5e-7 } : p
		);
		expect(lapSeed(near).laps).toBe(3);
	});

	it('extractSingleLap carries waypoints, routes, and metadata through', () => {
		const source = parseGpx(fixture('with_route'));
		const trip = repeat(source, { mode: { type: 'count', n: 3 }, lapWaypoints: false });
		const seeded = extractSingleLap(trip);
		expect(seeded.waypoints).toEqual(source.waypoints);
		expect(seeded.routes).toEqual(source.routes);
		expect(seeded.metadata).toEqual(source.metadata);
		expect(seeded.tracks[0].name).toBe(trip.tracks[0].name);
		expect(seeded.tracks[0].points).toEqual(source.tracks[0].points);
	});

	it('extractSingleLap does not mutate the input', () => {
		const source = repeated(3);
		const before = JSON.stringify(source);
		extractSingleLap(source);
		expect(JSON.stringify(source)).toBe(before);
	});
});

describe('card distance equals file distance, seeded sources', () => {
	function expectCardEqualsFile(source: Gpx, chosen: number, commute?: Gpx) {
		const seeded = extractSingleLap(source);
		const review = computeSummary(seeded, 'km', commute).tracks[0];
		const file = buildDownload({
			loop: seeded,
			laps: chosen,
			name: 'Ride',
			markers: false,
			commute: commute ?? null,
			commuteOnly: false
		});
		const fileSummary = computeSummary(file, 'km').tracks[0];

		const commuteKm = commute ? computeSummary(commute, 'km').tracks[0] : null;
		const commuteMeters = commuteKm ? commuteKm.totalDistance * 1000 : 0;
		const reviewMeters = review.distancePerLap * 1000 * chosen + 2 * commuteMeters;
		expect(fileSummary.totalDistance * 1000).toBeCloseTo(reviewMeters, 3);

		const commuteGain = commuteKm ? commuteKm.elevationGain + commuteKm.elevationLoss : 0;
		expect(fileSummary.elevationGain).toBeCloseTo(review.elevationGain * chosen + commuteGain, 3);

		return { seeded, file };
	}

	const sources: Array<[string, () => Gpx]> = [
		['lollipop', () => gpxOf(LOLLIPOP)],
		['simple loop', () => parseGpx(fixture('simple_loop'))],
		[
			'pre-recorded 3-lap source',
			() =>
				repeat(parseGpx(fixture('simple_loop')), {
					mode: { type: 'count', n: 3 },
					lapWaypoints: false
				})
		],
		[
			'repeated out-and-back source',
			() =>
				repeat(outAndBack(parseGpx(fixture('point_to_point'))), {
					mode: { type: 'count', n: 2 },
					lapWaypoints: false
				})
		]
	];

	it.each(sources)('%s: chosen 1 and 2 laps write what the card promises', (_name, make) => {
		for (const chosen of [1, 2]) expectCardEqualsFile(make(), chosen);
	});

	it('a 3-lap source chosen at 2 writes exactly 2 seed laps, not 6', () => {
		const source = repeated(3);
		const seeded = extractSingleLap(source);
		expect(seeded.tracks[0].points).toHaveLength(SEED.length);
		const file = buildDownload({
			loop: seeded,
			laps: 2,
			name: 'Ride',
			markers: false,
			commute: null,
			commuteOnly: false
		});
		// Closed seed of 5 points repeated twice: 2·(5−1)+1 points.
		expect(file.tracks[0].points).toHaveLength(9);
		expect(file.tracks[0].points).toEqual(repeated(2).tracks[0].points);
	});

	it('ridePointCounts matches the seeded download', () => {
		const seeded = extractSingleLap(
			repeat(parseGpx(fixture('simple_loop')), {
				mode: { type: 'count', n: 3 },
				lapWaypoints: false
			})
		);
		const plan = {
			loop: seeded,
			laps: 2,
			name: 'Ride',
			markers: false,
			commute: null,
			commuteOnly: false
		};
		const counts = ridePointCounts(plan);
		expect(counts.outputPoints).toBe(buildDownload(plan).tracks[0].points.length);
		expect(counts.sourcePoints).toBe(5);
		expect(counts.outputPoints).toBe(9);
	});

	it('distance mode on a 3-lap source lands the file on the target arithmetic', () => {
		const seeded = extractSingleLap(repeated(3));
		const perLapMeters = computeSummary(seeded, 'km').tracks[0].distancePerLap * 1000;
		const targetMeters = 1000;
		const chosen = Math.max(1, Math.ceil(targetMeters / perLapMeters));
		const { file } = expectCardEqualsFile(repeated(3), chosen);
		const fileMeters = computeSummary(file, 'km').tracks[0].totalDistance * 1000;
		expect(fileMeters).toBeGreaterThanOrEqual(targetMeters);
		expect(fileMeters - perLapMeters).toBeLessThan(targetMeters);
	});

	it('a commute on a 3-lap source is priced per seed lap plus the round trip', () => {
		const commute = parseGpx(fixture('commute_segment'));
		// commute_segment meets simple_loop's start exactly (coords and ele).
		expectCardEqualsFile(
			repeat(parseGpx(fixture('simple_loop')), {
				mode: { type: 'count', n: 3 },
				lapWaypoints: false
			}),
			2,
			commute
		);
	});
});
