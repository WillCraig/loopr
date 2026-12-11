import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const fixtures = resolve(here, '..', 'fixtures');

function gpxBuffer(name: string): Buffer {
	return Buffer.from(readFileSync(resolve(fixtures, `${name}.gpx`)));
}

test('page loads with empty drop zone visible', async ({ page }) => {
	await page.goto('/loopr/');
	await expect(page.getByRole('heading', { name: /Repeat any loop/i })).toBeVisible();
	await expect(page.getByText('Drop your route here')).toBeVisible();
});

test('uploading simple_loop.gpx populates the summary card', async ({ page }) => {
	await page.goto('/loopr/');
	await page.locator('[data-testid="file-input"]').setInputFiles({
		name: 'simple_loop.gpx',
		mimeType: 'application/gpx+xml',
		buffer: gpxBuffer('simple_loop')
	});
	await expect(page.getByTestId('summary')).toBeVisible();
	await expect(page.getByTestId('summary-name')).toContainText('Kent Square Loop');
	await expect(page.getByTestId('summary-laps')).toHaveText('2');
});

test('changing laps updates summary in real time', async ({ page }) => {
	await page.goto('/loopr/');
	await page.locator('[data-testid="file-input"]').setInputFiles({
		name: 'simple_loop.gpx',
		mimeType: 'application/gpx+xml',
		buffer: gpxBuffer('simple_loop')
	});
	await expect(page.getByTestId('summary-laps')).toHaveText('2');
	const lapsInput = page.getByTestId('laps-input');
	await lapsInput.fill('5');
	await expect(page.getByTestId('summary-laps')).toHaveText('5');
});

test('toggling lap waypoints does not crash and keeps the summary stable', async ({ page }) => {
	await page.goto('/loopr/');
	await page.locator('[data-testid="file-input"]').setInputFiles({
		name: 'simple_loop.gpx',
		mimeType: 'application/gpx+xml',
		buffer: gpxBuffer('simple_loop')
	});
	const before = await page.getByTestId('summary-laps').textContent();
	// The real <input> is visually hidden; click the wrapping label instead.
	const markerLabel = page.locator('label.check').filter({
		hasText: 'Add a marker at the start of each lap'
	});
	await markerLabel.click();
	await markerLabel.click();
	const after = await page.getByTestId('summary-laps').textContent();
	expect(after).toBe(before);
});

test('switching units updates displayed values', async ({ page }) => {
	await page.goto('/loopr/');
	await page.locator('[data-testid="file-input"]').setInputFiles({
		name: 'simple_loop.gpx',
		mimeType: 'application/gpx+xml',
		buffer: gpxBuffer('simple_loop')
	});
	const total = page.getByTestId('summary-total');
	await expect(total).toContainText('mi');
	await page.getByRole('radio', { name: 'km' }).click();
	await expect(total).toContainText('km');
});

test('download button produces a file with expected name', async ({ page }) => {
	await page.goto('/loopr/');
	await page.locator('[data-testid="file-input"]').setInputFiles({
		name: 'simple_loop.gpx',
		mimeType: 'application/gpx+xml',
		buffer: gpxBuffer('simple_loop')
	});
	await expect(page.getByTestId('download-button')).toBeEnabled();
	const downloadPromise = page.waitForEvent('download');
	await page.getByTestId('download-button').click();
	const download = await downloadPromise;
	expect(download.suggestedFilename()).toBe('simple_loop-x2.gpx');
});

