import { describe, expect, it } from 'vitest';
import {
	parseGpx,
	repeat,
	outAndBack,
	serializeGpx,
	lapPinStepMeters,
	LapCapExceededError,
	LapPinsUnplaceableError
} from '$lib/gpx';
import { haversine } from '$lib/gpx/geo';
import { fixture } from './fixtures';

describe('repeat', () => {
	it('n=1 returns same point count', () => {
		const gpx = parseGpx(fixture('simple_loop'));
		const result = repeat(gpx, { mode: { type: 'count', n: 1 }, lapWaypoints: false });
		expect(result.tracks[0].points).toHaveLength(gpx.tracks[0].points.length);
	});

	it('n=2 dedupes seam (m+1 input → 2m+1 output)', () => {
		const gpx = parseGpx(fixture('simple_loop')); // 5 points (m=4)
		const result = repeat(gpx, { mode: { type: 'count', n: 2 }, lapWaypoints: false });
		expect(result.tracks[0].points).toHaveLength(2 * 4 + 1); // 9
	});

	it('rejoins an open repeat at the original first point', () => {
		const gpx = parseGpx(fixture('point_to_point'));
		const src = gpx.tracks[0].points;
		const result = repeat(gpx, { mode: { type: 'count', n: 2 }, lapWaypoints: false });
		const out = result.tracks[0].points;
		expect(out).toHaveLength(src.length * 2);
		expect(out[src.length - 1]).toEqual(src[src.length - 1]);
		expect(out[src.length]).toEqual(src[0]);
	});

	it('n=3 dedupes two seams', () => {
		const gpx = parseGpx(fixture('simple_loop')); // m=4
		const result = repeat(gpx, { mode: { type: 'count', n: 3 }, lapWaypoints: false });
		expect(result.tracks[0].points).toHaveLength(3 * 4 + 1); // 13
	});

	it('preserves coordinates in expected concatenation order', () => {
		const gpx = parseGpx(fixture('simple_loop'));
		const result = repeat(gpx, { mode: { type: 'count', n: 2 }, lapWaypoints: false });
		const pts = result.tracks[0].points;
		// First lap: pts 0..4. Second lap reuses pts 1..4 (4 points).
		expect(pts[0]).toEqual(gpx.tracks[0].points[0]);
		expect(pts[4]).toEqual(gpx.tracks[0].points[4]);
		expect(pts[5]).toEqual(gpx.tracks[0].points[1]);
		expect(pts[8]).toEqual(gpx.tracks[0].points[4]);
	});

	it('applies default name suffix "xN"', () => {
		const gpx = parseGpx(fixture('simple_loop'));
		const result = repeat(gpx, { mode: { type: 'count', n: 7 }, lapWaypoints: false });
		expect(result.tracks[0].name).toBe('Kent Square Loop x7');
	});

	it('respects nameOverride exactly', () => {
		const gpx = parseGpx(fixture('simple_loop'));
		const result = repeat(gpx, {
			mode: { type: 'count', n: 3 },
			lapWaypoints: false,
			nameOverride: 'My Big Ride'
		});
		expect(result.tracks[0].name).toBe('My Big Ride');
	});

	it('repeats multiple tracks independently', () => {
		const xml = `<?xml version="1.0"?>
<gpx version="1.1" creator="x" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>A</name><trkseg>
    <trkpt lat="0" lon="0"/><trkpt lat="1" lon="0"/><trkpt lat="0" lon="0"/>
  </trkseg></trk>
  <trk><name>B</name><trkseg>
    <trkpt lat="5" lon="5"/><trkpt lat="6" lon="5"/><trkpt lat="5" lon="5"/>
  </trkseg></trk>
</gpx>`;
		const gpx = parseGpx(xml);
		const result = repeat(gpx, { mode: { type: 'count', n: 2 }, lapWaypoints: false });
		expect(result.tracks).toHaveLength(2);
		expect(result.tracks[0].name).toBe('A x2');
		expect(result.tracks[1].name).toBe('B x2');
		expect(result.tracks[0].points).toHaveLength(5);
		expect(result.tracks[1].points).toHaveLength(5);
	});

	it('passes routes through unchanged', () => {
		const gpx = parseGpx(fixture('with_route'));
		const result = repeat(gpx, { mode: { type: 'count', n: 2 }, lapWaypoints: false });
		expect(result.routes).toHaveLength(1);
		expect(result.routes[0].rawXml).toBe(gpx.routes[0].rawXml);
	});

	it('passes existing waypoints through unchanged', () => {
		const gpx = parseGpx(fixture('with_route'));
		const result = repeat(gpx, { mode: { type: 'count', n: 3 }, lapWaypoints: false });
		const original = gpx.waypoints[0];
		const survived = result.waypoints.find((w) => w.name === original.name);
		expect(survived).toBeDefined();
		expect(survived?.lat).toBe(original.lat);
	});

	it('adds lap waypoints with correct names (single track)', () => {
		const gpx = parseGpx(fixture('simple_loop'));
		const result = repeat(gpx, { mode: { type: 'count', n: 4 }, lapWaypoints: true });
		const names = result.waypoints.map((w) => w.name);
		expect(names).toEqual(['Lap 1 start', 'Lap 2 start', 'Lap 3 start', 'Lap 4 start']);
	});

	it('adds lap waypoints with correct names (multi-track)', () => {
		const xml = `<?xml version="1.0"?>
<gpx version="1.1" creator="x" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>A</name><trkseg>
    <trkpt lat="0" lon="0"/><trkpt lat="1" lon="0"/><trkpt lat="0" lon="0"/>
  </trkseg></trk>
  <trk><name>B</name><trkseg>
    <trkpt lat="5" lon="5"/><trkpt lat="6" lon="5"/><trkpt lat="5" lon="5"/>
  </trkseg></trk>
</gpx>`;
		const gpx = parseGpx(xml);
		const result = repeat(gpx, { mode: { type: 'count', n: 2 }, lapWaypoints: true });
		const names = result.waypoints.map((w) => w.name);
		expect(names).toContain('A x2 Lap 1 start');
		expect(names).toContain('A x2 Lap 2 start');
		expect(names).toContain('B x2 Lap 1 start');
		expect(names).toContain('B x2 Lap 2 start');
	});

	it('places one lap pin per lap, stepped along the loop from the seam', () => {
		const gpx = parseGpx(fixture('simple_loop'));
		const seam = gpx.tracks[0].points[0];
		const result = repeat(gpx, { mode: { type: 'count', n: 3 }, lapWaypoints: true });
		const pins = result.waypoints.filter((w) => w.type === 'Lap');
		expect(pins.map((w) => w.name)).toEqual(['Lap 1 start', 'Lap 2 start', 'Lap 3 start']);
		expect(pins[0].lat).toBe(seam.lat);
		expect(pins[0].lon).toBe(seam.lon);
		expect(pins[0].ele).toBe(seam.ele);

		const coords = pins.map((w) => `${w.lat},${w.lon}`);
		expect(new Set(coords).size).toBe(3);
		// The first segment of the fixture runs due north, so later pins stay on
		// that line and move a short way from the seam.
		for (const pin of pins.slice(1)) {
			expect(pin.lon).toBeCloseTo(seam.lon, 6);
			expect(pin.lat).toBeGreaterThan(seam.lat);
			expect(pin.lat).toBeLessThan(gpx.tracks[0].points[1].lat);
		}
		expect(pins[2].lat).toBeGreaterThan(pins[1].lat!);
	});

	it('keeps the 15 m lap pin step when the loop is long enough for it', () => {
		const gpx = parseGpx(fixture('simple_loop')); // ~390 m
		const result = repeat(gpx, { mode: { type: 'count', n: 2 }, lapWaypoints: true });
		const pins = result.waypoints.filter((w) => w.type === 'Lap');
		expect(pins).toHaveLength(2);
		expect(haversine(pins[0].lat, pins[0].lon, pins[1].lat, pins[1].lon)).toBeCloseTo(15, 0);
	});

	it('places 100 distinct lap pins on the 390 m loop at n=100, even after serialization', () => {
		const gpx = parseGpx(fixture('simple_loop'));
		const seam = gpx.tracks[0].points[0];
		const result = repeat(gpx, { mode: { type: 'count', n: 100 }, lapWaypoints: true });
		const pins = result.waypoints.filter((w) => w.type === 'Lap');
		expect(pins).toHaveLength(100);
		expect(pins[0].lat).toBe(seam.lat);
		expect(pins[0].lon).toBe(seam.lon);
		expect(new Set(pins.map((w) => `${w.lat},${w.lon}`)).size).toBe(100);
		for (let i = 1; i < pins.length; i++) {
			expect(haversine(pins[i - 1].lat, pins[i - 1].lon, pins[i].lat, pins[i].lon)).toBeGreaterThan(
				1
			);
		}
		const roundTripped = parseGpx(serializeGpx(result, 'test'));
		const rtPins = roundTripped.waypoints.filter((w) => w.type === 'Lap');
		expect(rtPins).toHaveLength(100);
		expect(new Set(rtPins.map((w) => `${w.lat},${w.lon}`)).size).toBe(100);
	});

	it('places distinct lap pins at n=27, where a fixed 15 m step first overflowed', () => {
		const gpx = parseGpx(fixture('simple_loop'));
		const result = repeat(gpx, { mode: { type: 'count', n: 27 }, lapWaypoints: true });
		const pins = result.waypoints.filter((w) => w.type === 'Lap');
		expect(pins).toHaveLength(27);
		expect(new Set(pins.map((w) => `${w.lat},${w.lon}`)).size).toBe(27);
	});

	it('derives the lap pin step from the loop length, with a 1 m floor', () => {
		expect(lapPinStepMeters(389.846, 100)).toBeCloseTo(389.846 / 200, 6);
		expect(lapPinStepMeters(389.846, 2)).toBe(15);
		expect(lapPinStepMeters(0, 1)).toBe(15);
		expect(lapPinStepMeters(0, 3)).toBeNull();
		expect(lapPinStepMeters(10, 100)).toBeNull();
	});

	it('refuses lap pins it cannot space on a tiny loop, instead of writing duplicates', () => {
		// ~2.2 m square: at n=2 the derived step is ~0.55 m, below the 1 m floor.
		const tiny = parseGpx(`<?xml version="1.0"?>
<gpx version="1.1" creator="x" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>tiny</name><trkseg>
    <trkpt lat="0" lon="0"/><trkpt lat="0.000005" lon="0"/>
    <trkpt lat="0.000005" lon="0.000005"/><trkpt lat="0" lon="0.000005"/>
    <trkpt lat="0" lon="0"/>
  </trkseg></trk>
</gpx>`);
		expect(() => repeat(tiny, { mode: { type: 'count', n: 2 }, lapWaypoints: true })).toThrow(
			LapPinsUnplaceableError
		);
		// Markers off: the same ride repeats fine, with no lap pins written.
		const bare = repeat(tiny, { mode: { type: 'count', n: 2 }, lapWaypoints: false });
		expect(bare.waypoints.filter((w) => w.type === 'Lap')).toHaveLength(0);
		// A single lap always fits at the seam.
		const one = repeat(tiny, { mode: { type: 'count', n: 1 }, lapWaypoints: true });
		expect(one.waypoints.filter((w) => w.type === 'Lap')).toHaveLength(1);
	});

	it('refuses lap pins on a zero-length loop for n > 1, but keeps the single n=1 pin', () => {
		const flat = parseGpx(`<?xml version="1.0"?>
<gpx version="1.1" creator="x" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>flat</name><trkseg>
    <trkpt lat="41.15" lon="-81.36"/><trkpt lat="41.15" lon="-81.36"/>
  </trkseg></trk>
</gpx>`);
		expect(() => repeat(flat, { mode: { type: 'count', n: 3 }, lapWaypoints: true })).toThrow(
			LapPinsUnplaceableError
		);
		const one = repeat(flat, { mode: { type: 'count', n: 1 }, lapWaypoints: true });
		const pins = one.waypoints.filter((w) => w.type === 'Lap');
		expect(pins).toHaveLength(1);
		expect(pins[0].lat).toBe(41.15);
	});

	it('keeps a single Turnaround on a one-lap out-and-back', () => {
		const gpx = parseGpx(fixture('point_to_point'));
		const mirrored = outAndBack(gpx, { turnaround: true });
		const result = repeat(mirrored, { mode: { type: 'count', n: 1 }, lapWaypoints: true });
		expect(result.waypoints.filter((w) => w.name === 'Turnaround')).toHaveLength(1);
		expect(result.waypoints.filter((w) => w.name === 'Lap 1 start')).toHaveLength(1);
	});

	it('copies waypoints that were already in the file', () => {
		const gpx = parseGpx(fixture('with_route'));
		const result = repeat(gpx, { mode: { type: 'count', n: 2 }, lapWaypoints: true });
		const trailhead = result.waypoints.find((w) => w.name === 'Trailhead');
		expect(trailhead?.lat).toBe(gpx.waypoints[0].lat);
		expect(result.waypoints.filter((w) => w.name === 'Lap 1 start')).toHaveLength(1);
	});

	it('minDistance mode: computes ceil(target / lapDistance)', () => {
		const gpx = parseGpx(fixture('simple_loop')); // lap ≈ 390m
		const result = repeat(gpx, {
			mode: { type: 'minDistance', targetMeters: 1000 },
			lapWaypoints: false
		});
		// ceil(1000 / ~390) = 3
		expect(result.tracks[0].name).toBe('Kent Square Loop x3');
	});

	it('minDistance mode: returns n=1 when target < lapDistance', () => {
		const gpx = parseGpx(fixture('simple_loop'));
		const result = repeat(gpx, {
			mode: { type: 'minDistance', targetMeters: 50 },
			lapWaypoints: false
		});
		expect(result.tracks[0].name).toBe('Kent Square Loop x1');
	});

	it('minDistance mode: throws LapCapExceededError when n > MAX_LAPS', () => {
		const gpx = parseGpx(fixture('simple_loop')); // lap ≈ 390m → 101 laps ≈ 39.4km
		expect(() =>
			repeat(gpx, {
				mode: { type: 'minDistance', targetMeters: 100_000 }, // 100km
				lapWaypoints: false
			})
		).toThrow(LapCapExceededError);
	});

	describe('with commute', () => {
		it('prepends commute and appends reversed commute around 1 lap (coincident seam)', () => {
			const gpx = parseGpx(fixture('simple_loop')); // 5 points; first == last (closed loop)
			const commute = parseGpx(fixture('commute_segment')); // 3 points; ends at loop start
			const result = repeat(gpx, {
				mode: { type: 'count', n: 1 },
				lapWaypoints: false,
				commute
			});
			// commute (3) + lap-start-deduped lap (4) + reversed commute first-deduped (2)
			// = 3 + 4 + 2 = 9 points
			expect(result.tracks[0].points).toHaveLength(9);
			const pts = result.tracks[0].points;
			const cm = commute.tracks[0].points;
			// First three points are the commute, in order.
			expect(pts[0]).toEqual(cm[0]);
			expect(pts[1]).toEqual(cm[1]);
			expect(pts[2]).toEqual(cm[2]);
			// Last three points are the reversed commute.
			expect(pts[pts.length - 1]).toEqual(cm[0]);
			expect(pts[pts.length - 2]).toEqual(cm[1]);
			expect(pts[pts.length - 3]).toEqual(cm[2]);
		});

		it('prepends commute around N=3 laps and preserves lap point count', () => {
			const gpx = parseGpx(fixture('simple_loop')); // m=4 → N=3 laps = 13 points
			const commute = parseGpx(fixture('commute_segment')); // 3 points, coincident seam
			const result = repeat(gpx, {
				mode: { type: 'count', n: 3 },
				lapWaypoints: false,
				commute
			});
			// 3 (commute) + 13 (laps; first deduped vs commute end) − 1
			// + 3 (reversed commute; first deduped vs lap end) − 1
			// = 3 + 12 + 2 = 17
			expect(result.tracks[0].points).toHaveLength(17);
		});

		it('puts lap 1 on the loop join, not back at the driveway', () => {
			const gpx = parseGpx(fixture('simple_loop'));
			const commute = parseGpx(fixture('commute_segment'));
			const seam = gpx.tracks[0].points[0];
			const driveway = commute.tracks[0].points[0];
			const result = repeat(gpx, {
				mode: { type: 'count', n: 3 },
				lapWaypoints: true,
				commute
			});
			const lapWpts = result.waypoints.filter((w) => w.type === 'Lap');
			expect(lapWpts.map((w) => w.name)).toEqual(['Lap 1 start', 'Lap 2 start', 'Lap 3 start']);
			expect(lapWpts[0].lat).toBe(seam.lat);
			expect(lapWpts[0].lon).toBe(seam.lon);
			expect(lapWpts[0].lat).not.toBe(driveway.lat);
			const coords = new Set(lapWpts.map((w) => `${w.lat},${w.lon}`));
			expect(coords.size).toBe(3);
		});

		it('non-coincident seam concatenates without dropping a point', () => {
			const gpx = parseGpx(fixture('simple_loop'));
			// Commute whose end (5,5) does not match the loop start (41.15, -81.36).
			const offsetCommute = parseGpx(`<?xml version="1.0"?>
<gpx version="1.1" creator="x" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>off</name><trkseg>
    <trkpt lat="4" lon="4"/><trkpt lat="5" lon="5"/>
  </trkseg></trk>
</gpx>`);
			const result = repeat(gpx, {
				mode: { type: 'count', n: 1 },
				lapWaypoints: false,
				commute: offsetCommute
			});
			// 2 (commute) + 5 (lap, no dedupe) + 2 (reversed commute, no dedupe) = 9
			expect(result.tracks[0].points).toHaveLength(9);
			// First commute point intact, last point is the commute's first (since reversed).
			expect(result.tracks[0].points[0]).toEqual(offsetCommute.tracks[0].points[0]);
			expect(result.tracks[0].points[8]).toEqual(offsetCommute.tracks[0].points[0]);
		});
	});
});
