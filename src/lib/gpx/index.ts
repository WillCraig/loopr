/**
 * Public barrel for the loopr GPX library. Components consume this module;
 * internal modules are private.
 */

export { commuteJoin, endpointsMeet, reverseCommute } from './join';
export type { CommuteJoin } from './join';
export { parseGpx } from './parser';
export { gpxIsPointToPoint, isPointToPoint, outAndBack, startEndGapMeters } from './outandback';
export { steepestWindow } from './grade';
export type { GradeWindow } from './grade';
export { buildPreview, findWindows, frameOf, splitLine } from './preview';
export type { PreviewPin } from './preview';
export { MIN_LAP_PIN_STEP_M, lapPinStepMeters, repeat } from './repeat';
export { reverseLoop } from './reverse';
export { closestAlong, extractSingleLap, lapSeed, loopIsClosed, rotateLoop } from './seam';
export type { LapSeed } from './seam';
export { simplifyTrack } from './simplify';
export {
	buildDownload,
	commuteCoversTarget,
	commuteRoundTrip,
	downloadSuffix,
	fileMaxGradientPct,
	listTracks,
	ridePointCounts,
	suggestedRideName,
	withOnlyTrack
} from './ride';
export type {
	DownloadPlan,
	DownloadSuffixInput,
	RideLengthMode,
	RideNameInput,
	RidePointCounts,
	TrackListing
} from './ride';
export { serializeGpx } from './serialize';
export {
	commuteSummaryInUnits,
	computeSummary,
	computeSummaryMeters,
	maxGradientPct,
	summarizeCommuteMeters,
	summarizeTrackMeters,
	trackSummaryInUnits
} from './summary';
export * from './types';
export * from './errors';
