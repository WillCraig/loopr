/**
 * Public types for the loopr GPX library.
 *
 * All types are pure data shapes. The library never carries `<time>` data
 * forward — anything time-related is stripped during parsing.
 */

/** A single trackpoint. `ele` is meters. A missing elevation stays `undefined`
 *  so serializers can omit it and so gain, loss, and grade can skip that step
 *  instead of reading it as sea level. */
export interface TrackPoint {
	lat: number;
	lon: number;
	ele?: number;
}

/** One track. Multi-segment tracks are collapsed into a single point list
 *  during parsing so callers don't have to think about segments. */
export interface Track {
	name?: string;
	points: TrackPoint[];
}

/** Standalone waypoints (created by route planners, lap markers, etc.). */
export interface Waypoint {
	lat: number;
	lon: number;
	ele?: number;
	name?: string;
	type?: string;
}

/** Routes (`<rte>`) are passed through opaquely. Loopr never repeats them; the
 *  raw XML is round-tripped verbatim so a planner that emits a route alongside
 *  a track doesn't lose data. */
export interface Route {
	rawXml: string;
}

/** A track the parser dropped because it had fewer than two points. Kept so
 *  the UI can name what was ignored instead of discarding it silently. */
export interface DroppedTrack {
	name?: string;
	pointCount: number;
}

/** Root document shape. */
export interface Gpx {
	tracks: Track[];
	waypoints: Waypoint[];
	routes: Route[];
	metadata?: { name?: string; creator?: string };
	/** Tracks omitted for having fewer than two points. Present only when at
	 *  least one was dropped; never serialized. */
	droppedTracks?: DroppedTrack[];
}

export type Units = 'mi' | 'km';

/** Lap configuration: either an explicit count, or a target distance from which
 *  the lap count is derived. */
export type LapMode = { type: 'count'; n: number } | { type: 'minDistance'; targetMeters: number };

export interface RepeatConfig {
	mode: LapMode;
	lapWaypoints: boolean;
	/** Overrides the default `${name} x${n}` suffix. Multi-track inputs get
	 *  ` (i+1)` appended so the names stay distinct. */
	nameOverride?: string;
	/** Optional commute GPX. Its first track is prepended to each lap track
	 *  and a reversed copy is appended, producing one seamless ride. */
	commute?: Gpx;
}

export interface TrackSummary {
	name: string;
	laps: number;
	/** In the units chosen by the caller. */
	distancePerLap: number;
	totalDistance: number;
	/** ft for `mi`, m for `km`. Raw sum of known upward steps. */
	elevationGain: number;
	elevationLoss: number;
	/** Same units as {@link elevationGain}. Net rise across 100 m windows. */
	smoothedElevationGain: number;
	smoothedElevationLoss: number;
	/** Same units as {@link totalDistance}. Steps with no elevation. */
	unknownDistance: number;
	maxGradientPct: number;
}

export interface Summary {
	units: Units;
	laps: number;
	tracks: TrackSummary[];
	/** Per-leg commute stats in display units. Present only when a commute was
	 *  supplied. The same numbers apply to both legs (return is the reverse). */
	commute?: CommuteSummary;
}

export interface CommuteSummary {
	distance: number;
	elevationGain: number;
	elevationLoss: number;
	/** Same units as {@link elevationGain}. */
	smoothedElevationGain: number;
	smoothedElevationLoss: number;
	/** Same units as {@link distance}. */
	unknownDistance: number;
}

/**
 * Unit-neutral per-track geometry, in meters. Nothing here depends on the
 * rider's lap count or display units (`distancePerLap` is the verified seed
 * lap's own length, `seedMeters`, not `totalMeters / laps`), so one
 * computation can feed every consumer and unit conversion happens at the edge.
 */
export interface TrackMetersSummary {
	name: string;
	laps: number;
	/** Length of the one verified seed lap, in meters. */
	seedMeters: number;
	totalMeters: number;
	gainMeters: number;
	lossMeters: number;
	smoothedGainMeters: number;
	smoothedLossMeters: number;
	unknownMeters: number;
	maxGradientPct: number;
}

/** Unit-neutral commute geometry, in meters. See {@link TrackMetersSummary}. */
export interface CommuteMetersSummary {
	distanceMeters: number;
	gainMeters: number;
	lossMeters: number;
	smoothedGainMeters: number;
	smoothedLossMeters: number;
	unknownMeters: number;
}

/** A whole-file summary in meters, before any display-unit conversion. */
export interface MetersSummary {
	laps: number;
	tracks: TrackMetersSummary[];
	commute?: CommuteMetersSummary;
}

/** Hard cap on how many laps loopr will emit. Mirrors the UI's input range and
 *  the safety check in `repeat()` for minDistance mode. */
export const MAX_LAPS = 100;

/** Hard cap on track points, the same number the drop zone prints. A source
 *  track or a stitched track over this is refused whole. Nothing is trimmed. */
export const MAX_TRACK_POINTS = 50_000;
