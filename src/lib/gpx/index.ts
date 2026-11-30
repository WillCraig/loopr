/**
 * Public barrel for the loopr GPX library. Components consume this module;
 * internal modules are private.
 */

export { commuteJoin, endpointsMeet, reverseCommute } from './join';
export type { CommuteJoin } from './join';
export { parseGpx } from './parser';
export { gpxIsPointToPoint, isPointToPoint, outAndBack, startEndGapMeters } from './outandback';
export { repeat } from './repeat';
export {
	buildDownload,
	commuteCoversTarget,
	commuteRoundTrip,
	fileMaxGradientPct,
	listTracks,
	withOnlyTrack
} from './ride';
export type { DownloadPlan, RideLengthMode, TrackListing } from './ride';
export { serializeGpx } from './serialize';
export { computeSummary, maxGradientPct } from './summary';
export * from './types';
export * from './errors';
