import { describe, expect, it } from 'vitest';
import { computeSummary, parseGpx } from '$lib/gpx';
import { sampleGpxText } from '$lib/sample';
import {
	DEFAULT_CLIMBING_METERS,
	climbingAdjustmentNote,
	describePointBudget,
	effectiveClimbingTarget
} from '$lib/targets';

describe('effectiveClimbingTarget', () => {
	it('keeps 1,000 m when that fits in 100 laps', () => {
		expect(
			effectiveClimbingTarget({
				storedMeters: DEFAULT_CLIMBING_METERS,
				lapGainMeters: 20,
				edited: false
			})
		).toEqual({ meters: 1000, loweredFromLaps: null });
	});

	it('keeps one lap when the loop already climbs more than the default', () => {
		const target = effectiveClimbingTarget({
			storedMeters: DEFAULT_CLIMBING_METERS,
			lapGainMeters: 1500,
			edited: false
		});
		expect(target).toEqual({ meters: 1000, loweredFromLaps: null });
		expect(Math.ceil(target.meters / 1500)).toBe(1);
	});

	it('lowers an untouched default that would take more than 100 laps', () => {
		const target = effectiveClimbingTarget({
			storedMeters: DEFAULT_CLIMBING_METERS,
			lapGainMeters: 1,
			edited: false
		});
		expect(target).toEqual({ meters: 100, loweredFromLaps: 1000 });
		expect(Math.ceil(target.meters / 1)).toBe(100);
		expect(climbingAdjustmentNote(target, 'mi')).toContain('328');
		expect(climbingAdjustmentNote(target, 'mi')).toContain('1,000');
		expect(climbingAdjustmentNote(target, 'km')).toContain('100 m');
	});

	it('does not replace a target the rider edited', () => {
		expect(
			effectiveClimbingTarget({
				storedMeters: DEFAULT_CLIMBING_METERS,
				lapGainMeters: 1,
				edited: true
			})
		).toEqual({ meters: 1000, loweredFromLaps: null });
	});

	it('lets the sample climb at the default without passing 100 laps', () => {
		const gain = computeSummary(parseGpx(sampleGpxText()), 'km').tracks[0]?.elevationGain ?? 0;
		expect(gain).toBeGreaterThan(0);
		const target = effectiveClimbingTarget({
			storedMeters: DEFAULT_CLIMBING_METERS,
			lapGainMeters: gain,
			edited: false
		});
		expect(Math.ceil(target.meters / gain)).toBeLessThanOrEqual(100);
	});
});

describe('describePointBudget', () => {
	it('names the source count and the stitched count when either is over 50,000', () => {
		const source = describePointBudget({ sourcePoints: 50_001, outputPoints: 100_001 });
		expect(source?.title).toMatch(/too many points/i);
		expect(source?.detail).toContain('50,001');
		expect(source?.detail).toContain('100,001');
		expect(source?.detail).toContain('50,000');
		expect(source?.detail).toMatch(/not shortened/i);

		const stitch = describePointBudget({ sourcePoints: 501, outputPoints: 50_001 });
		expect(stitch?.detail).toContain('501');
		expect(stitch?.detail).toContain('50,001');
		expect(stitch?.detail).toContain('50,000');
		expect(stitch?.detail).toMatch(/not shortened/i);
	});

	it('allows a track that lands on the cap', () => {
		expect(describePointBudget({ sourcePoints: 50_000, outputPoints: 50_000 })).toBeNull();
	});
});
