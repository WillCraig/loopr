<script lang="ts">
	import {
		GpxParseError,
		LapCapExceededError,
		LapPinsUnplaceableError,
		MAX_TRACK_POINTS,
		NoTrackError,
		buildDownload,
		commuteCoversTarget,
		commuteJoin,
		downloadSuffix,
		extractSingleLap,
		fileMaxGradientPct,
		gpxIsPointToPoint,
		isPointToPoint,
		lapPinStepMeters,
		lapSeed,
		listTracks,
		loopIsClosed,
		outAndBack,
		parseGpx,
		reverseCommute,
		reverseLoop,
		ridePointCounts,
		rotateLoop,
		serializeGpx,
		simplifyTrack,
		startEndGapMeters,
		suggestedRideName,
		summarizeCommuteMeters,
		summarizeTrackMeters,
		trackSummaryInUnits,
		withOnlyTrack
	} from '$lib/gpx';
	import type { DownloadPlan, Gpx, TrackPoint, Units } from '$lib/gpx';
	import { safeFilename } from '$lib/format';
	import { SAMPLE_FILENAME, sampleGpxText } from '$lib/sample';
	import {
		DEFAULT_CLIMBING_METERS,
		DEFAULT_DISTANCE_METERS,
		climbingAdjustmentNote,
		describePointBudget,
		effectiveClimbingTarget,
		exceedsPointBudget
	} from '$lib/targets';

	import CommuteJoinNotice from '$lib/components/CommuteJoin.svelte';
	import DownloadButton from '$lib/components/DownloadButton.svelte';
	import ErrorBlock from '$lib/components/ErrorBlock.svelte';
	import TrackPicker from '$lib/components/TrackPicker.svelte';
	import DropZone from '$lib/components/DropZone.svelte';
	import type { DropError, DropState, LoadedSummary } from '$lib/components/DropZone.svelte';
	// import HowToUse from '$lib/components/HowToUse.svelte'; // re-add when the commented-out section below is restored
	import LapConfig from '$lib/components/LapConfig.svelte';
	import OutAndBackCallout from '$lib/components/OutAndBackCallout.svelte';
	import type { ClimbBasis, Mode } from '$lib/components/LapConfig.svelte';
	import PrivacyCallout from '$lib/components/PrivacyCallout.svelte';
	import SiteFooter from '$lib/components/SiteFooter.svelte';
	import RoutePreview from '$lib/components/RoutePreview.svelte';
	import SummaryBanner from '$lib/components/SummaryBanner.svelte';
	import type { SummaryView } from '$lib/components/SummaryBanner.svelte';
	import UnitsToggle from '$lib/components/UnitsToggle.svelte';
	import Seo from '$lib/components/Seo.svelte';
	import Wordmark from '$lib/components/Wordmark.svelte';

	// ── Top-level state ──────────────────────────────────────────────────────
	let parsed = $state<Gpx | null>(null);
	let filename = $state('');
	let error = $state<DropError | null>(null);
	let loading = $state(false);

	let mode = $state<Mode>('laps');
	let laps = $state(2);
	let minDistanceMeters = $state(DEFAULT_DISTANCE_METERS);
	let units = $state<Units>('mi');
	let addMarkers = $state(true);
	let customName = $state('');
	let renameOpen = $state(false);
	let minDistInclCommute = $state(false);
	let minElevationMeters = $state(DEFAULT_CLIMBING_METERS);
	let climbingEdited = $state(false);
	let minElevInclCommute = $state(false);
	let climbBasis = $state<ClimbBasis>('raw');

	let commuteEnabled = $state(false);
	let commuteParsed = $state<Gpx | null>(null);
	let commuteFilename = $state('');
	let commuteError = $state<DropError | null>(null);
	let commuteLoading = $state(false);
	/** True when the rider chose the commute by itself instead of keeping one lap. */
	let commuteOnly = $state(false);
	let selectedTrackIndex = $state(0);
	/** Identity of the join each confirmation approved (keys below `rawJoin`).
	 *  Null means not confirmed. The loop/commute change handlers also clear
	 *  these, so a confirmation cannot resurrect when switching back. */
	let commuteFlippedFor = $state<string | null>(null);
	let commuteGapConfirmedFor = $state<string | null>(null);
	let oneWayJumpConfirmedFor = $state<string | null>(null);
	let reversed = $state(false);
	/** Point count the chosen track is thinned toward. Null keeps every point. */
	let pointTarget = $state<number | null>(null);
	/** Meters along the thinned loop, measured from its first point. */
	let startMeters = $state(0);

	const activeCommute = $derived(commuteEnabled ? commuteParsed : null);
	const trackIndex = $derived(
		parsed && selectedTrackIndex < parsed.tracks.length ? selectedTrackIndex : 0
	);
	// Listings only feed the picker, which shows for multi-track files; a
	// single-track file should not pay a summary walk for a row never drawn.
	const trackListings = $derived(parsed && parsed.tracks.length > 1 ? listTracks(parsed) : []);
	/** The one track the review, the lap target, and the download describe. */
	const chosenGpx = $derived(parsed ? withOnlyTrack(parsed, trackIndex) : null);
	/**
	 * The chosen track reduced to one lap when it verifiably repeats a seed.
	 * Everything downstream (simplify, start, direction, out-and-back, review,
	 * download) sees this single-lap unit; the raw `chosenGpx` above still
	 * describes the file as dropped for the loaded summary and track list.
	 */
	const seededGpx = $derived(chosenGpx ? extractSingleLap(chosenGpx) : null);
	/** Laps already recorded in the chosen track, when it verifiably repeats. */
	const detectedSourceLaps = $derived(
		chosenGpx ? lapSeed(chosenGpx.tracks[0]?.points ?? []).laps : 1
	);

	// ── Thin, then start, then direction, then out-and-back ─────────────────
	let outAndBackOn = $state(false);
	const sourcePointCount = $derived(seededGpx?.tracks[0]?.points.length ?? 0);
	/** The seeded track after an optional simplify, before the start moves. */
	const thinned = $derived.by(() => {
		const track = seededGpx?.tracks[0];
		if (!seededGpx || !track || pointTarget === null || !(pointTarget < track.points.length)) {
			return { gpx: seededGpx, toleranceMeters: 0 };
		}
		const result = simplifyTrack(track.points, pointTarget);
		return {
			gpx: {
				...seededGpx,
				tracks: [{ name: track.name, points: result.points }]
			},
			toleranceMeters: result.toleranceMeters
		};
	});
	const simplifyActive = $derived(thinned.gpx !== seededGpx);
	const closedLoop = $derived(loopIsClosed(thinned.gpx?.tracks[0]?.points ?? []));
	/** Thinned, seam moved, then reversed. Reverse keeps the new start. */
	const directedGpx = $derived.by(() => {
		const base = thinned.gpx;
		if (!base) return null;
		const shifted = closedLoop && startMeters > 0 ? rotateLoop(base, startMeters) : base;
		return reversed ? reverseLoop(shifted) : shifted;
	});
	/** The same direction and shape as the ride, before points were removed. */
	const originalLine = $derived.by(() => {
		if (!simplifyActive || !seededGpx) return null;
		const shifted = closedLoop && startMeters > 0 ? rotateLoop(seededGpx, startMeters) : seededGpx;
		const directed = reversed ? reverseLoop(shifted) : shifted;
		const shaped = oabActive ? outAndBack(directed, { turnaround: false }) : directed;
		return shaped.tracks[0]?.points ?? null;
	});
	const isP2P = $derived(directedGpx ? gpxIsPointToPoint(directedGpx) : false);
	const oabActive = $derived(isP2P && outAndBackOn);
	const p2pGapMeters = $derived.by(() => {
		if (!directedGpx) return 0;
		const t = directedGpx.tracks.find(isPointToPoint);
		return t ? startEndGapMeters(t) : 0;
	});
	/** What every downstream consumer (summary, laps, download, jump check)
	 *  sees: the chosen track, reversed when asked, then mirrored into A-B-A
	 *  when that directed track is point-to-point. */
	const effectiveGpx = $derived(
		directedGpx && oabActive ? outAndBack(directedGpx, { turnaround: addMarkers }) : directedGpx
	);

	// ── Shared summaries ─────────────────────────────────────────────────────
	// One units-neutral walk per line, converted at the edge by each consumer.
	// A line over the point budget is not walked at all: the budget error is
	// derived from counts alone and must not queue behind a summary of a track
	// that will be refused. The gate sits on the effective (post-thinning)
	// line, so thinning an over-budget file back under the limit restores
	// every figure below. `chosenMeters` describes the file as dropped and
	// stays keyed to `chosenGpx`; it goes null (count-only) while the dropped
	// track itself is over budget.
	const effectiveMeters = $derived.by(() => {
		const track = effectiveGpx?.tracks[0];
		if (!track || track.points.length > MAX_TRACK_POINTS) return null;
		return summarizeTrackMeters(track);
	});
	const chosenMeters = $derived.by(() => {
		const track = chosenGpx?.tracks[0];
		if (!track || track.points.length > MAX_TRACK_POINTS) return null;
		return summarizeTrackMeters(track);
	});
	const commuteMeters = $derived.by(() => {
		const points = commuteParsed?.tracks[0]?.points;
		if (!commuteParsed || !points || points.length < 2 || points.length > MAX_TRACK_POINTS) {
			return null;
		}
		return summarizeCommuteMeters(commuteParsed) ?? null;
	});

	// ── Derived state ────────────────────────────────────────────────────────
	const trackSummary = $derived(
		effectiveMeters ? trackSummaryInUnits(effectiveMeters, units) : null
	);
	const lapDistanceMeters = $derived(
		effectiveMeters ? effectiveMeters.totalMeters / effectiveMeters.laps : null
	);

	const loopClimb = $derived.by(() => {
		if (!effectiveMeters) return null;
		return {
			raw: effectiveMeters.gainMeters,
			smoothed: effectiveMeters.smoothedGainMeters,
			unknownMeters: effectiveMeters.unknownMeters
		};
	});

	const lapGainMeters = $derived(
		loopClimb ? chosenClimb(loopClimb.raw, loopClimb.smoothed, climbBasis) : null
	);

	const climbing = $derived(
		effectiveClimbingTarget({
			storedMeters: minElevationMeters,
			lapGainMeters,
			edited: climbingEdited
		})
	);
	const climbingNote = $derived(climbingAdjustmentNote(climbing, units));

	const commuteClimb = $derived.by(() => {
		if (!commuteEnabled || !commuteMeters) return null;
		// Round trip: climbing out (gain) + climbing back (loss reversed to gain).
		// Keyed to the commute as dropped, as before, so no second walk is
		// needed when the join flips it for the ride.
		return {
			raw: commuteMeters.gainMeters + commuteMeters.lossMeters,
			smoothed: commuteMeters.smoothedGainMeters + commuteMeters.smoothedLossMeters,
			unknownMeters: commuteMeters.unknownMeters
		};
	});

	const commuteGainRoundTripMeters = $derived(
		commuteClimb ? chosenClimb(commuteClimb.raw, commuteClimb.smoothed, climbBasis) : null
	);

	function chosenClimb(raw: number, smoothed: number, basis: ClimbBasis): number {
		switch (basis) {
			case 'raw':
				return raw;
			case 'smoothed':
				return smoothed;
			default: {
				const exhaustive: never = basis;
				return exhaustive;
			}
		}
	}

	const computedLaps = $derived.by(() => {
		if (mode === 'distance') {
			if (!lapDistanceMeters || lapDistanceMeters <= 0) return null;
			let targetMeters = minDistanceMeters;
			if (minDistInclCommute && commuteDistanceMeters) {
				targetMeters = Math.max(0, targetMeters - 2 * commuteDistanceMeters);
			}
			return Math.max(1, Math.ceil(targetMeters / lapDistanceMeters));
		}
		if (mode === 'elevation') {
			if (!lapGainMeters || lapGainMeters <= 0) return null;
			let targetMeters = climbing.meters;
			if (minElevInclCommute && commuteGainRoundTripMeters) {
				targetMeters = Math.max(0, targetMeters - commuteGainRoundTripMeters);
			}
			return Math.max(1, Math.ceil(targetMeters / lapGainMeters));
		}
		return null;
	});

	const effectiveLaps = $derived(mode === 'laps' ? laps : (computedLaps ?? 1));
	const overCap = $derived(effectiveLaps > 100);

	const sourceTrackName = $derived(chosenGpx?.tracks[0]?.name || 'Repeated route');

	const dropState: DropState = $derived(
		loading ? 'loading' : error ? 'error' : parsed ? 'loaded' : 'empty'
	);

	const commuteDropState: DropState = $derived(
		commuteLoading ? 'loading' : commuteError ? 'error' : commuteParsed ? 'loaded' : 'empty'
	);

	/** One-line notice naming tracks the parser dropped as unusable. */
	const droppedTracksNotice = $derived(ignoredTracksText(parsed));
	const commuteDroppedTracksNotice = $derived(ignoredTracksText(commuteParsed));

	function ignoredTracksText(gpx: Gpx | null): string | null {
		const dropped = gpx?.droppedTracks;
		if (!dropped?.length) return null;
		const names = dropped.map((track) => track.name ?? 'Unnamed track').join(', ');
		return `Ignored ${dropped.length} track${dropped.length === 1 ? '' : 's'} with no usable points: ${names}`;
	}

	// Always describes the file as dropped (one-way for P2P routes); the
	// out-and-back callout and the Review section communicate the conversion.
	const loadedSummary: LoadedSummary | null = $derived.by(() => {
		if (!chosenGpx) return null;
		const pointCount = chosenGpx.tracks[0]?.points.length ?? 0;
		if (!chosenMeters) return { filename, distanceMeters: null, gainMeters: null, pointCount };
		return {
			filename,
			distanceMeters: chosenMeters.totalMeters,
			gainMeters: chosenMeters.gainMeters,
			pointCount
		};
	});

	const commuteLoaded: LoadedSummary | null = $derived.by(() => {
		if (!commuteParsed) return null;
		const pointCount = commuteParsed.tracks.reduce((sum, tr) => sum + tr.points.length, 0);
		if (!commuteMeters) {
			return { filename: commuteFilename, distanceMeters: null, gainMeters: null, pointCount };
		}
		return {
			filename: commuteFilename,
			distanceMeters: commuteMeters.distanceMeters,
			gainMeters: commuteMeters.gainMeters,
			pointCount
		};
	});

	const commuteDistanceMeters = $derived(
		commuteEnabled && commuteLoaded ? commuteLoaded.distanceMeters : null
	);

	const rawJoin = $derived.by(() => {
		const loop = effectiveGpx?.tracks[0];
		const commute = activeCommute?.tracks[0];
		if (!loop || !commute) return null;
		return commuteJoin(loop, commute);
	});
	function pointKey(point: TrackPoint | undefined): string {
		return point ? `${point.lat},${point.lon}` : '';
	}

	// A confirmation counts only for the exact join it approved. Keys use the
	// endpoints `commuteJoin` reads (loop start + commute ends), never the
	// gap distance alone, so thinning (which preserves endpoints), a units
	// toggle, or reversing a closed loop does not spuriously clear one.
	const commuteGapKey = $derived.by(() => {
		if (rawJoin?.kind !== 'gap') return null;
		const loopStart = effectiveGpx?.tracks[0]?.points[0];
		const commutePoints = activeCommute?.tracks[0]?.points ?? [];
		const commuteEnd = commutePoints[commutePoints.length - 1];
		if (!loopStart || !commuteEnd) return null;
		return `gap:${pointKey(loopStart)}:${pointKey(commuteEnd)}`;
	});
	const commuteFlipKey = $derived.by(() => {
		if (rawJoin?.kind !== 'flip') return null;
		const loopStart = effectiveGpx?.tracks[0]?.points[0];
		const commutePoints = activeCommute?.tracks[0]?.points ?? [];
		const commuteStart = commutePoints[0];
		const commuteEnd = commutePoints[commutePoints.length - 1];
		if (!loopStart || !commuteStart || !commuteEnd) return null;
		return `flip:${pointKey(loopStart)}:${pointKey(commuteStart)}:${pointKey(commuteEnd)}`;
	});
	const commuteGapConfirmed = $derived(
		commuteGapConfirmedFor !== null && commuteGapConfirmedFor === commuteGapKey
	);
	const commuteFlipped = $derived(
		commuteFlippedFor !== null && commuteFlippedFor === commuteFlipKey
	);
	/** Ordered first/last of the directed track: reversing a one-way route
	 *  swaps them, so its key changes; out-and-back toggling leaves it alone. */
	const oneWayJumpKey = $derived.by(() => {
		const points = directedGpx?.tracks[0]?.points ?? [];
		const first = points[0];
		const last = points[points.length - 1];
		if (!first || !last) return null;
		return `${pointKey(first)}:${pointKey(last)}`;
	});
	const oneWayJumpConfirmed = $derived(
		oneWayJumpConfirmedFor !== null && oneWayJumpConfirmedFor === oneWayJumpKey
	);
	const commuteForRide = $derived(
		activeCommute && rawJoin?.kind === 'flip' && commuteFlipped
			? reverseCommute(activeCommute)
			: activeCommute
	);
	const needsOneWayConfirm = $derived(isP2P && !outAndBackOn && effectiveLaps > 1);

	const coversTarget = $derived(
		commuteCoversTarget({
			mode,
			targetMeters: mode === 'elevation' ? climbing.meters : minDistanceMeters,
			commuteCountsTowardTarget:
				mode === 'distance'
					? minDistInclCommute
					: mode === 'elevation'
						? minElevInclCommute
						: false,
			commuteOneWayMeters: commuteDistanceMeters ?? 0,
			commuteRoundTripGainMeters: commuteGainRoundTripMeters ?? 0
		})
	);
	const saveCommuteOnly = $derived(commuteOnly && coversTarget);

	/** Lap markers asked for cannot be spaced distinctly on this loop. Only
	 *  blocks the download while markers are on; markers-off rides (and a
	 *  commute saved by itself, which carries no lap pins) stay available. */
	const lapPinsUnplaceable = $derived(
		addMarkers &&
			!saveCommuteOnly &&
			effectiveLaps > 1 &&
			lapDistanceMeters !== null &&
			lapPinStepMeters(lapDistanceMeters, effectiveLaps) === null
	);

	const defaultRidename = $derived(
		suggestedRideName({
			trackName: sourceTrackName,
			laps: effectiveLaps,
			outAndBack: oabActive,
			reversed,
			commuteOnly: saveCommuteOnly,
			commuteName: activeCommute?.tracks[0]?.name || 'Commute'
		})
	);
	const ridename = $derived(customName.trim() || defaultRidename);

	function planFor(lapCount: number): DownloadPlan | null {
		if (!effectiveGpx) return null;
		return {
			loop: effectiveGpx,
			laps: lapCount,
			name: ridename,
			markers: addMarkers,
			commute: commuteForRide,
			commuteOnly: saveCommuteOnly
		};
	}

	const cappedCounts = $derived.by(() => {
		const plan = planFor(Math.min(effectiveLaps, 100));
		return plan ? ridePointCounts(plan) : null;
	});
	const askedCounts = $derived.by(() => {
		if (effectiveLaps <= 100) return cappedCounts;
		const plan = planFor(effectiveLaps);
		return plan ? ridePointCounts(plan) : null;
	});
	const pointBudgetError = $derived(
		!overCap && askedCounts ? describePointBudget(askedCounts) : null
	);
	const showSimplify = $derived(
		sourcePointCount > 2 &&
			(simplifyActive || (askedCounts !== null && exceedsPointBudget(askedCounts)))
	);

	const plannedRide = $derived.by(() => {
		const plan = planFor(Math.min(effectiveLaps, 100));
		if (!plan || (cappedCounts && exceedsPointBudget(cappedCounts))) return null;
		return buildDownload({ ...plan, markers: false });
	});

	const summaryView: SummaryView | null = $derived.by(() => {
		if (!effectiveMeters || !trackSummary) return null;
		// The review describes the commute as ridden (`commuteForRide`, flipped
		// when the join suggests it). Reversing a line swaps gain and loss and
		// leaves distance and unknown untouched, so the one commute walk serves
		// both directions.
		const commuteFlippedForRide = rawJoin?.kind === 'flip' && commuteFlipped;
		return {
			name: ridename,
			laps: saveCommuteOnly ? 0 : effectiveLaps,
			outAndBack: saveCommuteOnly ? false : oabActive,
			reversed: saveCommuteOnly ? false : reversed,
			commuteOnly: saveCommuteOnly,
			lapDistanceMeters: effectiveMeters.totalMeters / effectiveMeters.laps,
			lapGainMeters: effectiveMeters.gainMeters,
			lapLossMeters: effectiveMeters.lossMeters,
			unknownMeters: effectiveMeters.unknownMeters,
			maxGradientPct: plannedRide ? fileMaxGradientPct(plannedRide) : trackSummary.maxGradientPct,
			gradeIncludesCommute: plannedRide ? activeCommute !== null : false,
			commute:
				commuteForRide && commuteMeters
					? {
							distanceMeters: commuteMeters.distanceMeters,
							gainMeters: commuteFlippedForRide
								? commuteMeters.lossMeters
								: commuteMeters.gainMeters,
							lossMeters: commuteFlippedForRide
								? commuteMeters.gainMeters
								: commuteMeters.lossMeters,
							unknownMeters: commuteMeters.unknownMeters
						}
					: undefined
		};
	});

	function downloadRide(): Gpx | null {
		const plan = planFor(effectiveLaps);
		if (!plan || (askedCounts && exceedsPointBudget(askedCounts))) return null;
		return buildDownload(plan);
	}

	const previewRide = $derived.by(() => {
		if (askedCounts && exceedsPointBudget(askedCounts)) return null;
		try {
			return downloadRide();
		} catch (e) {
			// Markers that cannot be spaced should not hide the route preview;
			// the download stays blocked with its reason until they are off.
			if (!(e instanceof LapPinsUnplaceableError)) return null;
			const plan = planFor(effectiveLaps);
			if (!plan) return null;
			try {
				return buildDownload({ ...plan, markers: false });
			} catch {
				return null;
			}
		}
	});

	let downloadEnabled = $state(false);
	let disabledReason = $state('Drop a route above to enable download.');
	$effect(() => {
		if (!parsed) {
			downloadEnabled = false;
			disabledReason = 'Drop a route above to enable download.';
		} else if (overCap) {
			downloadEnabled = false;
			disabledReason = 'Too many laps. Lower the target or pick a longer loop.';
		} else if (pointBudgetError) {
			// Before the elevation checks: an over-budget loop has no climb
			// figures at all, and the budget is the real blocker.
			downloadEnabled = false;
			disabledReason = pointBudgetError.detail;
		} else if (lapPinsUnplaceable) {
			downloadEnabled = false;
			disabledReason =
				'This loop is too short to space that many lap markers apart. Use fewer laps or a longer loop, or turn markers off.';
		} else if (mode === 'elevation' && !saveCommuteOnly && loopClimb && loopClimb.raw <= 0) {
			downloadEnabled = false;
			disabledReason =
				'This loop has no recorded elevation data. Switch to laps or distance, or use a route that includes elevation.';
		} else if (mode === 'elevation' && !saveCommuteOnly && (!lapGainMeters || lapGainMeters <= 0)) {
			downloadEnabled = false;
			disabledReason =
				'Smoothed gain over 100 m windows is 0 on this loop. Use the raw sum, or switch to laps or distance.';
		} else if (!saveCommuteOnly && rawJoin?.kind === 'gap' && !commuteGapConfirmed) {
			downloadEnabled = false;
			disabledReason = 'Confirm the jump between the commute and the loop.';
		} else if (!saveCommuteOnly && needsOneWayConfirm && !oneWayJumpConfirmed) {
			downloadEnabled = false;
			disabledReason = 'Confirm the jump from the end of the route back to the start.';
		} else {
			downloadEnabled = true;
			disabledReason = '';
		}
	});

	// ── File handling ────────────────────────────────────────────────────────
	const MAX_FILE_BYTES = 25 * 1024 * 1024;

	type ParseResult = { gpx: Gpx; name: string } | { error: DropError };

	async function parseOne(file: File): Promise<ParseResult> {
		const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
		if (ext !== 'gpx') {
			return {
				error: {
					title: `That looks like a .${ext || '?'} file`,
					detail:
						'loopr only handles .gpx files. If you have a .fit or .tcx, export it as GPX from Strava, Ride With GPS or Garmin Connect first.'
				}
			};
		}
		if (file.size > MAX_FILE_BYTES) {
			return {
				error: {
					title: 'That file is unusually large',
					detail: 'Most route GPX files are well under 5 MB.'
				}
			};
		}
		const [text] = await Promise.all([file.text(), new Promise((r) => setTimeout(r, 200))]);
		try {
			return { gpx: parseGpx(text), name: file.name };
		} catch (e) {
			return { error: errorFor(e, file.name) };
		}
	}

	function errorFor(e: unknown, name: string): DropError {
		if (e instanceof NoTrackError) {
			return {
				title: 'No track inside that GPX',
				detail:
					'This file has routes or waypoints but no <trk> with points. loopr needs an actual recorded or planned track.'
			};
		}
		if (e instanceof GpxParseError) {
			return {
				title: "This file doesn't look like valid GPX",
				detail: 'Try re-exporting from your route planner.'
			};
		}
		return {
			title: 'Something went wrong',
			detail: `We could not read ${name || 'that file'}. Try a different .gpx.`
		};
	}

	async function handleFile(file: File) {
		error = null;
		loading = true;
		parsed = null;
		filename = '';
		const result = await parseOne(file);
		loading = false;
		if ('error' in result) {
			error = result.error;
			return;
		}
		parsed = result.gpx;
		filename = result.name;
		selectedTrackIndex = 0;
		reversed = false;
		pointTarget = null;
		startMeters = 0;
		commuteFlippedFor = null;
		commuteGapConfirmedFor = null;
		oneWayJumpConfirmedFor = null;
		applyOutAndBackDefaults(withOnlyTrack(result.gpx, 0));
	}

	/** P2P routes default to out-and-back with a single lap — the zero-click
	 *  correct result. (Repeating a raw A-B teleports from B back to A.)
	 *  Classified on the seeded lap the pipeline will actually repeat. */
	function applyOutAndBackDefaults(gpx: Gpx) {
		const p2p = gpxIsPointToPoint(extractSingleLap(gpx));
		outAndBackOn = p2p;
		if (p2p) laps = 1;
	}

	async function handleSample() {
		error = null;
		loading = true;
		parsed = null;
		filename = '';
		await new Promise((r) => setTimeout(r, 300));
		try {
			parsed = parseGpx(sampleGpxText());
			filename = SAMPLE_FILENAME;
			selectedTrackIndex = 0;
			reversed = false;
			pointTarget = null;
			startMeters = 0;
			commuteFlippedFor = null;
			commuteGapConfirmedFor = null;
			oneWayJumpConfirmedFor = null;
			applyOutAndBackDefaults(withOnlyTrack(parsed, 0));
		} catch (e) {
			error = errorFor(e, SAMPLE_FILENAME);
		} finally {
			loading = false;
		}
	}

	function handleClear() {
		parsed = null;
		filename = '';
		error = null;
		customName = '';
		renameOpen = false;
		outAndBackOn = false;
		reversed = false;
		pointTarget = null;
		startMeters = 0;
		selectedTrackIndex = 0;
		commuteFlippedFor = null;
		commuteGapConfirmedFor = null;
		oneWayJumpConfirmedFor = null;
	}

	function handleTrackSelect(index: number) {
		selectedTrackIndex = index;
		reversed = false;
		pointTarget = null;
		startMeters = 0;
		commuteFlippedFor = null;
		commuteGapConfirmedFor = null;
		oneWayJumpConfirmedFor = null;
		if (!parsed) return;
		applyOutAndBackDefaults(withOnlyTrack(parsed, index));
	}

	function onPointTarget(event: Event) {
		const raw = Number.parseInt((event.currentTarget as HTMLInputElement).value, 10);
		if (!Number.isFinite(raw) || raw >= sourcePointCount) pointTarget = null;
		else pointTarget = Math.max(2, raw);
	}

	function toleranceText(meters: number): string {
		if (meters < 0.5) return 'Removed points sat on the new line.';
		const amount =
			units === 'mi'
				? `${Math.round(meters / 0.3048).toLocaleString('en-US')} ft`
				: `${Math.round(meters).toLocaleString('en-US')} m`;
		return `A removed point sat at most ${amount} from the new line.`;
	}

	function setStartMeters(meters: number) {
		const length = lapDistanceMeters ?? 0;
		let next = meters;
		if (length > 0) {
			next = ((meters % length) + length) % length;
			if (next <= 0.05 || length - next <= 0.05) next = 0;
		} else if (!(next > 0)) {
			next = 0;
		}
		if (next === startMeters) return;
		startMeters = next;
		commuteFlippedFor = null;
		commuteGapConfirmedFor = null;
	}

	/** Reverse changes which point is the start of an open route, so a jump
	 *  the rider already confirmed has to be checked again. A closed loop
	 *  keeps its start, and the commute's own flip is left alone. */
	function handleReverse(on: boolean) {
		const current = seededGpx;
		const before = (reversed && current ? reverseLoop(current) : current)?.tracks[0]?.points[0];
		reversed = on;
		const after = (on && current ? reverseLoop(current) : current)?.tracks[0]?.points[0];
		const startMoved = before?.lat !== after?.lat || before?.lon !== after?.lon;
		oneWayJumpConfirmedFor = null;
		if (startMoved) {
			commuteFlippedFor = null;
			commuteGapConfirmedFor = null;
		}
	}

	async function handleCommuteFile(file: File) {
		commuteError = null;
		commuteLoading = true;
		commuteParsed = null;
		commuteFilename = '';
		commuteFlippedFor = null;
		commuteGapConfirmedFor = null;
		const result = await parseOne(file);
		commuteLoading = false;
		if ('error' in result) {
			commuteError = result.error;
			return;
		}
		commuteParsed = result.gpx;
		commuteFilename = result.name;
	}

	function handleCommuteClear() {
		commuteParsed = null;
		commuteFilename = '';
		commuteError = null;
		commuteFlippedFor = null;
		commuteGapConfirmedFor = null;
	}

	// ── Download ────────────────────────────────────────────────────────────
	function handleDownload() {
		if (!effectiveGpx || !downloadEnabled) return;
		try {
			const repeated = downloadRide();
			if (!repeated) return;
			const xml = serializeGpx(repeated, __APP_VERSION__);
			const stem = filename.replace(/\.gpx$/i, '');
			const suffix = downloadSuffix({
				laps: effectiveLaps,
				outAndBack: oabActive,
				reversed,
				namedByRider: customName.trim().length > 0,
				commute: activeCommute !== null,
				commuteOnly: saveCommuteOnly
			});
			const outName = `${safeFilename(`${stem}${suffix}`)}.gpx`;
			const blob = new Blob([xml], { type: 'application/gpx+xml' });
			const url = URL.createObjectURL(blob);
			const a = document.createElement('a');
			a.href = url;
			a.download = outName;
			document.body.appendChild(a);
			a.click();
			document.body.removeChild(a);
			URL.revokeObjectURL(url);
		} catch (e) {
			if (e instanceof LapCapExceededError) {
				error = {
					title: 'That would need more than 100 laps',
					detail: 'Try a longer base loop or a smaller target distance.'
				};
			} else if (e instanceof LapPinsUnplaceableError) {
				error = {
					title: 'Lap markers cannot be spaced on this loop',
					detail:
						'This loop is too short to space that many lap markers apart. Use fewer laps or a longer loop, or turn markers off.'
				};
			} else {
				error = {
					title: 'Could not build the route',
					detail: 'Something went wrong while stitching the laps together.'
				};
			}
		}
	}
