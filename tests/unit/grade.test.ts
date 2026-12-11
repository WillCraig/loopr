import { describe, expect, it } from 'vitest';
import { steepestWindow } from '$lib/gpx';
import type { GradeWindow, TrackPoint } from '$lib/gpx';
import { haversine } from '$lib/gpx/geo';

const EARTH_RADIUS_M = 6371008.8;
const GRADE_WINDOW_M = 100;

/** A point `meters` due north of the equator. Omit `ele` to leave elevation out. */
function at(meters: number, ele?: number): TrackPoint {
	const lat = (meters / EARTH_RADIUS_M) * (180 / Math.PI);
	return ele === undefined ? { lat, lon: 0 } : { lat, lon: 0, ele };
}

/**
 * The original O(n × w) scan, kept here as the oracle. The O(n) rewrite in
 * `grade.ts` must return the same window (first-max wins ties, windows with a
 * missing elevation skipped, trailing partial windows ignored).
 */
function steepestWindowBruteForce(pts: TrackPoint[]): GradeWindow | null {
	let best: GradeWindow | null = null;
	let i = 0;
	while (i < pts.length - 1) {
		let dist = 0;
		let j = i + 1;
		while (j < pts.length && dist < GRADE_WINDOW_M) {
			dist += haversine(pts[j - 1].lat, pts[j - 1].lon, pts[j].lat, pts[j].lon);
			j++;
		}
		const end = j - 1;
		const startEle = pts[i]?.ele;
		const endEle = pts[end]?.ele;
		const hasElevation = Array.from({ length: end - i + 1 }, (_, k) => pts[i + k]).every(
			(p) => p?.ele !== undefined
		);
		if (dist >= GRADE_WINDOW_M && startEle !== undefined && endEle !== undefined && hasElevation) {
			const gradePct = Math.abs((endEle - startEle) / dist) * 100;
			if (!best || gradePct > best.gradePct) {
				best = { start: i, end, gradePct };
			}
		}
		i++;
	}
	return best;
}

describe('steepestWindow', () => {
	it('keeps the first window when grades tie', () => {
		// Two 10% windows (0→12 over 120 m, later 0→12 again); the first wins.
		const pts = [at(0, 0), at(120, 12), at(240, 0), at(360, 0), at(480, 12)];
		const window = steepestWindow(pts);
		expect(window?.start).toBe(0);
		expect(window?.end).toBe(1);
		expect(window?.gradePct).toBeCloseTo(10, 5);
	});

	it('skips a window that touches a point with no elevation', () => {
		// The 0→360 m span looks steepest but crosses the missing sample; the
		// known 120 m step (100→130) is the steepest honest window.
		const pts = [at(0, 100), at(120, 130), at(240), at(360, 500)];
		const window = steepestWindow(pts);
		expect(window?.start).toBe(0);
		expect(window?.end).toBe(1);
		expect(window?.gradePct).toBeCloseTo(25, 0);
	});

	it('ignores a trailing span shorter than 100 m', () => {
		const pts = [at(0, 0), at(150, 15), at(180, 90)];
		const window = steepestWindow(pts);
		expect(window?.start).toBe(0);
		expect(window?.gradePct).toBeCloseTo(10, 5);
		expect(steepestWindow([at(0, 0), at(50, 50)])).toBeNull();
	});

	it('returns null when no point has elevation', () => {
		expect(steepestWindow([at(0), at(150), at(300)])).toBeNull();
		expect(steepestWindow([])).toBeNull();
		expect(steepestWindow([at(0, 10)])).toBeNull();
	});

	it('matches the brute-force scan on randomized tracks', () => {
		// Deterministic LCG so failures reproduce.
		let seed = 42;
		const rand = () => {
			seed = (seed * 1664525 + 1013904223) >>> 0;
			return seed / 0x100000000;
		};
		for (let trial = 0; trial < 200; trial++) {
			const count = Math.floor(rand() * 90);
			const pts: TrackPoint[] = [];
			let meters = 0;
			let ele = 100;
			for (let i = 0; i < count; i++) {
				if (i > 0) {
					// Include 0 m steps (stacked points) and dense sub-meter steps.
					meters += rand() < 0.1 ? 0 : 0.3 + rand() * 6;
					ele += (rand() - 0.5) * 8;
				}
				pts.push(rand() < 0.15 ? at(meters) : at(meters, Math.round(ele * 10) / 10));
			}
			const expected = steepestWindowBruteForce(pts);
			const actual = steepestWindow(pts);
			if (expected === null) {
				expect(actual).toBeNull();
			} else {
				expect(actual?.start).toBe(expected.start);
				expect(actual?.end).toBe(expected.end);
				expect(actual?.gradePct).toBeCloseTo(expected.gradePct, 6);
			}
		}
	});

	it('finds the grade on a dense 60,000-point line', () => {
		// 1 m spacing: the old scan re-summed ~100 steps for every start point.
		// A constant 10% slope makes every window grade the same (up to float
		// noise in the prefix sums, which can pick any tied start).
		const pts = Array.from({ length: 60_000 }, (_, i) => at(i, i * 0.1));
		const window = steepestWindow(pts);
		expect(window).not.toBeNull();
		expect(window?.gradePct).toBeCloseTo(10, 3);
	});
});
