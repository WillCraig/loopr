import { describe, expect, it } from 'vitest';
import { distToMeters, elevToMeters, formatDistanceInput, formatElevationInput } from '$lib/format';

describe('elevToMeters', () => {
	it('converts feet to meters (1 ft → 0.3048 m)', () => {
		expect(elevToMeters(1, 'mi')).toBeCloseTo(0.3048, 10);
	});

	it('meters identity: value passes through unchanged for km units', () => {
		expect(elevToMeters(100, 'km')).toBe(100);
	});

	it('Everest: 29 029 ft ≈ 8 848 m (within 5 m)', () => {
		expect(Math.abs(elevToMeters(29029, 'mi') - 8848)).toBeLessThan(5);
	});
});

describe('target inputs', () => {
	it('renders a stored mile target in kilometers and back as the same miles', () => {
		const meters = distToMeters(50, 'mi');
		expect(formatDistanceInput(meters, 'mi')).toBe('50');
		expect(formatDistanceInput(meters, 'km')).toBe('80.467');
		expect(formatDistanceInput(meters, 'mi')).toBe('50');
	});

	it('shows the 1,000 m climbing default as 3,281 ft', () => {
		expect(formatElevationInput(1000, 'mi')).toBe('3281');
		expect(formatElevationInput(1000, 'km')).toBe('1000');
	});
});