test('downloaded file parses back to a valid GPX with expected point count', async ({ page }) => {
	await page.goto('/loopr/');
	await page.locator('[data-testid="file-input"]').setInputFiles({
		name: 'simple_loop.gpx',
		mimeType: 'application/gpx+xml',
		buffer: gpxBuffer('simple_loop')
	});
	await page.getByTestId('laps-input').fill('3');
	const downloadPromise = page.waitForEvent('download');
	await page.getByTestId('download-button').click();
	const download = await downloadPromise;
	const stream = await download.createReadStream();
	const chunks: Buffer[] = [];
	for await (const chunk of stream) chunks.push(chunk as Buffer);
	const xml = Buffer.concat(chunks).toString('utf8');
	expect(xml).toContain('<gpx');
	expect(xml).toContain('Kent Square Loop x3');
	// 5 input points × 3 laps with dedup = 3*4 + 1 = 13 trkpts.
	const trkptCount = (xml.match(/<trkpt/g) ?? []).length;
	expect(trkptCount).toBe(13);
});

test('uploading no_track.gpx shows the "no track" error inline', async ({ page }) => {
	await page.goto('/loopr/');
	await page.locator('[data-testid="file-input"]').setInputFiles({
		name: 'no_track.gpx',
		mimeType: 'application/gpx+xml',
		buffer: gpxBuffer('no_track')
	});
	await expect(page.getByRole('alert')).toContainText(/no track/i);
});

test('uploading a GPX whose only track has one point shows the "no track" error inline', async ({
	page
}) => {
	await page.goto('/loopr/');
	await page.locator('[data-testid="file-input"]').setInputFiles({
		name: 'single_point.gpx',
		mimeType: 'application/gpx+xml',
		buffer: gpxBuffer('single_point')
	});
	await expect(page.getByRole('alert')).toContainText(/no track/i);
	await expect(page.getByTestId('dropped-tracks-notice')).toHaveCount(0);
});

test('uploading malformed GPX shows the parse error inline', async ({ page }) => {
	await page.goto('/loopr/');
	await page.locator('[data-testid="file-input"]').setInputFiles({
		name: 'broken.gpx',
		mimeType: 'application/gpx+xml',
		buffer: Buffer.from('<gpx><unclosed></gpx>')
	});
	await expect(page.getByRole('alert')).toContainText(/valid GPX/i);
});

test('adding a commute extends total distance and writes a -with-commute filename', async ({
	page
}) => {
	await page.goto('/loopr/');
	await page
		.locator('[data-testid="file-input"]')
		.first()
		.setInputFiles({
			name: 'simple_loop.gpx',
			mimeType: 'application/gpx+xml',
			buffer: gpxBuffer('simple_loop')
		});
	const totalBefore = await page.getByTestId('summary-total').textContent();

	await page.getByTestId('commute-toggle').click();
	const commuteInput = page.locator('[data-testid="file-input"]');
	await expect(commuteInput).toHaveCount(1);
	await commuteInput.setInputFiles({
		name: 'commute_segment.gpx',
		mimeType: 'application/gpx+xml',
		buffer: gpxBuffer('commute_segment')
	});

	await expect(page.getByTestId('summary-commute')).toBeVisible();
	await expect(page.getByTestId('summary-commute')).toContainText(/commute each way/i);
	const totalAfter = await page.getByTestId('summary-total').textContent();
	expect(totalAfter).not.toBe(totalBefore);

	const downloadPromise = page.waitForEvent('download');
	await page.getByTestId('download-button').click();
	const download = await downloadPromise;
	expect(download.suggestedFilename()).toBe('simple_loop-x2-with-commute.gpx');
});

test('point-to-point route shows the out-and-back callout, defaulted on', async ({ page }) => {
	await page.goto('/loopr/');
	await page.locator('[data-testid="file-input"]').setInputFiles({
		name: 'point_to_point.gpx',
		mimeType: 'application/gpx+xml',
		buffer: gpxBuffer('point_to_point')
	});
	await expect(page.getByTestId('oab-callout')).toBeVisible();
	await expect(page.getByTestId('oab-on')).toHaveAttribute('aria-checked', 'true');
	await expect(page.getByTestId('oab-roundtrip')).toContainText(/round trip/i);
	// Laps default to a single out-and-back, and the summary reflects it.
	await expect(page.getByTestId('laps-input')).toHaveValue('1');
	await expect(page.getByTestId('summary-laps')).toHaveText('1');
	await expect(page.getByTestId('summary-oab-chip')).toBeVisible();
	await expect(page.getByTestId('summary-name')).toContainText('River Path North out & back');
});

