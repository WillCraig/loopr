# loopr roadmap

4 December 2026. Package version **0.0.1**. This is the product plan for [loopr](https://willcraig.github.io/loopr/), the browser tool that turns one GPX circuit into a longer planned ride.

**Shipped** is behavior in this repository today. **Fix first** is what is broken right now, ranked, with the issue that carries the evidence. **Next** is the ranked feature order, so the file on the bike computer matches what the page claimed. **Specs** expands the larger Next items with what "done" means. Nothing here is a release date.

loopr's job is small on purpose. A rider already has a loop, a crit, or a bike-leg circuit. They want that line repeated, maybe ridden out and back, maybe reversed, maybe thinned, maybe with the trip from home stitched on, and they want a GPX they can hand to Strava, Ride With GPS, Garmin Connect, or Wahoo. Parsing and the new file happen in the browser. The plan below makes that file trustworthy before it makes loopr a bigger editor.

## Shipped

Everything below is behavior in this repository today, checked against the code, not against the plan that requested it.

### Build the ride

The homepage is one page: drop a route, optionally add a commute, choose how long, review the totals, and download.

- Drop a `.gpx`, or click to choose one. The file picker takes one file. A drag that carries several uses the first. **Try with a sample route** loads `blue-ridge-sampler.gpx`, a loop generated in the browser (an ellipse around 38.0293, -78.4767 with synthetic elevation), named Blue Ridge Sampler. It is not a recorded road. `src/lib/sample.ts` still asks for that sample to be replaced with a real loop.
- Units are miles or kilometers. Miles is the default, and elevation follows: feet with miles, meters with kilometers. The choice resets on reload. Targets are stored in meters, so toggling the unit re-renders the same ride instead of reinterpreting the digits.
- Three ways to set length, all of which become a whole-lap count before the file is built:
  - **Number of laps**, from 1 to 100. A normal loop opens at 2. A point-to-point file opens at 1.
  - **Minimum distance**, default 50 in the current unit.
  - **Minimum climbing**, default 1,000 m, shown in the current unit, with `× Everest` as a hint rather than the target. When the untouched default would need more than 100 laps, the page lowers it to 100 laps of the loaded loop and says so.
  - The lap count from a distance or climbing target is capped at 100. Past that, the page explains the cap and the download stays off.
- Optional rename. The suggested name is `{track} x{n}`, with `out & back`, `reversed`, or `out & back x{n}` added as those apply.
- **Add a marker at the start of each lap** is on by default. Lap 1 sits on the loop's start (the commute join, not the driveway), and later laps step 15 m further along the loop so a device that keeps one waypoint per location can still show every lap. Names are `Lap {k} start` and `Turnaround`. The 15 m step is fixed, so on a short loop at high lap counts the pins run out of road and stack; #45 tracks that.
- A point-to-point track can become an out-and-back. The callout appears when any track's start-to-end gap is greater than the larger of 100 m and 2% of that track's length. With markers on, the far point is also a waypoint named Turnaround.
- The loop can be **reversed** before out-and-back and before repeat. A closed loop stays closed, gain and loss swap, and the commute keeps its own direction control.
- Optional commute. A second drop zone prepends the commute's first track and appends that track reversed. A commute that meets the loop stitches silently. A backwards commute offers a flip that swaps the climb out with the climb back. A commute that misses the loop keeps the download off until the rider confirms the jump, showing the gap in current units. If the commute alone already meets the target, the rider can save the commute by itself.
- **A dense recording can be thinned.** A point target runs Douglas-Peucker on the chosen track before repeat, reports how far the furthest removed point sat from the new line, and draws the simplified line over the original. The download stays off until the stitch fits under 50,000 points.
- **The start of a closed loop can be moved.** Drag along the drawn loop or type a distance from the current start. Lap markers, the commute join, and the direction all follow the new seam, and total loop distance does not change.
- The review card shows the ride name, total distance, distance per lap, gain, loss, max grade, and laps. Max grade is the steepest slope over any window of at least 100 m on the file that will be saved, commute included. The lap count is verified, not counted: the track must partition into exact copies of one seed lap (within the seam tolerance, elevation ignored) before it counts as repeated, so a lollipop is one lap and a file that already holds several exact laps is reduced to its seed lap — with a note saying so — before it is repeated. A recording whose laps jitter beyond the tolerance stays one whole-track lap, which keeps the card and the file describing the same ride.
- **The line that will be downloaded is drawn** as an SVG fitted to the track's own bounds: no tile server, no account, commute and home styled apart, lap pins and the turnaround marked, the steepest 100 m window highlighted, and an elevation profile under it that says "No elevation in this file" when there is none. Changing laps, out-and-back, commute, reverse, start, or the chosen track redraws it. The drawn point count equals the downloaded track's point count.
- Download builds the GPX in the browser and saves it locally. The name is the original stem plus `-x{n}`, `-out-and-back`, `-reversed`, `-with-commute`, or `-commute-only` as applicable.

### The file you get

Output is GPX 1.1. `creator` is `loopr` plus the package version (`loopr 0.0.1` today). A metadata `<name>` on the input is kept as metadata; the track `<name>` is the ride name from the page. The input's own creator is not written back. Each track becomes one track segment.

The parser keeps track names, latitude, longitude, elevation when the point has it, waypoint name / type / elevation, a metadata name, and each `<rte>` block as its original XML. `<time>` is never extracted, and the writer never emits `<time>`. Heart rate, cadence, power, extensions, descriptions, and comments are not kept. A point with a bad latitude or longitude is skipped. Every `<trkseg>` in a track is concatenated into one list.

Routes are copied onto the download once. They are not repeated. Waypoints already in the file are copied through, then loopr's lap and turnaround markers are added.

Distance is the haversine sum between consecutive points. Gain and loss are the raw positive and negative elevation deltas. A step that touches a missing elevation is treated as unknown: it is left out of gain, loss, and grade instead of being read as sea level, and the page says how much of each lap had no elevation. A second, smoothed gain keeps only the change across non-overlapping 100 m windows, and the climbing target can use either figure.

Seam behavior is not one rule. Out-and-back mirroring and the commute join drop a point only when it sits on the previous point (about 1e-6 degrees). Lap repeat does the same: it drops the first point of laps 2 through N only when it actually coincides with the previous end, so a closed loop keeps one seam and an open route rejoins its real start after the rider confirms the jump.

### What the page accepts

- The extension has to be `.gpx`. A `.fit` or `.tcx` is refused, with a note to export GPX from Strava, Ride With GPS, or Garmin Connect first.
- Files over 25 MB are refused. The error says most route files are well under 5 MB. That 5 MB figure is copy, not a second limit.
- The drop zone says "up to 50,000 points," and that number is now enforced. A source track over 50,000 points, or a stitch that would cross it, is refused whole with both counts on screen. Nothing is trimmed to fit.
- There must be a `<gpx>` root and at least one `<trk>` with two or more points. A file of only waypoints, or only a route, fails with "No track inside that GPX." Malformed XML fails with a parse error.
- The file is handled in the tab. Reload clears it. The privacy callout and the privacy page say so.

### Around the tool

The public site is a static GitHub Pages build at `/loopr/`. The page takes the system light or dark setting on first paint and has no theme control. A web app manifest and icons are served. There is no service worker, so the manifest does not make the tool work offline.

Cookieless analytics can be GoatCounter, Plausible, or Cloudflare Web Analytics. The build includes a counter only when one valid provider is selected. Two providers and no selection stay off. An empty config stays off. Placeholders stay off. The snippet does not run on localhost or a `*.local` host. This repository does not commit a provider. The privacy page is generated from the same selection the snippet uses, so a default build says no counter is included and a build with one provider names that provider only.

The homepage title and structured data speak to cyclists, triathlon bike legs, and crit courses. Under that, the tool is the one stitch described above. Nothing in the app uploads the GPX to Strava, Garmin, Wahoo, or Ride With GPS. The download hint names those four as the places to import the file yourself.

`HowToUse.svelte` has steps for Ride With GPS, Garmin Connect, and Wahoo, a fake screenshot frame per card, and a Strava card whose only step is the placeholder "please write this." The homepage section that would render it is commented out. Those guides are not on the site.

Automated checks cover the stitch math, the out-and-back and commute downloads, the jump confirmations, reverse, the start seam, thinning, the track picker, keyboard activation of the units toggle and the drop zone, and serious or critical accessibility failures on the empty and sample screens. That is the safety net for the behavior above. It is not a separate product surface. Where it is thin: axe runs only on the empty and sample screens (#46), and no test drives the primary flow from the keyboard (#40).

## Fix first

Ranked, with the issue that carries the evidence and the reproduction. These are the reasons the file cannot yet be trusted at the point counts the page advertises.

1. **Fix the GPX element order** (#39). `<rte>` is written after `<trk>`, against the GPX 1.1 sequence, so a strict consumer can reject any file that arrived with a route. Three lines, a release blocker.
2. **Make every control keyboard operable** (#40). The custom checkboxes are `display: none` with no focus style on their box, so markers, reverse, and every jump confirmation are unreachable by Tab; the `role="radio"` groups ignore arrow keys.
3. **Skip tracks that cannot be used** (#41). One single-point or empty `<trk>`, common in Garmin course exports and resumed recordings, rejects a file that contains a perfectly good loop.
4. **Keep the review responsive on big files** (#42). The page recomputes the whole line four to six times per keystroke: 2.5 s to answer a lap change at 10,000 points, 72 s to report that a 60,000-point file is over budget.
5. **Reset every confirmation when the ride changes** (#43). A confirmed commute jump survives loading a different loop, so a file can be written with a teleport the rider approved against another route.
6. **Space lap markers from the loop, not from a constant** (#45). A 390 m loop at 100 laps writes 100 lap waypoints onto 26 coordinates, so a head unit shows a quarter of them.
7. **Validate coordinates at the door** (#44). Only `Number.isFinite` is checked; `lat="999"` is accepted and turns the review into a 16,880-mile ride with no warning.
8. **Close the two contrast failures** (#46). Small mono text on the tinted surfaces lands at 4.07:1 and 4.19:1, and the axe suite never scans those states.
9. **Make the README and the repo agree on a package manager** (#47). The README says pnpm, there is no pnpm lockfile, and CI, deploy, and every script use Bun, so a contributor installs a different dependency graph than CI tested.

## Next

Ranked feature work. One line each on why it is worth doing; the larger items have a spec under Specs. Stay in the browser. Do not add an account or a server copy of the file.

1. **Ship a real sample and complete the import steps** (#22) — the ellipse teaches the wrong shape on the first screen, and the guide that gets the file onto a bike computer is still commented out with a placeholder Strava card.
2. **Hit the target exactly** — minimum distance and climbing round up to a whole lap, so an exact option with a trimmed final lap makes the "50 mi" the rider typed actually 50 mi.
3. **Remember the unit, and open offline** — storing only the miles/kilometers choice and caching the app shell fixes the two most common irritations: reopening in the wrong unit, and no signal at a race venue.
4. **Read FIT and TCX on the device** — the error already tells a `.fit` or `.tcx` rider to go export GPX elsewhere, and that export is the step where people give up.
5. **A route-only GPX can become the loop** — files whose geometry lives only in `<rte>` fail today even though the error can name the problem, so using the route's own points as the track turns a dead end into a working drop.
6. **Several tracks, one sequenced lap** — the picker chooses one track because repeating all of them was a silent mistake, but "parade lap, then the crit" is a real file worth serving without freehand drawing.
7. **Street map, off until asked** — the SVG shows the shape and not the streets; an off-by-default tile layer gives a first-time visitor context while keeping the normal download free of any tile request.
8. **A shareable summary of the planned ride** — a copyable line ("Kent Square Loop x5 · 39.1 mi · 1,640 ft") is the thing riders paste into a group chat, and it costs one string builder with no file leaving the device.
9. **Show where the 100-lap cap bites before the rider hits it** — the page only explains the cap after a target exceeds it; naming the loop length that fits a 100-lap, 50,000-point ride up front stops the dead end before it happens.

## Specs

The larger items from Next, in the same order, with what "done" means. Items 8 and 9 are small enough to build from their one line.

### 1. Ship a real sample and complete the import steps

Replace `sampleGpxText()` with a real closed loop the project has the right to ship. `src/lib/sample.ts` names a criterium lake loop as the candidate; use that if it can live in the repo, otherwise another loop the maintainer recorded. It needs elevation, a real name, and a start-to-end gap inside the loop rule so the sample does not open the out-and-back callout.

Then put the import help back on the page. Write the Strava card at the same specificity as the Garmin Connect and Ride With GPS cards, checked against the current Strava UI, and state that this file is a route: it has no timestamps, so it should be imported as a route and not uploaded as an activity. Drop the faux frames that say "screenshot." Ship the steps, or ship real images, not the placeholder chrome.

**Done when** "Try with a sample route" loads a real loop with no out-and-back callout, the four guides are visible, none of the steps is placeholder text, and the Strava card says to import as a route.

### 2. Hit the target exactly

Minimum distance and minimum climbing round up to a whole lap, and the controls say "minimum," which is honest. Add an exact option beside it: full laps, then a final partial lap trimmed to the remaining distance or the remaining gain. The review shows where the trim stops, the preview draws it, and the filename marks the trim. The default stays whole laps. Trimming never cuts below the start of the last lap in a way that deletes the commute home; the commute home is still appended after the trim point.

**Done when** a target that is not a multiple of the loop downloads a last lap shorter than the others, the total lands on the target within a meter of distance or a meter of gain, and the whole-lap default is unchanged.

### 3. Remember the unit, and open offline

Two small retention features, both easy to overbuild:

- Store the miles/kilometers choice in `localStorage` and nothing else. Do not store the GPX, the filename, the lap count, or the commute.
- A service worker caches the app shell so a reload at a race venue still opens the tool. It does not cache a rider's file. The privacy page says the shell can be stored for offline use and the GPX is not.

**Done when** a second visit keeps the unit, a cleared site storage returns to miles, and an offline reload of a previously opened `/loopr/` still shows the drop zone.

### 4. Read FIT and TCX on the device

The drop error already tells a rider with a `.fit` or `.tcx` to go export GPX somewhere else. Parse those two formats in the browser into the same model the GPX path uses: latitude, longitude, and elevation. Still drop timestamps, heart rate, and power. Still enforce 25 MB and 50,000 points. The download is still a GPX plan.

**Done when** a FIT file and a TCX file with a track of at least two points produce the same review and the same kind of GPX as a GPX input with those points, and a file with no track still fails in plain language.

### 5. A route-only GPX can become the loop

`no_track.gpx` and any file whose geometry lives only in `<rte>` fail today, and the error already says the file has routes or waypoints but no track. When a route has at least two points, offer to build the ride from those points (latitude, longitude, elevation if present) and then use the normal loop, out-and-back, commute, reverse, and thin tools. A file that already has a track keeps the current behavior: the route XML is copied once and not repeated.

**Done when** a route-only fixture with two or more points can be repeated and saved, and a file that already has a track still contains its `<rte>` block once.

### 6. Several tracks, one sequence

The track picker chooses a single track because repeating every track was a silent mistake. Some files really are "parade lap, then the crit" or two circuits that form one session. Let the rider order two or more of the file's own tracks, concatenate that order once, and repeat the concatenation as the lap. This is not freehand drawing and not a new track from scratch. Tracks they leave out stay out.

**Done when** choosing track B then track A saves one track whose points are B followed by A, repeated the requested number of laps, with one seam rule at the join.

### 7. Street map, off until asked

The SVG shows the shape and not the streets. Add **Show streets**, off by default, which then loads map tiles for the viewport. The privacy page grows one sentence: turning this on sends the map viewport to the tile host, and does not upload the GPX to loopr. Turning it off returns to the local drawing. No key, no account.

**Done when** the first paint and a normal download issue no tile request, and enabling the control is what first contacts the tile host.

## Staying loopr

These boundaries are the product. Fix first, Next, and every spec were chosen because they respect them.

- The GPX is read and written in the browser. A loopr account, a hosted history of rides, and a server-side stitch are outside this plan.
- The download is a plan. Timestamps stay out so the file is not a fake activity.
- Routes that arrived beside a track are passed through once. Repeating them would duplicate a planner's route on every lap.
- The 100-lap cap stays. It exists so a bike computer receives a file it can hold. Raising it is a decision about devices, not a default tweak.
- The 50,000-point cap stays, and an over-budget ride is refused rather than quietly trimmed.
- loopr stitches a line the rider already has. Drawing new roads, snapping to a street network, and authoring turn-by-turn navigation are a different product.