</script>

<Seo />

<div class="page">
	<header class="site-header container">
		<Wordmark size={30} />
		<UnitsToggle {units} onChange={(u) => (units = u)} />
	</header>

	<main id="main" tabindex="-1">
		<section class="hero container">
			<PrivacyCallout placement="above" />
			<div class="eyebrow eyebrow-accent">A free tool for cyclists</div>
			<h1>Repeat any loop into a <em>longer ride</em>.</h1>
			<p class="hero-sub">
				Drop a GPX of one loop, choose how many times to ride it, download a new GPX you can import
				into Strava, Ride With GPS, Garmin Connect, or Wahoo.
			</p>
		</section>

		<section class="section container">
			<div class="section-head">
				<span class="section-num">01 — Route</span>
				<h2 class="section-title">Drop the loop you want to repeat.</h2>
			</div>
			<DropZone
				{dropState}
				{units}
				loaded={loadedSummary}
				{error}
				onFile={handleFile}
				onSample={handleSample}
				onClear={handleClear}
			/>
			{#if droppedTracksNotice}
				<p class="commute-hint dropped-tracks-note" data-testid="dropped-tracks-notice">
					{droppedTracksNotice}
				</p>
			{/if}
			{#if parsed && trackListings.length > 1}
				<TrackPicker
					tracks={trackListings}
					selected={trackIndex}
					{units}
					onSelect={handleTrackSelect}
				/>
			{/if}
			{#if parsed && detectedSourceLaps > 1}
				<p class="commute-hint seed-note" data-testid="seed-laps-note">
					This file already holds {detectedSourceLaps} laps of the same loop. loopr repeats one lap of
					it — choose how many below.
				</p>
			{/if}
			{#if parsed}
				<label class="check reverse-loop" data-testid="reverse-loop">
					<input
						type="checkbox"
						checked={reversed}
						data-testid="reverse-loop-check"
						onchange={(e) => handleReverse((e.currentTarget as HTMLInputElement).checked)}
					/>
					<span class="box"></span>
					<span class="check-body">
						<span class="check-label">Ride the loop the other way</span>
						<span class="check-help">
							The other direction around this loop. Gain and loss swap. A commute keeps its own
							direction.
						</span>
					</span>
				</label>
			{/if}
			{#if parsed && isP2P}
				<OutAndBackCallout
					gapMeters={p2pGapMeters}
					oneWayMeters={loadedSummary?.distanceMeters ?? 0}
					{units}
					on={outAndBackOn}
					onToggle={(v) => (outAndBackOn = v)}
				/>
			{/if}
			{#if needsOneWayConfirm}
				<label class="check jump-confirm" data-testid="one-way-confirm">
					<input
						type="checkbox"
						checked={oneWayJumpConfirmed}
						data-testid="one-way-confirm-check"
						onchange={(e) =>
							(oneWayJumpConfirmedFor = (e.currentTarget as HTMLInputElement).checked
								? oneWayJumpKey
								: null)}
					/>
					<span class="box"></span>
					<span class="check-body">
						<span class="check-label">Include the jump back to the start</span>
						<span class="check-help">
							More than one lap of a one-way route leaves the end and rejoins the original start.
						</span>
					</span>
				</label>
			{/if}
		</section>

		<section class="section container">
			<div class="section-head">
				<span class="section-num">01b — Commute</span>
				<h2 class="section-title">Riding to the loop? (optional)</h2>
			</div>
			<div class="commute-disclosure">
				<button
					type="button"
					class="rename-toggle"
					aria-expanded={commuteEnabled}
					data-testid="commute-toggle"
					onclick={() => (commuteEnabled = !commuteEnabled)}
				>
					<span class="chev">▸</span>
					Add a commute to/from the loop
				</button>
				{#if commuteEnabled}
					<DropZone
						dropState={commuteDropState}
						{units}
						loaded={commuteLoaded}
						error={commuteError}
						showSample={false}
						onFile={handleCommuteFile}
						onClear={handleCommuteClear}
					/>
					{#if commuteDroppedTracksNotice}
						<p class="commute-hint" data-testid="commute-dropped-tracks-notice">
							{commuteDroppedTracksNotice}
						</p>
					{/if}
					<p class="commute-hint">Used for the ride out; reversed for the ride home.</p>
					{#if commuteParsed && commuteParsed.tracks.length > 1}
						<p class="commute-hint" data-testid="commute-track-note">
							Using the first track, {commuteParsed.tracks[0]?.name || 'Track 1'}.
						</p>
					{/if}
					{#if coversTarget}
						<fieldset class="commute-choice" data-testid="commute-covers">
							<legend>The commute alone already meets this target.</legend>
							<label class="scope-option">
								<input
									type="radio"
									name="commute-fit"
									checked={!commuteOnly}
									data-testid="commute-keep-lap"
									onchange={() => (commuteOnly = false)}
								/>
								Keep one lap anyway
							</label>
							<label class="scope-option">
								<input
									type="radio"
									name="commute-fit"
									checked={commuteOnly}
									data-testid="commute-only"
									onchange={() => (commuteOnly = true)}
								/>
								Save the commute by itself
							</label>
						</fieldset>
					{/if}
					{#if rawJoin && rawJoin.kind !== 'meets'}
						<CommuteJoinNotice
							join={rawJoin}
							{units}
							flipped={commuteFlipped}
							confirmed={commuteGapConfirmed}
							onFlip={(v) => (commuteFlippedFor = v ? commuteFlipKey : null)}
							onConfirm={(v) => (commuteGapConfirmedFor = v ? commuteGapKey : null)}
						/>
					{/if}
				{/if}
			</div>
		</section>

		<section class="section container">
			<div class="section-head">
				<span class="section-num">02 — Laps</span>
				<h2 class="section-title">How long do you want to ride?</h2>
			</div>
			<LapConfig
				{mode}
				{laps}
				{minDistanceMeters}
				{units}
				outAndBack={oabActive}
				{lapDistanceMeters}
				{commuteDistanceMeters}
				{minDistInclCommute}
				minElevationMeters={climbing.meters}
				{minElevInclCommute}
				{lapGainMeters}
				rawGainMeters={loopClimb?.raw ?? null}
				smoothedGainMeters={loopClimb?.smoothed ?? null}
				unknownMeters={loopClimb?.unknownMeters ?? null}
				{climbBasis}
				commuteGainMeters={commuteGainRoundTripMeters}
				{climbingNote}
				{addMarkers}
				{customName}
				nameSuggestion={defaultRidename}
				{renameOpen}
				onMode={(m) => (mode = m)}
				onLaps={(n) => (laps = n)}
				onMinDistanceMeters={(v) => (minDistanceMeters = v)}
				onMinDistInclCommute={(v) => (minDistInclCommute = v)}
				onMinElevationMeters={(v) => {
					climbingEdited = true;
					minElevationMeters = v;
				}}
				onMinElevInclCommute={(v) => (minElevInclCommute = v)}
				onClimbBasis={(basis) => (climbBasis = basis)}
				onAddMarkers={(v) => (addMarkers = v)}
				onCustomName={(v) => (customName = v)}
				onRenameOpen={(v) => (renameOpen = v)}
			/>
		</section>

		<section class="section container">
			<div class="section-head">
				<span class="section-num">03 — Review</span>
				<h2 class="section-title">What you'll actually ride.</h2>
			</div>
			<SummaryBanner view={summaryView} {units} />
			{#if showSimplify}
				<div class="simplify" data-testid="simplify">
					<label for="point-target">Point target</label>
					<div class="simplify-row">
						<input
							id="point-target"
							type="number"
							min="2"
							max={sourcePointCount}
							step="1"
							inputmode="numeric"
							value={pointTarget ?? sourcePointCount}
							data-testid="point-target"
							oninput={onPointTarget}
						/>
						<span>of {sourcePointCount.toLocaleString('en-US')}</span>
					</div>
					<p class="simplify-help">
						Thins the chosen track before it is repeated. The download stays blocked until the ride
						is under 50,000 points.
					</p>
					{#if simplifyActive}
						<p class="simplify-help" data-testid="simplify-tolerance">
							{toleranceText(thinned.toleranceMeters)}
						</p>
					{/if}
				</div>
			{/if}
			{#if previewRide && effectiveGpx}
				<RoutePreview
					ride={previewRide}
					loops={saveCommuteOnly
						? previewRide.tracks.map((track) => track.points)
						: effectiveGpx.tracks.map((track) => track.points)}
					commute={saveCommuteOnly ? null : (commuteForRide?.tracks[0]?.points ?? null)}
					original={originalLine}
					start={closedLoop && !saveCommuteOnly && thinned.gpx
						? {
								points: thinned.gpx.tracks[0]?.points ?? [],
								meters: startMeters,
								units,
								onMeters: setStartMeters
							}
						: null}
				/>
			{/if}
		</section>

		<section class="section container">
			<div class="section-head">
				<span class="section-num">04 — Save</span>
				<h2 class="section-title">Take it with you.</h2>
			</div>
			{#if pointBudgetError}
				<div data-testid="point-budget">
					<ErrorBlock title={pointBudgetError.title} detail={pointBudgetError.detail} />
				</div>
			{/if}
			<DownloadButton
				enabled={downloadEnabled}
				{ridename}
				{disabledReason}
				onClick={handleDownload}
			/>
		</section>

		<!--   TODO: consider placing this back in  -->
		<!-- <section class="section container"> -->
		<!-- 	<div class="section-head"> -->
		<!-- 		<span class="section-num">How to use this</span> -->
		<!-- 		<h2 class="section-title">Get the file onto your bike.</h2> -->
		<!-- 	</div> -->
		<!-- 	<HowToUse /> -->
		<!-- </section> -->
	</main>

	<SiteFooter />
</div>
