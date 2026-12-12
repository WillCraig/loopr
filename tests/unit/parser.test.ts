import { describe, expect, it } from 'vitest';
import { parseGpx, serializeGpx, GpxParseError, NoTrackError, TooFewPointsError } from '$lib/gpx';
import { fixture } from './fixtures';

function gpxWithTrackPoints(points: string, waypoints = ''): string {
	return `<?xml version="1.0"?>
<gpx version="1.1" creator="x" xmlns="http://www.topografix.com/GPX/1/1">
  ${waypoints}
  <trk><trkseg>${points}</trkseg></trk>
</gpx>`;
}

function trackPoint(lat: string, lon: string): string {
	return `<trkpt lat="${lat}" lon="${lon}"/>`;
}

function parseError(xml: string): unknown {
	try {
		parseGpx(xml);
	} catch (err) {
		return err;
	}
	return undefined;
}

describe('parser', () => {
	it('parses valid GPX with single track', () => {
		const gpx = parseGpx(fixture('simple_loop'));
		expect(gpx.tracks).toHaveLength(1);
		expect(gpx.tracks[0].name).toBe('Kent Square Loop');
		expect(gpx.tracks[0].points).toHaveLength(5);
		expect(gpx.metadata?.name).toBe('Kent Square');
	});

	it('throws GpxParseError on malformed XML', () => {
		expect(() => parseGpx('<gpx><unclosed></gpx>')).toThrow(GpxParseError);
	});

	it('strips <time> elements from trackpoints', () => {
		const xml = `<?xml version="1.0"?>
<gpx version="1.1" creator="x" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>T</name><trkseg>
    <trkpt lat="0" lon="0"><ele>1</ele><time>2024-01-01T00:00:00Z</time></trkpt>
    <trkpt lat="1" lon="1"><ele>2</ele><time>2024-01-01T00:01:00Z</time></trkpt>
  </trkseg></trk>
</gpx>`;
		const gpx = parseGpx(xml);
		const pt = gpx.tracks[0].points[0];
		expect(pt).not.toHaveProperty('time');
		expect(pt.ele).toBe(1);
	});

	it('collapses multi-segment tracks into one point list', () => {
		const gpx = parseGpx(fixture('multi_segment'));
		expect(gpx.tracks).toHaveLength(1);
		expect(gpx.tracks[0].points).toHaveLength(6);
	});

	it('captures routes as raw XML for pass-through', () => {
		const gpx = parseGpx(fixture('with_route'));
		expect(gpx.routes).toHaveLength(1);
		expect(gpx.routes[0].rawXml).toContain('<rte');
		expect(gpx.routes[0].rawXml).toContain('Side Route');
	});

	it('captures waypoints with name and type', () => {
		const gpx = parseGpx(fixture('with_route'));
		expect(gpx.waypoints).toHaveLength(1);
		expect(gpx.waypoints[0].name).toBe('Trailhead');
		expect(gpx.waypoints[0].type).toBe('generic');
		expect(gpx.waypoints[0].lat).toBeCloseTo(41.15, 4);
	});

	it('throws NoTrackError on input with no <trk>', () => {
		expect(() => parseGpx(fixture('no_track'))).toThrow(NoTrackError);
	});

	it('throws NoTrackError when the only track has one point', () => {
		expect(() => parseGpx(fixture('single_point'))).toThrow(NoTrackError);
	});

	it('drops a single-point track alongside a good one', () => {
		const xml = `<?xml version="1.0"?>
<gpx version="1.1" creator="x" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>Real Loop</name><trkseg>
    <trkpt lat="41.15" lon="-81.36"/><trkpt lat="41.16" lon="-81.36"/><trkpt lat="41.15" lon="-81.36"/>
  </trkseg></trk>
  <trk><name>Course Point</name><trkseg><trkpt lat="41.155" lon="-81.36"/></trkseg></trk>
</gpx>`;
		const gpx = parseGpx(xml);
		expect(gpx.tracks).toHaveLength(1);
		expect(gpx.tracks[0].name).toBe('Real Loop');
		expect(gpx.tracks[0].points).toHaveLength(3);
		expect(gpx.droppedTracks).toEqual([{ name: 'Course Point', pointCount: 1 }]);
	});

	it('drops an empty track alongside a good one', () => {
		const xml = `<?xml version="1.0"?>
<gpx version="1.1" creator="x" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>Real Loop</name><trkseg>
    <trkpt lat="41.15" lon="-81.36"/><trkpt lat="41.16" lon="-81.36"/><trkpt lat="41.15" lon="-81.36"/>
  </trkseg></trk>
  <trk><name>Paused</name><trkseg></trkseg></trk>
</gpx>`;
		const gpx = parseGpx(xml);
		expect(gpx.tracks).toHaveLength(1);
		expect(gpx.tracks[0].name).toBe('Real Loop');
		expect(gpx.droppedTracks).toEqual([{ name: 'Paused', pointCount: 0 }]);
	});

	it('keeps every usable track when an unusable one sits between them', () => {
		const xml = `<?xml version="1.0"?>
<gpx version="1.1" creator="x" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>First Loop</name><trkseg>
    <trkpt lat="41.15" lon="-81.36"/><trkpt lat="41.16" lon="-81.36"/>
  </trkseg></trk>
  <trk><name>Course Point</name><trkseg><trkpt lat="41.155" lon="-81.36"/></trkseg></trk>
  <trk><name>Second Loop</name><trkseg>
    <trkpt lat="40.15" lon="-80.36"/><trkpt lat="40.16" lon="-80.36"/>
  </trkseg></trk>
</gpx>`;
		const gpx = parseGpx(xml);
		expect(gpx.tracks.map((track) => track.name)).toEqual(['First Loop', 'Second Loop']);
		expect(gpx.droppedTracks).toEqual([{ name: 'Course Point', pointCount: 1 }]);
	});

	it('reports an unnamed dropped track without a name', () => {
		const xml = `<?xml version="1.0"?>
<gpx version="1.1" creator="x" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>Real Loop</name><trkseg>
    <trkpt lat="41.15" lon="-81.36"/><trkpt lat="41.16" lon="-81.36"/>
  </trkseg></trk>
  <trk><trkseg><trkpt lat="41.155" lon="-81.36"/></trkseg></trk>
</gpx>`;
		const gpx = parseGpx(xml);
		expect(gpx.tracks).toHaveLength(1);
		expect(gpx.droppedTracks).toEqual([{ pointCount: 1 }]);
	});

	it('leaves droppedTracks unset when every track is usable', () => {
		expect(parseGpx(fixture('simple_loop')).droppedTracks).toBeUndefined();
	});

	it('still exports TooFewPointsError for strict-parsing callers', () => {
		const error = new TooFewPointsError('Course Point', 1);
		expect(error.trackName).toBe('Course Point');
		expect(error.pointCount).toBe(1);
		expect(error.message).toBe('Track "Course Point" has 1 point(s); need at least 2');
	});

	it('parses elevation as float when present', () => {
		const xml = `<?xml version="1.0"?>
<gpx version="1.1" creator="x" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><trkseg>
    <trkpt lat="0" lon="0"><ele>123.45</ele></trkpt>
    <trkpt lat="1" lon="1"><ele>200.0</ele></trkpt>
  </trkseg></trk>
</gpx>`;
		const gpx = parseGpx(xml);
		expect(gpx.tracks[0].points[0].ele).toBeCloseTo(123.45, 5);
		expect(gpx.tracks[0].points[1].ele).toBe(200);
	});

	it('treats missing elevation as undefined', () => {
		const xml = `<?xml version="1.0"?>
<gpx version="1.1" creator="x" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><trkseg>
    <trkpt lat="0" lon="0"/>
    <trkpt lat="1" lon="1"/>
  </trkseg></trk>
</gpx>`;
		const gpx = parseGpx(xml);
		expect(gpx.tracks[0].points[0].ele).toBeUndefined();
		expect(gpx.tracks[0].points[1].ele).toBeUndefined();
	});

	it('skips a trackpoint with lat="999" and keeps the surviving points in order', () => {
		const gpx = parseGpx(
			gpxWithTrackPoints(
				`${trackPoint('0', '0')}${trackPoint('999', '0')}${trackPoint('1', '1')}${trackPoint('2', '2')}`
			)
		);
		expect(gpx.tracks[0].points.map((p) => [p.lat, p.lon])).toEqual([
			[0, 0],
			[1, 1],
			[2, 2]
		]);
		expect(serializeGpx(gpx, 'test')).not.toContain('999');
	});

	it('keeps boundary coordinates, including -0', () => {
		const gpx = parseGpx(
			gpxWithTrackPoints(
				`${trackPoint('90', '180')}${trackPoint('-90', '-180')}${trackPoint('-0', '-0')}`
			)
		);
		expect(gpx.tracks[0].points).toHaveLength(3);
		expect(gpx.tracks[0].points[0]).toMatchObject({ lat: 90, lon: 180 });
		expect(gpx.tracks[0].points[1]).toMatchObject({ lat: -90, lon: -180 });
		expect(gpx.tracks[0].points[2].lat === 0).toBe(true);
		expect(gpx.tracks[0].points[2].lon === 0).toBe(true);
		expect(serializeGpx(gpx, 'test')).toContain('lat="0" lon="0"');
	});

	it('drops points just outside either bound on either attribute, without clamping', () => {
		const outOfRange: Array<[string, string]> = [
			['90.0000001', '0'],
			['-90.0000001', '0'],
			['0', '180.0000001'],
			['0', '-180.0000001'],
			['999', '0'],
			['-999', '0'],
			['0', '999'],
			['0', '-999']
		];
		for (const [lat, lon] of outOfRange) {
			const gpx = parseGpx(
				gpxWithTrackPoints(`${trackPoint('0', '0')}${trackPoint(lat, lon)}${trackPoint('1', '1')}`)
			);
			expect(gpx.tracks[0].points.map((p) => [p.lat, p.lon])).toEqual([
				[0, 0],
				[1, 1]
			]);
			const serialized = serializeGpx(gpx, 'test');
			if (lat !== '0') expect(serialized).not.toContain(`lat="${lat}"`);
			if (lon !== '0') expect(serialized).not.toContain(`lon="${lon}"`);
		}
	});

	it('throws TooFewPointsError with 0 kept when every point is out of range', () => {
		const err = parseError(
			gpxWithTrackPoints(`${trackPoint('999', '0')}${trackPoint('0', '-999')}`)
		);
		expect(err).toBeInstanceOf(TooFewPointsError);
		expect((err as TooFewPointsError).pointCount).toBe(0);
	});

	it('throws TooFewPointsError with 1 kept when only one point is in range', () => {
		const err = parseError(
			gpxWithTrackPoints(
				`${trackPoint('999', '0')}${trackPoint('1', '1')}${trackPoint('0', '999')}`
			)
		);
		expect(err).toBeInstanceOf(TooFewPointsError);
		expect((err as TooFewPointsError).pointCount).toBe(1);
	});

	it('drops out-of-range waypoints and keeps valid ones', () => {
		const waypoints = `<wpt lat="999" lon="0"><name>Bad</name></wpt><wpt lat="41.15" lon="-0.12"><name>Good</name></wpt><wpt lat="0" lon="180.0000001"><name>AlsoBad</name></wpt>`;
		const gpx = parseGpx(
			gpxWithTrackPoints(`${trackPoint('0', '0')}${trackPoint('1', '1')}`, waypoints)
		);
		expect(gpx.waypoints).toHaveLength(1);
		expect(gpx.waypoints[0].name).toBe('Good');
		expect(gpx.waypoints[0].lat).toBeCloseTo(41.15, 4);
		const serialized = serializeGpx(gpx, 'test');
		expect(serialized).not.toContain('Bad');
		expect(serialized).not.toContain('999');
	});

	it('returns an empty waypoint list when every waypoint is out of range', () => {
		const waypoints = `<wpt lat="999" lon="0"><name>Bad</name></wpt><wpt lat="0" lon="-999"><name>AlsoBad</name></wpt>`;
		const gpx = parseGpx(
			gpxWithTrackPoints(`${trackPoint('0', '0')}${trackPoint('1', '1')}`, waypoints)
		);
		expect(gpx.waypoints).toEqual([]);
		expect(gpx.tracks[0].points).toHaveLength(2);
	});

	it('drops trackpoints and waypoints with missing or non-finite coordinates', () => {
		const waypoints = `<wpt lon="0"><name>MissingLat</name></wpt><wpt lat="NaN" lon="0"><name>Bad</name></wpt>`;
		const points = `<trkpt lon="0"/>${trackPoint('NaN', '0')}${trackPoint('Infinity', '0')}${trackPoint('0', '')}${trackPoint('0', '0')}${trackPoint('1', '1')}`;
		const gpx = parseGpx(gpxWithTrackPoints(points, waypoints));
		expect(gpx.tracks[0].points.map((p) => [p.lat, p.lon])).toEqual([
			[0, 0],
			[1, 1]
		]);
		expect(gpx.waypoints).toEqual([]);
	});
});
