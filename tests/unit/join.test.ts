import { describe, expect, it } from 'vitest';
import { commuteJoin, reverseCommute } from '$lib/gpx/join';
import { computeSummary, parseGpx } from '$lib/gpx';
import type { Track, TrackPoint } from '$lib/gpx';
import { fixture } from './fixtures';

function line(lats: number[]): Track {
	const points: TrackPoint[] = lats.map((lat) => ({ lat, lon: 0, ele: lat * 100 }));
	return { name: 'line', points };
}

describe('commuteJoin', () => {
	it('does not ask when the commute already ends on the loop', () => {
		const loop = parseGpx(fixture('simple_loop')).tracks[0];
		const commute = parseGpx(fixture('commute_segment')).tracks[0];
		expect(commuteJoin(loop, commute)).toEqual({ kind: 'meets' });
	});

	it('offers a flip when the commute starts on the loop and ends away from it', () => {
		const loop = parseGpx(fixture('simple_loop'));
		const homeToLoop = parseGpx(fixture('commute_segment'));
		const loopToHome = reverseCommute(homeToLoop);
		expect(commuteJoin(loop.tracks[0], loopToHome.tracks[0]).kind).toBe('flip');
		expect(commuteJoin(loop.tracks[0], reverseCommute(loopToHome).tracks[0]).kind).toBe('meets');

		const leavingHome = computeSummary(loop, 'km', homeToLoop).commute!;
		const leavingLoop = computeSummary(loop, 'km', loopToHome).commute!;
		expect(leavingLoop.elevationGain).toBeCloseTo(leavingHome.elevationLoss, 5);
		expect(leavingLoop.elevationLoss).toBeCloseTo(leavingHome.elevationGain, 5);
	});

	it('reports the gap when neither end meets the loop', () => {
		const loop = parseGpx(fixture('simple_loop')).tracks[0];
		const commute = line([41.0, 41.01]);
		const join = commuteJoin(loop, commute);
		expect(join.kind).toBe('gap');
		if (join.kind === 'gap') expect(join.gapMeters).toBeGreaterThan(100);
	});

	it('treats a gap inside the larger of 100 m and 2% of the shorter leg as meeting', () => {
		const loop = line([0, 0.09]);
		const meets = line([-0.09, -0.0013]);
		const misses = line([-0.09, -0.003]);
		expect(commuteJoin(loop, meets).kind).toBe('meets');
		expect(commuteJoin(loop, misses).kind).toBe('gap');
	});
});
