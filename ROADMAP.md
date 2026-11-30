# loopr roadmap

30 November 2026. Package version **0.0.1**. This is the product plan for [loopr](https://willcraig.github.io/loopr/), the browser tool that turns one GPX circuit into a longer planned ride.

**Shipped** is behavior in this repository today. **Next** is the order to build so the file on the bike computer matches what the page claimed. **Later** is work that still belongs to this product. Nothing here is a release date.

loopr's job is small on purpose. A rider already has a loop, a crit, or a bike-leg circuit. They want that line repeated, maybe ridden out and back, maybe with the trip from home stitched on, and they want a GPX they can hand to Strava, Ride With GPS, Garmin Connect, or Wahoo. Parsing and the new file happen in the browser. The plan below makes that file trustworthy before it makes loopr a bigger editor.

## Shipped

### Build the ride

The homepage is one page: drop a route, optionally add a commute, choose how long, review the totals, and download.

- Drop a `.gpx`, or click to choose one. The file picker takes one file. A drag that carries several uses the first. **Try with a sample route** loads `blue-ridge-sampler.gpx`, a loop generated in the browser (an ellipse around 38.0293, -78.4767 with synthetic elevation), named Blue Ridge Sampler. It is not a recorded road. `src/lib/sample.ts` already asks for that sample to be replaced with a real loop.
- Units are miles or kilometers. Miles is the default, and elevation follows: feet with miles, meters with kilometers. The choice resets on reload. The distance and climbing numbers you type do not convert when you change units; the suffix changes and the same digits mean a different ride.
- Three ways to set length, all of which become a whole-lap count before the file is built:
  - **Number of laps**, from 1 to 100. A normal loop opens at 2. A point-to-point file opens at 1.
  - **Minimum distance**, default 50 in the current unit. The page rounds up to a whole lap, and the hint shows that lap count and the resulting total.
  - **Minimum climbing**, default 29,029 ft (Everest in feet while the page is still on miles). The hint shows laps, total gain, and a one-decimal multiple of Everest (8,848 m). The download stays off when the loop's gain is not positive.
- The lap count is capped at 100. Past that, the page explains the cap and the download stays off. The library enforces the same cap when a caller asks it for a minimum distance directly. The page always passes a lap count into `repeat()`. Distance and climbing targets, including the commute adjustment, are converted to that count on the page.
- Optional rename. The suggested name is `{track} x{n}`, or `{track} out & back` when that conversion is on (with `x{n}` once there is more than one).
- **Add a marker at the start of each lap** is on by default. Markers are waypoints named `Lap 2 start` through `Lap {n} start`, all at the original first point. Lap 1 is not marked. A single lap produces no lap waypoint. On a multi-track file each of those names is prefixed with that track's output name (`Ride name (1)`, `Ride name (2)`, and so on, because the page names every track from the one ride name).
- A point-to-point track can become an out-and-back. The callout appears when any track's start-to-end gap is greater than the larger of 100 m and 2% of that track's length. A track that returns to its start stays a loop, lollipop included, and a small GPS gap stays a loop. The callout defaults to **Out & back**, shows the gap and a small A-to-B diagram, and mirrors each point-to-point track so the ride finishes at its start (the shared far point is kept once). **One way** leaves the track alone and warns that repeating it jumps from the end back toward the start. With markers on, the far point is also a waypoint named Turnaround. There is one toggle for the whole file, not one per track.
- Optional commute. A second drop zone (no sample button) prepends the commute's first track and appends that track reversed. Where an endpoint already sits on the loop within the seam tolerance (about 1e-6 degrees), the shared point is written once. The summary adds the commute each way. Distance and climbing targets can count the loop only, or the whole ride. "Whole ride" subtracts the commute from the target before counting laps: twice the one-way distance, or the outbound gain plus the outbound loss. The result is still at least one lap.
- The review card shows the ride name, total distance, distance per lap, gain, loss, max grade, and laps. Max grade is the steepest slope over any window of at least 100 m on that track; a track too short to fill the window shows 0%. Grade on the card is the loop, not the commute. An out-and-back chip appears when that conversion is on. Before a file is loaded, the card says to drop a route.
- Download builds the GPX in the browser and saves it locally. The name is the original stem plus `-x{n}`, or `-out-and-back` / `-out-and-back-x{n}`, plus `-with-commute` when a commute is included.

### The file you get

Output is GPX 1.1. `creator` is `loopr` plus the package version (`loopr 0.0.1` today). A metadata `<name>` on the input is kept as metadata; the track `<name>` is the ride name from the page. The input's own creator is not written back. Each track becomes one track segment.

The parser keeps track names, latitude, longitude, elevation when the point has it, waypoint name / type / elevation, a metadata name, and each `<rte>` block as its original XML. `<time>` is never extracted, and the writer never emits `<time>`. Heart rate, cadence, power, extensions, descriptions, and comments are not kept. A point with a bad latitude or longitude is skipped. Every `<trkseg>` in a track is concatenated into one list.

Routes are copied onto the download once. They are not repeated. Waypoints already in the file are copied through, then loopr's lap and turnaround markers are added.

Distance is the haversine sum between consecutive points. Gain and loss are the raw positive and negative elevation deltas. A missing elevation counts as 0 in the gain and loss sums.

Seam behavior is not one rule. Out-and-back mirroring and the commute join drop a point only when it sits on the previous point (about 1e-6 degrees). Lap repeat always drops the first point of laps 2 through N, which is right when the loop already closed on itself and wrong when it did not.

### What the page accepts

- The extension has to be `.gpx`. A `.fit` or `.tcx` is refused, with a note to export GPX from Strava, Ride With GPS, or Garmin Connect first.
- Files over 25 MB are refused. The error says most route files are well under 5 MB. That 5 MB figure is copy, not a second limit.
- The drop zone says "up to 50,000 points." No check enforces that number, on the way in or after the laps are stitched.
- There must be a `<gpx>` root and at least one `<trk>` with two or more points. A file of only waypoints, or only a route, fails with "No track inside that GPX." Malformed XML fails with a parse error.
- The file is handled in the tab. Reload clears it. The privacy callout and the privacy page say so.

### Around the tool

The public site is a static GitHub Pages build at `/loopr/`. The page takes the system light or dark setting on first paint and has no theme control. A web app manifest and icons are served. There is no service worker, so the manifest does not make the tool work offline.

Cookieless analytics can be GoatCounter, Plausible, or Cloudflare Web Analytics. The build includes a counter only when one valid provider is selected. Two providers and no selection stay off. An empty config stays off. Placeholders stay off. The snippet does not run on localhost or a `*.local` host. This repository does not commit a provider. The footer still says "Cookieless analytics. No cookies." The privacy page, last updated 13 November 2026, says loopr uses GoatCounter and describes that service's records.

The homepage title and structured data speak to cyclists, triathlon bike legs, and crit courses. Under that, the tool is the one stitch described above. Nothing in the app uploads the GPX to Strava, Garmin, Wahoo, or Ride With GPS. The download hint names those four as the places to import the file yourself.

`HowToUse.svelte` has steps for Ride With GPS, Garmin Connect, and Wahoo, a fake screenshot frame per card, and a Strava card whose only step is the placeholder "please write this." The homepage section that would render it is commented out, with a note to consider putting it back. Those guides are not on the site.

Automated checks cover the stitch math, the out-and-back and commute downloads, keyboard activation of the units toggle, the drop zone, and the sample button, and serious or critical accessibility failures on the empty and sample screens. That is the safety net for the behavior above. It is not a separate product surface.

### Limits that are easy to miss

These are shipped behavior, and they are why Next starts where it does.

- The review, the lap math, the climbing math, and the suggested name all use the **first track**. The drop zone's point count adds every track. `repeat()` then repeats **every** track, and the ride name is written as `Name (1)`, `Name (2)`, and so on. A file whose second track is the point-to-point one still flips the whole page into out-and-back and sets laps to 1, while the totals stay on track one. The download can be a different ride from the card.
- A commute file with several tracks uses the first and ignores the rest, with no mention of that.
- A commute that does not end on the loop is still stitched. The points are concatenated, including the jump. The one-way warning is the only jump the page mentions, and it does not block the download.
- Because lap repeat always skips the next lap's first point, a one-way repeat does not actually rejoin the original start. It jumps from the end to the second point. The warning text says the jump returns to the start.
- Every lap marker shares one coordinate. A head unit that collapses stacked waypoints shows a single pin. With a commute, the file starts at home and lap 1 still has no marker where the loop begins. The checkbox copy says each lap start.
- Max grade ignores the commute hills you will actually ride.
- If the commute is already longer than the distance or climbing target, the page still adds one full lap.
- Changing miles to kilometers leaves 50 and 29,029 in the inputs. They become 50 km and 29,029 m.
- The climbing default is Everest. A loop with positive gain under 8,848 m / 100 (about 88.5 m per lap) opens that mode on the 100-lap error. A loop with no positive gain is blocked by the no-elevation message instead. The Everest multiple is a useful hint. It is a poor default target.
- The sample teaches the wrong shape the moment anyone can see the line.

## Next

Build these in order. Each one closes a gap between the review and the road. Stay in the browser. Do not add an account or a server copy of the file.

### 1. The card and the file are the same ride

A two-track GPX is the worst current failure: the totals describe track one, and the download repeats all of them.

When the file has one track, keep today's flow. When it has several, list each track's name, distance, gain, and point count, and have the rider pick one. Default to the first track, which is the track the page already measures, and say that the others will not be in the download. Run the summary, the out-and-back detection, the lap target, and `repeat()` on that track only.

If the commute file has several tracks, say "using the first track" and its name. Max grade on the review is the max grade of the file that will be saved, commute included, still over the same 100 m window.

If the commute alone already meets the distance or climbing target, say that. Offer the commute by itself (no added lap) as well as the current "keep one lap anyway."

**Done when** a two-track fixture's review distance equals the single track inside the download, the other track is absent, a multi-track commute names the track it used, and a commute longer than the target can be saved without an extra lap.

### 2. A jump is something you choose

Closed loops should keep today's seam: the shared start/end point is stored once. A closed loop of m points repeated N times stays `N·(m−1)+1` points.

Drop the first point of the next lap only when it actually coincides with the previous end, the way the commute join and the out-and-back mirror already do.

Measure the commute against the loop on the line the download will use, after out-and-back, because that changes which point is the start. When reverse exists, measure after reverse too. Use the same gap rule as point-to-point detection: the larger of 100 m and 2% of the shorter leg.

- If the commute's end meets the loop, stitch as today and do not ask.
- If the commute's start meets the loop and its end does not, offer to flip the commute so the ride still leaves from the far end and returns home. Flipping swaps the commute's gain and loss in the summary.
- If neither end meets the loop, keep the download off until the rider confirms the gap. Show the gap in the current units.
- For a one-way route with more than one lap, keep the download off until the rider confirms. After they confirm, the seam is the true end joined to the true start, matching the warning. One lap one-way stays available with the warning, because nothing is repeated yet.

**Done when** the existing closed-loop and coincident-commute cases keep their point counts, an offset commute cannot download until confirmed, and a confirmed one-way repeat rejoins the original first point.

### 3. Markers a bike computer can show

The checkbox promises a marker at the start of each lap. Write that on the stitched track, including lap 1.

- Lap 1 sits at the loop's start. With no commute, that is the start of the file. With a commute, it is the join, so the pin is not left back at the driveway.
- Laps 2 through N sit on that same lap start, stepped a short distance down the road from each other so the pins do not share a coordinate. A device that keeps one waypoint per location can then show every lap.
- The Turnaround stays a single waypoint at the far point. Every out-and-back pass uses that same place, so one pin is the right model.
- Names stay `Lap {k} start` and `Turnaround`. Waypoints that were already in the file are still copied through.

**Done when** a three-lap download with markers has three lap waypoints at three coordinates, all on the loop near the seam; a commute file puts lap 1 on the loop join; and a one-lap out-and-back still has exactly one Turnaround.

### 4. Show the line that will be in the file

Section 03 is totals. The out-and-back work left a map and an elevation preview out of scope. The picture comes next, and it stays on the device.

Draw the exact track `repeat()` will serialize: an SVG fitted to the track's own bounds, no tile server, no account. Color the commute out, the laps, and the commute home as three parts of one line. Mark the lap pins and the turnaround when markers are on. Under it, an elevation profile of those same points. A file with no elevation gets the line and an explicit "no elevation in this file" in place of the profile. Highlight the steepest 100 m window, the same window the max-grade number uses.

Changing laps, out-and-back, commute, or the chosen track updates the drawing. The drawn point count equals the downloaded track's point count. The preview does not call a map or tile host.

**Done when** the sample, a closed loop, a point-to-point file, and a commute each show a shape that changes with those controls, and that interaction adds no request to a tile server.

### 5. Ride it the other way

Crits and training loops get reversed for wind, traffic, and which corner is technical. There is no direction control today. Out-and-back mirrors a route; it does not answer "the other way around the block."

Add a reverse on the chosen loop, applied before out-and-back and before repeat. A closed loop stays closed. Gain and loss in the summary swap. The suggested name gains "reversed", and the filename gains `-reversed`, until the rider types their own name. Reversing an A-to-B route and then leaving out-and-back on produces B-to-A-to-B.

The commute flip in item 2 is the commute's direction control. Reverse does not also flip the commute.

The jump check from item 2 runs on the reversed line, and the preview from item 4 redraws.

**Done when** a reversed closed loop still starts and ends on the same point, its second point is the old penultimate point, gain and loss have swapped, and it still passes the closed-loop seam check in item 2. An open track's first and last points swap before any out-and-back mirror. The drawn line matches that reversed download.

### 6. Make the controls mean what they say

Three shipped controls currently change meaning under the rider.

- Keep distance and climbing targets in meters, and render them in the selected unit. Toggling miles → kilometers → miles returns the target the rider entered. The summary and the inputs move together.
- Change the climbing default. Everest remains the hint (the `× Everest` line). It stops being the number in the box. Store a round training default of 1,000 m, and show it in the current unit (about 3,281 ft on miles). Once a loop is loaded, if that default would exceed 100 laps, lower the shown target to 100 laps of that loop and say you did. If one lap already climbs more than the default, keep one lap, which is today's minimum. Loading the sample and opening Minimum climbing, without editing, leaves the download enabled.
- Enforce the point budget the drop zone already prints. Refuse a source track over 50,000 points, and refuse a stitched track that would exceed 50,000 points. Name both counts. Do not truncate the line to squeeze under the cap. Lowering laps or starting from a simpler file is the way through. The 25 MB file cap stays.

**Done when** a unit round-trip preserves the target in meters, the sample's climbing mode can download at its default, and a stitch that crosses 50,000 points is blocked with both counts on screen.

### 7. A real sample, then the way onto the bike

The preview in item 4 will make the ellipse obvious. Replace `sampleGpxText()` with a real closed loop the project has the right to ship. `src/lib/sample.ts` names a criterium lake loop as the candidate; use that if it can live in the repo, otherwise another loop the maintainer recorded. It needs elevation, a real name, and a start-to-end gap inside the loop rule so the sample does not open the out-and-back callout.

Then put the import help back on the page. Write the Strava card at the same specificity as the Garmin Connect and Ride With GPS cards, checked against the current Strava UI, and state that this file is a route: it has no timestamps, so it should be imported as a route and not uploaded as an activity. Drop the faux frames that say "screenshot." Ship the steps, or ship real images, not the placeholder chrome.

**Done when** "Try with a sample route" loads that real loop with no out-and-back callout, the four guides are visible, and none of the steps is placeholder text.

### 8. The privacy page matches the build

The product's promise is that the GPX stays in the browser. The privacy page currently describes GoatCounter as the analytics loopr runs. The code includes a counter only when one valid provider is selected, and this repo selects none.

Say that. Name the three providers the code knows. Say a counter is included only when one valid provider is selected, that two providers with no selection stay off, and that the snippet does not run on localhost. When a build does select a provider, name that provider, because the page is prerendered with the same config as the snippet. Leave the GPX paragraphs as they are: read, repeated, and downloaded in the browser, gone when the tab closes.

**Done when** a default build's privacy page no longer says the site uses GoatCounter, and a build with one provider names that provider and no other.

## Later

After Next. Each of these is still a browser tool that emits a plan, not a recorded activity.

### Street map, off until asked

The SVG in Next shows the shape and not the streets. Add **Show streets**, off by default, which then loads map tiles for the viewport. The privacy page grows one sentence: turning this on sends the map viewport to the tile host, and does not upload the GPX to loopr. Turning it off returns to the local drawing. No key, no account.

**Done when** the first paint and a normal download issue no tile request, and enabling the control is what first contacts the tile host.

### A route-only GPX can become the loop

`no_track.gpx` and any file whose geometry lives only in `<rte>` fail today, and the error already says the file has routes or waypoints but no track. When a route has at least two points, offer to build the ride from those points (latitude, longitude, elevation if present) and then use the normal loop, out-and-back, commute, and reverse tools. A file that already has a track keeps the current behavior: the route XML is copied once and not repeated.

**Done when** a route-only fixture with two or more points can be repeated and saved, and a file that already has a track still contains its `<rte>` block once.

### Elevation you can train against

Gain is the raw sum of every upward delta, and a missing elevation counts as 0, so the first real sample after a gap can look like a cliff. Max grade already refuses windows shorter than 100 m. Gain should be as careful.

Treat a run of missing elevation as unknown: exclude those steps from gain, loss, and grade, and say how much of the line had no elevation. Offer a second number, smoothed gain, using that same 100 m window. The climbing target can use the smoothed figure when the rider picks it. The raw sum stays available. Do not invent elevations the file did not contain.

**Done when** a track with a gap in `<ele>` no longer books the jump from 0 up to the next sample as climbing, and the hint shows which number the lap target used.

### Hit the target exactly

Minimum distance and minimum climbing round up to a whole lap, and the controls say "minimum," which is honest. Add an exact option beside it: full laps, then a final partial lap trimmed to the remaining distance or the remaining gain. The review shows where the trim stops, the preview draws it, and the filename marks the trim. The default stays whole laps. Trimming never cuts below the start of the last lap in a way that deletes the commute home; the commute home is still appended after the trim point.

**Done when** a target that is not a multiple of the loop downloads a last lap shorter than the others, the total lands on the target within a meter of distance or a meter of gain, and the whole-lap default is unchanged.

### Start the loop where you will start it

The commute covers the ride to the circuit. The circuit's own start is often wherever the export began. After the preview exists, let the rider rotate the seam: drag along the drawn loop, or enter a distance from the current start. Lap markers, the commute join, and the reverse direction all follow the new start. The geometry of the loop does not change, only where the lap begins.

**Done when** moving the start by a stated distance changes the first point, puts lap 2's marker on the new seam, and leaves total loop distance the same.

### Read FIT and TCX on the device

The drop error already tells a rider with a `.fit` or `.tcx` to go export GPX somewhere else. Parse those two formats in the browser into the same model the GPX path uses: latitude, longitude, and elevation. Still drop timestamps, heart rate, and power. Still enforce 25 MB and 50,000 points. The download is still a GPX plan.

**Done when** a FIT file and a TCX file with a track of at least two points produce the same review and the same kind of GPX as a GPX input with those points, and a file with no track still fails in plain language.

### Thin a dense recording

A 100-lap repeat of a high-rate recording is how a file crosses the 50,000-point line. Give the rider a simplify control that reduces the chosen track toward a target point count, with a tolerance they can see on the preview (how far a removed point sat from the new line). Run it before repeat, in the browser. Refusing an over-budget download stays the behavior when they do not simplify.

**Done when** a track over the budget can be brought under it, the preview shows the simplified line against the original, and the downloaded point count matches the simplified stitch.

### Several tracks, one sequence

Item 1 in Next picks a single track because repeating every track was a silent mistake. Some files really are "parade lap, then the crit" or two circuits that form one session. Later, let the rider order two or more of the file's own tracks, concatenate that order once, and repeat the concatenation as the lap. This is not freehand drawing and not a new track from scratch. Tracks they leave out stay out.

**Done when** choosing track B then track A saves one track whose points are B followed by A, repeated the requested number of laps, with one seam rule from item 2 at the join.

### Remember the unit, and open offline

Two small retention features, both easy to overbuild:

- Store the miles/kilometers choice in `localStorage` and nothing else. Do not store the GPX, the filename, the lap count, or the commute.
- A service worker caches the app shell so a reload at a race venue still opens the tool. It does not cache a rider's file. The privacy page says the shell can be stored for offline use and the GPX is not.

**Done when** a second visit keeps the unit, a cleared site storage returns to miles, and an offline reload of a previously opened `/loopr/` still shows the drop zone.

## Staying loopr

These boundaries are the product. Later items above were chosen because they respect them.

- The GPX is read and written in the browser. A loopr account, a hosted history of rides, and a server-side stitch are outside this plan.
- The download is a plan. Timestamps stay out so the file is not a fake activity.
- Routes that arrived beside a track are passed through once. Repeating them would duplicate a planner's route on every lap.
- The 100-lap cap stays. It exists so a bike computer receives a file it can hold. Raising it is a decision about devices, not a default tweak.
- loopr stitches a line the rider already has. Drawing new roads, snapping to a street network, and authoring turn-by-turn navigation are a different product.