test('loop route never shows the out-and-back callout', async ({ page }) => {
	await page.goto('/loopr/');
	await page.locator('[data-testid="file-input"]').setInputFiles({
		name: 'simple_loop.gpx',
		mimeType: 'application/gpx+xml',
		buffer: gpxBuffer('simple_loop')
	});
	await expect(page.getByTestId('summary')).toBeVisible();
	await expect(page.getByTestId('oab-callout')).toHaveCount(0);
});

test('switching the callout to one-way undoes the conversion', async ({ page }) => {
	await page.goto('/loopr/');
	await page.locator('[data-testid="file-input"]').setInputFiles({
		name: 'point_to_point.gpx',
		mimeType: 'application/gpx+xml',
		buffer: gpxBuffer('point_to_point')
	});
	const total = page.getByTestId('summary-total');
	await expect(total).toContainText('1.4'); // 2 × 0.69 mi round trip
	await page.getByTestId('oab-off').click();
	await expect(page.getByTestId('oab-warning')).toContainText(/jump/i);
	await expect(total).toContainText('0.7'); // back to the one-way distance
	await expect(page.getByTestId('summary-oab-chip')).toHaveCount(0);
});

test('return-leg arrowhead is solid so its point survives the dash pattern', async ({ page }) => {
	await page.goto('/loopr/');
	await page.locator('[data-testid="file-input"]').setInputFiles({
		name: 'point_to_point.gpx',
		mimeType: 'application/gpx+xml',
		buffer: gpxBuffer('point_to_point')
	});
	await expect(page.getByTestId('oab-callout')).toBeVisible();
	// The chevron is ~20 units long; a dashed stroke puts its tip in a gap.
	const headDash = await page
		.locator('[data-testid="oab-callout"] .oab-return path:last-of-type')
		.evaluate((el) => getComputedStyle(el).strokeDasharray);
	expect(headDash).toBe('none');
	// The shaft must stay dashed — that's the visual language for "return leg".
	const shaftDash = await page
		.locator('[data-testid="oab-callout"] .oab-return path:first-of-type')
		.evaluate((el) => getComputedStyle(el).strokeDasharray);
	expect(shaftDash).not.toBe('none');
});

test('out-and-back download mirrors the route and names it accordingly', async ({ page }) => {
	await page.goto('/loopr/');
	await page.locator('[data-testid="file-input"]').setInputFiles({
		name: 'point_to_point.gpx',
		mimeType: 'application/gpx+xml',
		buffer: gpxBuffer('point_to_point')
	});
	await expect(page.getByTestId('download-button')).toBeEnabled();
	const downloadPromise = page.waitForEvent('download');
	await page.getByTestId('download-button').click();
	const download = await downloadPromise;
	expect(download.suggestedFilename()).toBe('point_to_point-out-and-back.gpx');
	const stream = await download.createReadStream();
	const chunks: Buffer[] = [];
	for await (const chunk of stream) chunks.push(chunk as Buffer);
	const xml = Buffer.concat(chunks).toString('utf8');
	expect(xml).toContain('River Path North out &amp; back');
	// 5 one-way points mirrored with the turnaround deduped = 9 trkpts.
	const trkptCount = (xml.match(/<trkpt/g) ?? []).length;
	expect(trkptCount).toBe(9);
	// The default marker checkbox adds a turnaround waypoint at B.
	expect(xml).toContain('<name>Turnaround</name>');
});

test('minDistance mode shows live "→ N laps → X mi" hint', async ({ page }) => {
	await page.goto('/loopr/');
	await page.locator('[data-testid="file-input"]').setInputFiles({
		name: 'simple_loop.gpx',
		mimeType: 'application/gpx+xml',
		buffer: gpxBuffer('simple_loop')
	});
	await page.getByRole('radio', { name: 'Minimum distance' }).click();
	const hint = page.getByTestId('distance-hint');
	await expect(hint).toBeVisible();
	await expect(hint).toContainText(/laps/i);
	await expect(hint).toContainText(/total/i);
});

test('elevation mode shows live climbing and Everest hint', async ({ page }) => {
	await page.goto('/loopr/');
	await page.locator('[data-testid="file-input"]').setInputFiles({
		name: 'simple_loop.gpx',
		mimeType: 'application/gpx+xml',
		buffer: gpxBuffer('simple_loop')
	});
	await page.getByRole('radio', { name: 'Minimum climbing' }).click();
	const hint = page.getByTestId('elevation-hint');
	await expect(hint).toBeVisible();
	await expect(hint).toContainText(/laps/i);
	await expect(hint).toContainText(/Everest/i);
	await expect(page.getByTestId('min-elevation-input')).toHaveValue('3281');
});

test('a unit round-trip keeps the distance and climbing targets', async ({ page }) => {
	await page.goto('/loopr/');
	await page.locator('[data-testid="file-input"]').setInputFiles({
		name: 'simple_loop.gpx',
		mimeType: 'application/gpx+xml',
		buffer: gpxBuffer('simple_loop')
	});
	await page.getByRole('radio', { name: 'Minimum distance' }).click();
	const distance = page.getByTestId('min-distance-input');
	const hint = page.getByTestId('distance-hint');
	await expect(distance).toHaveValue('50');
	const laps = async () => ((await hint.textContent()) ?? '').match(/(\d+)\s+laps/i)?.[1];
	const before = await laps();
	await page.getByRole('radio', { name: 'km', exact: true }).click();
	await expect(distance).toHaveValue('80.467');
	await expect(page.getByTestId('summary-total')).toContainText('km');
	await expect(hint).toContainText('km');
	expect(await laps()).toBe(before);
	await page.getByRole('radio', { name: 'mi', exact: true }).click();
	await expect(distance).toHaveValue('50');
	await expect(page.getByTestId('summary-total')).toContainText('mi');
	expect(await laps()).toBe(before);

	await page.getByRole('radio', { name: 'Minimum climbing' }).click();
	const climbing = page.getByTestId('min-elevation-input');
	await expect(climbing).toHaveValue('3281');
	await page.getByRole('radio', { name: 'km', exact: true }).click();
	await expect(climbing).toHaveValue('1000');
	await expect(page.getByTestId('summary-gain')).toContainText('m');
	await page.getByRole('radio', { name: 'mi', exact: true }).click();
	await expect(climbing).toHaveValue('3281');
	await expect(page.getByTestId('summary-gain')).toContainText('ft');
});

test('sample climbing mode can download at the default', async ({ page }) => {
	await page.goto('/loopr/');
	await page.getByTestId('sample-button').click();
	await expect(page.getByTestId('summary')).toBeVisible();
	await page.getByRole('radio', { name: 'Minimum climbing' }).click();
	await expect(page.getByText("That's more than 100 laps")).toHaveCount(0);
	await expect(page.getByTestId('download-button')).toBeEnabled();
});

test('a flat loop lowers the untouched climbing default to 100 laps', async ({ page }) => {
	await page.goto('/loopr/');
	await page.locator('[data-testid="file-input"]').setInputFiles({
		name: 'flat.gpx',
		mimeType: 'application/gpx+xml',
		buffer: Buffer.from(`<?xml version="1.0"?>
<gpx version="1.1" creator="t" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>Flat</name><trkseg>
    <trkpt lat="40" lon="-80"><ele>100</ele></trkpt>
    <trkpt lat="40.002" lon="-80"><ele>101</ele></trkpt>
    <trkpt lat="40.002" lon="-79.998"><ele>101</ele></trkpt>
    <trkpt lat="40" lon="-79.998"><ele>100</ele></trkpt>
    <trkpt lat="40" lon="-80"><ele>100</ele></trkpt>
  </trkseg></trk>
</gpx>`)
	});
	await page.getByRole('radio', { name: 'Minimum climbing' }).click();
	const note = page.getByTestId('climbing-adjusted');
	await expect(note).toBeVisible();
	await expect(note).toContainText('100 laps');
	await expect(note).toContainText('1,000 m');
	await expect(page.getByTestId('min-elevation-input')).toHaveValue('328');
	await expect(page.getByTestId('summary-laps')).toHaveText('100');
	await expect(page.getByTestId('download-button')).toBeEnabled();
});

function denseTrack(count: number, stepDeg = 0.001): Buffer {
	// The default step (~111 m) closes a grade window in one segment. A
	// recording-like step (~1 m at 0.000009°) puts ~100 points in a window,
	// which is what made the grade scan quadratic; pass it to cover that.
	const body: string[] = [];
	const span = Math.max(1, count - 1);
	for (let i = 0; i < count; i++) {
		const lat = (10 + (i % span) * stepDeg).toFixed(6);
		body.push(`<trkpt lat="${lat}" lon="-80"><ele>10</ele></trkpt>`);
	}
	return Buffer.from(
		`<?xml version="1.0"?><gpx version="1.1" creator="t" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>Dense</name><trkseg>${body.join('')}</trkseg></trk></gpx>`
	);
}

test('a source track over 50,000 points is blocked with both counts', async ({ page }) => {
	await page.goto('/loopr/');
	await page.locator('[data-testid="file-input"]').setInputFiles({
		name: 'dense.gpx',
		mimeType: 'application/gpx+xml',
		buffer: denseTrack(50_001)
	});
	const budget = page.getByTestId('point-budget');
	await expect(budget).toBeVisible();
	await expect(budget).toContainText('50,001');
	await expect(budget).toContainText('100,001');
	await expect(budget).toContainText('50,000');
	await expect(budget).toContainText(/not shortened/i);
	await expect(page.getByTestId('download-button')).toBeDisabled();
	// The loaded row is count-only: no distance/gain was computed for a
	// refused track.
	await expect(page.getByTestId('loaded-filename')).toHaveText('dense.gpx');
	await expect(page.getByTestId('dropzone')).toContainText('50,001 pts');
	await expect(page.getByTestId('dropzone')).not.toContainText('gain');
});

test('a 60,000-point source at recording spacing shows the budget error', async ({ page }) => {
	await page.goto('/loopr/');
	await page.locator('[data-testid="file-input"]').setInputFiles({
		name: 'dense.gpx',
		mimeType: 'application/gpx+xml',
		buffer: denseTrack(60_001, 0.000009)
	});
	const budget = page.getByTestId('point-budget');
	await expect(budget).toBeVisible();
	await expect(budget).toContainText('60,001');
	await expect(budget).toContainText('120,001');
	await expect(page.getByTestId('dropzone')).toContainText('60,001 pts');
	await expect(page.getByTestId('download-button')).toBeDisabled();
});

test('a stitch over 50,000 points is blocked with both counts', async ({ page }) => {
	await page.goto('/loopr/');
	await page.locator('[data-testid="file-input"]').setInputFiles({
		name: 'dense.gpx',
		mimeType: 'application/gpx+xml',
		buffer: denseTrack(501)
	});
	await page.getByTestId('laps-input').fill('100');
	const budget = page.getByTestId('point-budget');
	await expect(budget).toBeVisible();
	await expect(budget).toContainText('501');
	await expect(budget).toContainText('50,001');
	await expect(budget).toContainText('50,000');
	await expect(budget).toContainText(/not shortened/i);
	await expect(page.getByTestId('download-button')).toBeDisabled();
	await expect(page.getByTestId('summary')).toBeVisible();
});
